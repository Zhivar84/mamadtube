import { authenticate, requestConfirmation, confirm } from "./access.js";
import express from "express";
import { scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { db, digest, token } from "./database.js";
import { installHall } from "./hall.js";

const app = express();
app.disable("x-powered-by");
const rtcOrigin = process.env.LIVEKIT_URL
  ? new URL(process.env.LIVEKIT_URL).origin
  : "";
const connect =
  "connect-src 'self' " +
  rtcOrigin +
  " " +
  rtcOrigin.replace(/^ws/, "http") +
  "; worker-src 'self' blob:; ";
const bad = (res, error, status = 400) => res.status(status).json({ error });
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set(
    "Content-Security-Policy",
    connect +
      "default-src 'self'; object-src 'none'; base-uri 'none'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'",
  );
  next();
});
app.use(
  "/api",
  (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (
      req.method !== "GET" &&
      (!req.get("X-Hall") || req.get("Sec-Fetch-Site") === "cross-site")
    )
      return bad(res, "درخواست نامعتبر است.", 403);
    authenticate(req);
    next();
  },
  express.json({ limit: "32kb" }),
);
app.post("/api/confirm", confirm);
app.get("/api/me", (req, res) => res.json(req.user || null));

const hash = promisify(scrypt);
function derive(password, salt) {
  return hash(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 });
}
const attempts = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of attempts)
    if (record.end < now) attempts.delete(key);
  for (const table of ["sessions", "invites"])
    db.prepare("DELETE FROM " + table + " WHERE expires<?").run(now);
}, 60000).unref();

app.post(["/api/join", "/api/login", "/api/password"], (req, res, next) => {
  const key = req.ip;
  let record = attempts.get(key);
  if (!record || record.end < Date.now()) {
    record = { count: 0, end: Date.now() + 60000 };
    attempts.set(key, record);
  }
  if (++record.count > 30) return bad(res, "یک دقیقه دیگر تلاش کن.", 429);
  next();
});
app.post(["/api/join", "/api/login"], async (req, res) => {
  const signup = req.path === "/api/join";
  const { name: raw, password, invite } = req.body || {};
  const name = typeof raw === "string" ? raw.trim().normalize("NFC") : "";
  if (!/^[\p{L}\p{M}\p{N}_.\u200c-]{2,28}$/u.test(name))
    return bad(res, "نام کاربری باید ۲ تا ۲۸ حرف یا عدد و بدون فاصله باشد.");
  if (
    typeof password !== "string" ||
    password.length < 8 ||
    password.length > 128
  )
    return bad(res, "رمز باید بین ۸ تا ۱۲۸ نویسه باشد.");
  // Preserve the owner's existing username on upgrades. Never redirect a
  // legacy member whose account was already called admin to the owner.
  const adminName = name.toLowerCase() === "admin";
  const previous =
    db.prepare("SELECT * FROM users WHERE name=?").get(name) ??
    (adminName
      ? db.prepare("SELECT * FROM users WHERE id=1").get()
      : undefined);
  const salt = previous?.salt || token();
  const derived = await derive(password, salt);
  let user;
  if (signup) {
    const code = digest(
      typeof invite === "string" ? invite.trim().normalize("NFC") : "",
    );
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        !db
          .prepare("SELECT 1 FROM invites WHERE code=? AND expires IS NULL")
          .get(code) &&
        !db
          .prepare("DELETE FROM invites WHERE code=? AND expires>?")
          .run(code, Date.now()).changes
      ) {
        db.exec("ROLLBACK");
        return bad(res, "کد دعوت معتبر نیست یا منقضی شده.");
      }
      const owner = db.prepare("SELECT id FROM users WHERE id=1").get();
      if (!owner && !adminName) {
        db.exec("ROLLBACK");
        return bad(res, "برای راه‌اندازی، نام کاربری admin را وارد کن.");
      }
      if (owner && adminName) {
        db.exec("ROLLBACK");
        return bad(res, "این نام قبلاً انتخاب شده.");
      }
      const result = db
        .prepare("INSERT OR IGNORE INTO users(name,salt,hash) VALUES(?,?,?)")
        .run(adminName ? "admin" : name, salt, derived);
      if (!result.changes) {
        db.exec("ROLLBACK");
        return bad(res, "این نام قبلاً انتخاب شده.");
      }
      user = { name: adminName ? "admin" : name, id: result.lastInsertRowid };
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } else {
    if (
      !previous ||
      !timingSafeEqual(derived, previous.hash) ||
      !db
        .prepare("SELECT 1 FROM users WHERE id=? AND salt=?")
        .get(previous.id, salt)
    )
      return bad(res, "نام کاربری یا رمز اشتباه است.", 401);
    user = {
      name: previous.name,
      id: previous.id,
      displayName: previous.display_name ?? null,
      bio: previous.bio ?? null,
      avatar: previous.avatar ?? null,
    };
  }
  const session = token(),
    maxAge = 7 * 86400000;
  db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
    digest(session),
    user.id,
    Date.now() + maxAge,
  );
  if (signup) memberJoined();
  const confirmation = requestConfirmation(req, session);
  res.cookie("hall", session, {
    httpOnly: true,
    sameSite: "lax",
    secure:
      req.secure ||
      req.get("x-forwarded-proto") === "https" ||
      process.env.SECURE_COOKIE === "1",
    maxAge,
  });
  res.json({ ...user, isAdmin: Number(user.id === 1), confirmation });
});
app.use("/api", (req, res, next) =>
  req.user ? next() : bad(res, "دوباره وارد شو.", 401),
);
app.post("/api/password", async (req, res) => {
  const { current, password } = req.body || {};
  if (
    typeof password !== "string" ||
    password.length < 8 ||
    password.length > 128
  )
    return bad(res, "رمز باید بین ۸ تا ۱۲۸ نویسه باشد.");
  if (typeof current !== "string" || current.length > 128 || !current)
    return bad(res, "رمز فعلی درست نیست.");
  const old = db
    .prepare("SELECT salt,hash FROM users WHERE id=?")
    .get(req.user.id);
  if (!timingSafeEqual(old.hash, await derive(current, old.salt)))
    return bad(res, "رمز فعلی درست نیست.");
  if (password === current)
    return bad(res, "رمز جدید باید با رمز فعلی فرق داشته باشد.");
  const salt = token(),
    value = await derive(password, salt);
  db.exec("BEGIN IMMEDIATE");
  try {
    const updated = db
      .prepare("UPDATE users SET salt=?,hash=? WHERE id=? AND salt=?")
      .run(salt, value, req.user.id, old.salt);
    if (!updated.changes) {
      db.exec("ROLLBACK");
      return bad(res, "دوباره وارد شو.", 401);
    }
    db.prepare("DELETE FROM sessions WHERE uid=? AND token<>?").run(
      req.user.id,
      req.session,
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  res.json({});
});
app.post("/api/logout", (req, res) => {
  db.prepare("DELETE FROM sessions WHERE token=?").run(req.session);
  if (!req.tab) res.clearCookie("hall");
  res.json({});
});
const { memberJoined } = installHall(app, bad);
app.use("/api", (req, res) => bad(res, "پیدا نشد.", 404));
app.use(express.static("dist"));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (!err.status) console.error(err.message);
  bad(res, "درخواست انجام نشد.", err.status || 500);
});
const server = app.listen(
  Number(process.env.PORT || 3000),
  process.env.BIND_ADDRESS || "0.0.0.0",
  () => console.log("MamadTube listening", server.address().port),
);
