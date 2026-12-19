import { withMedia } from "./access.js";
import { db, token, storage, invite } from "./database.js";
import { AccessToken, TrackSource } from "livekit-server-sdk";
import express from "express";
import { appendFileSync, statSync, unlinkSync, statfsSync } from "node:fs";
import path from "node:path";

const validKinds = ["chat", "posts", "videos", "files"];
const areas = new Set([
  "home",
  "voice",
  "stream",
  "call",
  "broadcast",
  "watch",
  ...validKinds,
]);
const playable = new Set([
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/png",
  "video/mp4",
  "video/webm",
  "video/ogg",
  "audio/mpeg",
  "audio/wav",
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
]);
const diskPath = (id) => path.join(storage, id + ".bin");
const bytes = (id) =>
  statSync(diskPath(id), { throwIfNoEntry: false })?.size || 0;
const chunk = 4 * 1024 * 1024;

export function installHall(app, bad) {
  const events = new Map();
  function publishPresence() {
    // A user with several tabs appears once. Prefer an active call to an open page.
    const distinct = new Map();
    for (const person of events.values()) {
      if (
        !["call", "watch", "broadcast"].includes(distinct.get(person.id)?.area)
      )
        distinct.set(person.id, person);
    }
    const people = [...distinct.values()];
    const message = "event: presence\ndata: " + JSON.stringify(people) + "\n\n";
    // Tabs opened before the dashboard update expect an array of names.
    const names =
      "event: presence\ndata: " +
      JSON.stringify(people.map((person) => person.name)) +
      "\n\n";
    for (const stream of events.keys())
      stream.write(stream.locals.legacyPresence ? names : message);
  }
  const notify = () =>
    events.forEach((_, stream) => stream.write("data: changed\n\n"));
  app.get("/api/events", (req, res) => {
    res.set({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    res.locals.legacyPresence = req.query.area === undefined;
    const area = areas.has(req.query.area) ? req.query.area : null;
    events.set(res, { id: req.user.id, name: req.user.name, area });
    publishPresence();
    const timer = setInterval(() => {
      if (
        !db
          .prepare("SELECT uid FROM sessions WHERE token=? AND expires>?")
          .get(req.session, Date.now())
      )
        res.end();
      else res.write(": heartbeat\n\n");
    }, 20000);
    res.on("close", () => {
      clearInterval(timer);
      events.delete(res);
      // Avoid flashing offline when switching areas.
      setTimeout(publishPresence, 250).unref();
    });
  });
  app.post("/api/invite", (req, res) => {
    res.json({ code: invite() });
  });
  // Share only the actor and time of a group action, never message or file content.
  app.get("/api/activity", (req, res) => {
    res.json(
      db
        .prepare(
          `SELECT e.id,e.kind,e.created,u.name
      FROM entries e JOIN users u ON e.uid=u.id
      ORDER BY e.id DESC LIMIT 3`,
        )
        .all(),
    );
  });
  app.get("/api/items/:kind", (req, res) => {
    const { kind } = req.params;
    if (!validKinds.includes(kind)) return bad(res, "بخش نامعتبر است.");
    const filter =
      kind === "files"
        ? "e.file IS NOT NULL"
        : kind === "videos"
          ? "f.mime LIKE 'video/%'"
          : "e.kind=@kind";
    const args = {
      uid: req.user.id,
      before: Number(req.query.before) || Number.MAX_SAFE_INTEGER,
    };
    if (filter === "e.kind=@kind") args.kind = kind;
    res.json(
      db
        .prepare(
          `SELECT e.*,u.name,f.filename,f.size,f.mime,
        (SELECT count(*) FROM likes WHERE entry=e.id) AS likes,
        EXISTS(SELECT 1 FROM likes WHERE entry=e.id AND uid=@uid) AS liked
        FROM entries e JOIN users u ON u.id=e.uid LEFT JOIN files f ON f.id=e.file
        WHERE ${filter} AND e.id<@before ORDER BY e.id DESC LIMIT 50`,
        )
        .all(args)
        .map((item) => withMedia(req, item)),
    );
  });
  app.post("/api/items/:kind", (req, res) => {
    const { kind } = req.params;
    const { body = "", file = null } = req.body || {};
    if (
      !validKinds.includes(kind) ||
      typeof body !== "string" ||
      body.length > 4000 ||
      (!file && !body.trim())
    )
      return bad(res, "متن یا فایل لازم است.");
    const f =
      typeof file === "string" &&
      db
        .prepare("SELECT * FROM files WHERE id=? AND uid=? AND ready=1")
        .get(file, req.user.id);
    if (
      (file !== null && !f) ||
      (kind === "files" && !f) ||
      (kind === "videos" && !f?.mime?.startsWith("video/"))
    )
      return bad(res, "فایل مناسب را انتخاب کن.");
    const r = db
      .prepare(
        "INSERT OR IGNORE INTO entries(kind,uid,body,file,created) VALUES(?,?,?,?,?)",
      )
      .run(kind, req.user.id, body.trim(), file, Date.now());
    if (!r.changes) return bad(res, "این فایل قبلاً ارسال شده.");
    notify();
    res.json({ id: r.lastInsertRowid });
  });
  app.post("/api/like/:id", (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare("SELECT id FROM entries WHERE id=?").get(id))
      return bad(res, "مطلب پیدا نشد.", 404);
    if (
      !db
        .prepare("DELETE FROM likes WHERE entry=? AND uid=?")
        .run(id, req.user.id).changes
    )
      db.prepare("INSERT INTO likes VALUES(?,?)").run(id, req.user.id);
    notify();
    res.json({});
  });

  // One application process. Accept small sequential chunks and verify on-disk offsets before append.
  app.post("/api/upload", (req, res) => {
    const { filename, mime, size } = req.body || {};
    if (
      typeof filename !== "string" ||
      !filename ||
      filename.length > 250 ||
      !Number.isSafeInteger(size) ||
      size <= 0
    )
      return bad(res, "نام یا اندازهٔ فایل معتبر نیست.");
    const id = token();
    db.prepare(
      "INSERT INTO files(id,uid,filename,mime,size,created) VALUES(?,?,?,?,?,?)",
    ).run(
      id,
      req.user.id,
      path.basename(filename).replace(/[\x00-\x1f]/g, ""),
      playable.has(mime) ? mime : "application/octet-stream",
      size,
      Date.now(),
    );
    res.json({ id, chunk });
  });
  app.put(
    "/api/upload/:id",
    express.raw({
      type: "application/octet-stream",
      limit: chunk,
      inflate: false,
    }),
    (req, res) => {
      const { id } = req.params;
      const f = db
        .prepare("SELECT * FROM files WHERE id=? AND uid=?")
        .get(id, req.user.id);
      if (!f) return bad(res, "آپلود پیدا نشد.", 404);
      const offset = bytes(id);
      if (f.ready || offset !== Number(req.query.offset))
        return res.json({ offset });
      if (
        !Buffer.isBuffer(req.body) ||
        !req.body.length ||
        offset + req.body.length > f.size
      )
        return bad(res, "بخش فایل معتبر نیست.");
      const { bavail, bsize } = statfsSync(storage);
      if (bavail * bsize < req.body.length + 128 * 1024 * 1024)
        return bad(res, "فضای ذخیره‌سازی کافی نیست.", 507);
      appendFileSync(diskPath(id), req.body, { mode: 0o600 });
      const next = offset + req.body.length;
      db.prepare("UPDATE files SET ready=?,created=? WHERE id=?").run(
        Number(next === f.size),
        Date.now(),
        id,
      );
      res.json({ offset: next });
    },
  );
  setInterval(() => {
    const stale = db
      .prepare(
        "SELECT id FROM files WHERE created<? AND NOT EXISTS(SELECT 1 FROM entries WHERE file=files.id)",
      )
      .all(Date.now() - 86400000);
    for (const { id } of stale) {
      try {
        if (bytes(id)) unlinkSync(diskPath(id));
        db.prepare("DELETE FROM files WHERE id=?").run(id);
      } catch (e) {
        console.error(e.message);
      }
    }
  }, 3600000).unref();
  app.get("/api/file/:id", (req, res) => {
    const f = db
      .prepare(
        "SELECT f.* FROM files f JOIN entries e ON f.id=e.file WHERE f.id=? AND f.ready=1",
      )
      .get(req.params.id);
    if (!f) return bad(res, "فایل پیدا نشد.", 404);
    res.set("Content-Security-Policy", "default-src 'none'; sandbox");
    if (!playable.has(f.mime) || req.query.download) res.attachment(f.filename);
    res.type(f.mime).sendFile(diskPath(f.id));
  });
  app.post("/api/rtc", (req, res, next) => {
    const {
      LIVEKIT_URL: url,
      LIVEKIT_API_KEY: key,
      LIVEKIT_API_SECRET: secret,
    } = process.env;
    if (!url || !key || !secret)
      return bad(
        res,
        "سرور صدای زنده و استریم هنوز به این نسخه وصل نشده.",
        503,
      );
    const { mode } = req.body || {};
    if (!["voice", "watch", "broadcast"].includes(mode))
      return bad(res, "نوع اتصال معتبر نیست.");
    const access = new AccessToken(key, secret, {
      identity: "u" + req.user.id,
      name: req.user.name,
      ttl: "10m",
    });
    access.addGrant({
      room: mode === "voice" ? "mamadtube-voice" : "mamadtube-live",
      roomJoin: true,
      canPublish: mode !== "watch",
      canSubscribe: true,
      canPublishData: false,
      ...(mode === "voice"
        ? { canPublishSources: [TrackSource.MICROPHONE] }
        : {}),
    });
    access
      .toJwt()
      .then((jwt) => res.json({ url, jwt }))
      .catch(next);
  });
}
