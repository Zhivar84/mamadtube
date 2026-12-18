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
    const cookie = req.headers.cookie?.match(
      /(?:^|; *)hall=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    if (cookie) {
      req.session = digest(cookie);
      req.user = db
        .prepare(
          "SELECT users.id,name FROM sessions JOIN users ON uid=users.id WHERE token=? AND expires>?",
        )
        .get(req.session, Date.now());
    }
    next();
  },
  express.json({ limit: "32kb" }),
);
app.get("/api/me", (req, res) => res.json(req.user || null));

const hash = promisify(scrypt);
const attempts = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of attempts)
    if (record.end < now) attempts.delete(key);
  for (const table of ["sessions", "invites"])
    db.prepare("DELETE FROM " + table + " WHERE expires<?").run(now);
}, 60000).unref();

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
  const key = req.ip;
  let record = attempts.get(key);
  if (!record || record.end < Date.now()) {
    record = { count: 0, end: Date.now() + 60000 };
    attempts.set(key, record);
  }
  if (++record.count > 30) return bad(res, "یک دقیقه دیگر تلاش کن.", 429);
  const previous = db.prepare("SELECT * FROM users WHERE name=?").get(name);
  const salt = previous?.salt || token();
  const derived = await hash(password, salt, 64, {
    N: 32768,
    maxmem: 64 * 1024 * 1024,
  });
  let user;
  if (signup) {
    const code = digest(typeof invite === "string" ? invite.trim() : "");
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        !db
          .prepare("DELETE FROM invites WHERE code=? AND expires>?")
          .run(code, Date.now()).changes
      ) {
        db.exec("ROLLBACK");
        return bad(res, "کد دعوت معتبر نیست یا منقضی شده.");
      }
      const result = db
        .prepare("INSERT OR IGNORE INTO users(name,salt,hash) VALUES(?,?,?)")
        .run(name, salt, derived);
      if (!result.changes) {
        db.exec("ROLLBACK");
        return bad(res, "این نام قبلاً انتخاب شده.");
      }
      user = { name, id: result.lastInsertRowid };
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } else {
    if (!previous || !timingSafeEqual(derived, previous.hash))
      return bad(res, "نام کاربری یا رمز اشتباه است.", 401);
    user = { name: previous.name, id: previous.id };
  }
  const session = token(),
    maxAge = 7 * 86400000;
  db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
    digest(session),
    user.id,
    Date.now() + maxAge,
  );
  res.cookie("hall", session, {
    httpOnly: true,
    sameSite: "lax",
    secure:
      req.secure ||
      req.get("x-forwarded-proto") === "https" ||
      process.env.SECURE_COOKIE === "1",
    maxAge,
  });
  res.json(user);
});
app.use("/api", (req, res, next) =>
  req.user ? next() : bad(res, "دوباره وارد شو.", 401),
);
app.post("/api/logout", (req, res) => {
  db.prepare("DELETE FROM sessions WHERE token=?").run(req.session);
  res.clearCookie("hall").json({});
});
installHall(app, bad);
app.use("/api", (req, res) => bad(res, "پیدا نشد.", 404));
app.use(express.static("dist"));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (!err.status) console.error(err.message);
  bad(res, "درخواست انجام نشد.", err.status || 500);
});
const server = app.listen(Number(process.env.PORT || 3000), "0.0.0.0", () =>
  console.log("MamadTube listening", server.address().port),
);
