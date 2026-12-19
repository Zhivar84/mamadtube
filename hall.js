import { withMedia } from "./access.js";
import { db, token, storage, invite } from "./database.js";
import {
  RoomServiceClient,
  AccessToken,
  TrackSource,
} from "livekit-server-sdk";
import express from "express";
import {
  openSync,
  readSync,
  closeSync,
  appendFileSync,
  statSync,
  unlinkSync,
  statfsSync,
} from "node:fs";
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
  const member = (gid, uid) =>
    Number.isSafeInteger(gid) &&
    db.prepare("SELECT 1 FROM members WHERE gid=? AND uid=?").get(gid, uid);
  function notify(sender, peer, gid) {
    events.forEach(({ id }, stream) => {
      if (gid ? member(gid, id) : peer == null || id === sender || id === peer)
        stream.write("data: changed\n\n");
    });
  }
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
    const { permanent = false, custom = "" } = req.body || {};
    if (typeof permanent !== "boolean" || typeof custom !== "string")
      return bad(res, "درخواست نامعتبر است.");
    const key = custom.trim().normalize("NFC");
    if (
      key &&
      (!permanent ||
        !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}_.\u200c-]{3,63}$/u.test(key))
    )
      return bad(res, "کد باید ۴ تا ۶۴ نویسه باشد و با حرف یا عدد شروع شود.");
    const code = invite(permanent ? req.user.id : null, key);
    if (!code)
      return bad(res, "این کد قبلاً انتخاب شده. یه کد دیگه امتحان کن.", 409);
    res.json({ code, permanent });
  });
  app.get("/api/invites", (req, res) => {
    res.json(
      db
        .prepare(
          "SELECT reference,hint,created FROM invites WHERE owner=? AND expires IS NULL ORDER BY created DESC",
        )
        .all(req.user.id),
    );
  });
  app.post("/api/invites/:reference/revoke", (req, res) => {
    const result = db
      .prepare(
        "DELETE FROM invites WHERE owner=? AND reference=? AND expires IS NULL",
      )
      .run(req.user.id, req.params.reference);
    if (!result.changes) return bad(res, "پیدا نشد.", 404);
    res.json({});
  });
  // Share only the actor and time of a group action, never message or file content.
  app.get("/api/activity", (req, res) => {
    res.json(
      db
        .prepare(
          `SELECT e.id,e.kind,e.created,u.name
      FROM entries e JOIN users u ON e.uid=u.id
      WHERE e.gid IS NULL AND e.peer IS NULL ORDER BY e.id DESC LIMIT 3`,
        )
        .all(),
    );
  });
  app.get("/api/groups", (req, res) =>
    res.json(
      db
        .prepare(
          "SELECT c.id,c.name,c.owner,(SELECT count(*) FROM members WHERE gid=c.id) AS total FROM circles c JOIN members m ON m.gid=c.id WHERE m.uid=? ORDER BY c.id DESC",
        )
        .all(req.user.id),
    ),
  );
  app.post("/api/groups", (req, res) => {
    const { name, ids } = req.body || {};
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 60 ||
      !Array.isArray(ids) ||
      ids.some(
        (id) =>
          !Number.isSafeInteger(id) ||
          !db.prepare("SELECT 1 FROM users WHERE id=?").get(id),
      )
    )
      return bad(res, "درخواست نامعتبر است.");
    const owner = req.user.id;
    db.exec("BEGIN IMMEDIATE");
    let gid;
    try {
      gid = db
        .prepare("INSERT INTO circles(name,owner) VALUES(?,?)")
        .run(name.trim(), owner).lastInsertRowid;
      const add = db.prepare("INSERT INTO members VALUES(?,?)");
      for (const id of new Set([owner, ...ids])) add.run(gid, id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    notify(owner, null, gid);
    res.json({ id: gid, name: name.trim(), owner });
  });
  app.get("/api/groups/:id/members", (req, res) => {
    const gid = Number(req.params.id);
    if (!member(gid, req.user.id)) return bad(res, "پیدا نشد.", 404);
    res.json(
      db
        .prepare("SELECT uid FROM members WHERE gid=?")
        .all(gid)
        .map((row) => row.uid),
    );
  });
  app.post("/api/groups/:id/add", (req, res) => {
    const gid = Number(req.params.id),
      { ids } = req.body || {};
    if (
      !Number.isSafeInteger(gid) ||
      !db
        .prepare("SELECT 1 FROM circles WHERE id=? AND owner=?")
        .get(gid, req.user.id)
    )
      return bad(res, "پیدا نشد.", 404);
    if (
      !Array.isArray(ids) ||
      ids.some(
        (id) =>
          !Number.isSafeInteger(id) ||
          !db.prepare("SELECT 1 FROM users WHERE id=?").get(id),
      )
    )
      return bad(res, "درخواست نامعتبر است.");
    const add = db.prepare("INSERT OR IGNORE INTO members VALUES(?,?)");
    for (const id of ids) add.run(gid, id);
    notify(req.user.id, null, gid);
    res.json({});
  });
  app.get("/api/contacts", (req, res) => {
    res.json(
      db
        .prepare(
          `SELECT u.id,u.name,
     (SELECT MAX(e.id) FROM entries e WHERE (e.uid=u.id AND e.peer=@me) OR (e.peer=u.id AND e.uid=@me)) AS latest,
     (SELECT count(*) FROM entries e WHERE e.peer=@me AND e.uid=u.id AND e.id>coalesce(s.last,0)) AS unread
     FROM users u LEFT JOIN seen s ON s.uid=@me AND s.peer=u.id WHERE u.id!=@me ORDER BY latest DESC,u.name`,
        )
        .all({ me: req.user.id }),
    );
  });
  app.post("/api/seen", (req, res) => {
    const { peer, id } = req.body || {};
    if (
      !Number.isSafeInteger(peer) ||
      !Number.isSafeInteger(id) ||
      !db
        .prepare("SELECT 1 FROM entries WHERE id=? AND uid=? AND peer=?")
        .get(id, peer, req.user.id)
    )
      return bad(res, "درخواست نامعتبر است.");
    const r = db
      .prepare(
        `INSERT INTO seen(uid,peer,last) VALUES(?,?,?) ON CONFLICT(uid,peer) DO UPDATE SET last=excluded.last WHERE last<excluded.last`,
      )
      .run(req.user.id, peer, id);
    if (r.changes) notify(req.user.id, req.user.id);
    res.json({});
  });
  app.get("/api/library", (req, res) => {
    res.json(
      db
        .prepare(
          "SELECT a.file AS art,a.style,f.filename FROM art a JOIN files f ON f.id=a.file WHERE f.uid=? ORDER BY a.rowid DESC",
        )
        .all(req.user.id)
        .map((item) => withMedia(req, item)),
    );
  });
  app.post("/api/library", (req, res) => {
    const { file, style } = req.body || {};
    const f =
      typeof file === "string" &&
      db
        .prepare(
          "SELECT * FROM files WHERE id=? AND uid=? AND ready=1 AND NOT EXISTS(SELECT 1 FROM entries WHERE file=files.id)",
        )
        .get(file, req.user.id);
    if (
      !f ||
      !["emoji", "gif"].includes(style) ||
      !f.mime.startsWith("image/") ||
      (style === "gif" && f.mime !== "image/gif")
    )
      return bad(res, "فایل مناسب را انتخاب کن.");
    const header = Buffer.alloc(12);
    const fd = openSync(diskPath(file), "r");
    try {
      readSync(fd, header, 0, 12, 0);
    } finally {
      closeSync(fd);
    }
    const valid = {
      "image/gif": ["GIF89a", "GIF87a"].includes(
        header.toString("ascii", 0, 6),
      ),
      "image/png": header.toString("hex", 0, 8) === "89504e470d0a1a0a",
      "image/jpeg": header.toString("hex", 0, 3) === "ffd8ff",
      "image/webp":
        header.toString("ascii", 0, 4) === "RIFF" &&
        header.toString("ascii", 8, 12) === "WEBP",
    };
    if (!valid[f.mime]) return bad(res, "فایل مناسب را انتخاب کن.");
    db.prepare("INSERT OR IGNORE INTO art VALUES(?,?)").run(file, style);
    res.json(withMedia(req, { art: file, style, filename: f.filename }));
  });
  app.get("/api/items/:kind", (req, res) => {
    const { kind } = req.params;
    if (!validKinds.includes(kind)) return bad(res, "بخش نامعتبر است.");
    const peer = req.query.peer === undefined ? null : Number(req.query.peer);
    if (
      peer !== null &&
      (kind !== "chat" ||
        !Number.isSafeInteger(peer) ||
        peer <= 0 ||
        peer === req.user.id)
    )
      return bad(res, "درخواست نامعتبر است.");
    const gid = req.query.group === undefined ? null : Number(req.query.group);
    if (
      gid !== null &&
      (kind !== "chat" || peer !== null || !member(gid, req.user.id))
    )
      return bad(res, "پیدا نشد.", 404);
    const scope =
      gid !== null
        ? "e.gid=@gid"
        : peer === null
          ? "e.peer IS NULL AND e.gid IS NULL"
          : "((e.peer=@peer AND e.uid=@uid) OR (e.peer=@uid AND e.uid=@peer))";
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
    if (gid !== null) args.gid = gid;
    if (peer !== null) args.peer = peer;
    if (filter === "e.kind=@kind") args.kind = kind;
    res.json(
      db
        .prepare(
          `SELECT e.*,a.style,u.name,f.filename,f.size,f.mime,
        parent.name AS replyName,substr(original.body,1,160) AS replyText,
        (SELECT count(*) FROM likes WHERE entry=e.id) AS likes,
        EXISTS(SELECT 1 FROM likes WHERE entry=e.id AND uid=@uid) AS liked
        FROM entries e JOIN users u ON u.id=e.uid LEFT JOIN files f ON f.id=e.file
        LEFT JOIN entries original ON original.id=e.reply
        LEFT JOIN users parent ON parent.id=original.uid
        LEFT JOIN art a ON a.file=e.art WHERE ${scope} AND ${filter} AND e.id<@before ORDER BY e.id DESC LIMIT 50`,
        )
        .all(args)
        .map((item) => withMedia(req, item)),
    );
  });
  app.post("/api/items/:kind", (req, res) => {
    const { kind } = req.params;
    const {
      body = "",
      file = null,
      peer = null,
      art = null,
      reply = null,
      group: gid = null,
    } = req.body || {};
    if (
      peer !== null &&
      (kind !== "chat" ||
        !Number.isSafeInteger(peer) ||
        peer === req.user.id ||
        !db.prepare("SELECT 1 FROM users WHERE id=?").get(peer))
    )
      return bad(res, "درخواست نامعتبر است.");
    if (
      gid !== null &&
      (kind !== "chat" || peer !== null || !member(gid, req.user.id))
    )
      return bad(res, "پیدا نشد.", 404);
    if (reply !== null) {
      const original =
        Number.isSafeInteger(reply) &&
        db
          .prepare(
            "SELECT uid,peer,gid FROM entries WHERE id=? AND kind='chat'",
          )
          .get(reply);
      const sameThread =
        original &&
        original.gid === gid &&
        (peer === null
          ? original.peer === null
          : (original.uid === req.user.id && original.peer === peer) ||
            (original.uid === peer && original.peer === req.user.id));
      if (kind !== "chat" || !sameThread)
        return bad(res, "درخواست نامعتبر است.");
    }
    if (
      art !== null &&
      (kind !== "chat" ||
        file !== null ||
        typeof art !== "string" ||
        !db
          .prepare(
            "SELECT 1 FROM art a JOIN files f ON a.file=f.id WHERE f.id=? AND f.uid=?",
          )
          .get(art, req.user.id))
    )
      return bad(res, "فایل مناسب را انتخاب کن.");
    if (
      !validKinds.includes(kind) ||
      typeof body !== "string" ||
      body.length > 4000 ||
      (!file && !art && !body.trim())
    )
      return bad(res, "متن یا فایل لازم است.");
    const f =
      typeof file === "string" &&
      db
        .prepare(
          "SELECT * FROM files WHERE id=? AND uid=? AND ready=1 AND NOT EXISTS(SELECT 1 FROM art WHERE file=files.id)",
        )
        .get(file, req.user.id);
    if (
      (file !== null && !f) ||
      (kind === "files" && !f) ||
      (kind === "videos" && !f?.mime?.startsWith("video/"))
    )
      return bad(res, "فایل مناسب را انتخاب کن.");
    const r = db
      .prepare(
        "INSERT OR IGNORE INTO entries(kind,uid,body,file,created,peer,art,reply,gid) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        kind,
        req.user.id,
        body.trim(),
        file,
        Date.now(),
        peer,
        art,
        reply,
        gid,
      );
    if (!r.changes) return bad(res, "این فایل قبلاً ارسال شده.");
    notify(req.user.id, peer, gid);
    res.json({ id: r.lastInsertRowid });
  });
  app.post("/api/like/:id", (req, res) => {
    const id = Number(req.params.id);
    const entry = db
      .prepare(
        "SELECT peer,uid,gid FROM entries WHERE id=? AND (peer IS NULL OR uid=? OR peer=?)",
      )
      .get(id, req.user.id, req.user.id);
    if (!entry || (entry.gid && !member(entry.gid, req.user.id)))
      return bad(res, "مطلب پیدا نشد.", 404);
    if (
      !db
        .prepare("DELETE FROM likes WHERE entry=? AND uid=?")
        .run(id, req.user.id).changes
    )
      db.prepare("INSERT INTO likes VALUES(?,?)").run(id, req.user.id);
    notify(entry.uid, entry.peer, entry.gid);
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
        "SELECT id FROM files WHERE created<? AND NOT EXISTS(SELECT 1 FROM entries WHERE file=files.id) AND NOT EXISTS(SELECT 1 FROM art WHERE file=files.id)",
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
  // Stream chat travels over the SFU. Share only explicitly selected library art.
  const sharedArt = new Map();
  setInterval(() => {
    for (const [id, until] of sharedArt)
      if (until <= Date.now()) sharedArt.delete(id);
  }, 60000).unref();
  app.post("/api/live-art", (req, res) => {
    const id = req.body?.art;
    if (
      typeof id !== "string" ||
      !db
        .prepare(
          "SELECT 1 FROM files f JOIN art a ON a.file=f.id WHERE f.id=? AND f.uid=?",
        )
        .get(id, req.user.id)
    )
      return bad(res, "فایل پیدا نشد.", 404);
    sharedArt.set(id, Date.now() + 3600000);
    res.json({ art: id });
  });
  app.get("/api/live-art/:id", (req, res) => {
    if (!(sharedArt.get(req.params.id) > Date.now()))
      return bad(res, "فایل پیدا نشد.", 404);
    res.json(withMedia(req, { art: req.params.id }));
  });
  app.get("/api/file/:id", (req, res) => {
    const f = db
      .prepare(
        `SELECT f.* FROM files f WHERE f.id=@file AND f.ready=1 AND (
          ((f.uid=@me OR @shared=1) AND EXISTS(SELECT 1 FROM art WHERE file=f.id))
          OR EXISTS(SELECT 1 FROM entries e WHERE (e.file=f.id OR e.art=f.id)
          AND (e.gid IS NULL OR EXISTS(SELECT 1 FROM members WHERE gid=e.gid AND uid=@me)) AND (e.peer IS NULL OR e.uid=@me OR e.peer=@me)))`,
      )
      .get({
        file: req.params.id,
        me: req.user.id,
        shared: Number(sharedArt.get(req.params.id) > Date.now()),
      });
    if (!f) return bad(res, "فایل پیدا نشد.", 404);
    res.set("Content-Security-Policy", "default-src 'none'; sandbox");
    if (!playable.has(f.mime) || req.query.download) res.attachment(f.filename);
    res.type(f.mime).sendFile(diskPath(f.id));
  });
  app.get("/api/voice-rooms", (req, res) =>
    res.json(db.prepare("SELECT * FROM voiceRooms ORDER BY id").all()),
  );
  app.post("/api/voice-rooms", (req, res) => {
    const name = req.body?.name;
    if (typeof name !== "string" || !name.trim() || name.length > 48)
      return bad(res, "درخواست نامعتبر است.");
    if (
      !db
        .prepare("INSERT OR IGNORE INTO voiceRooms(name) VALUES(?)")
        .run(name.trim()).changes
    )
      return bad(res, "این نام قبلاً انتخاب شده.");
    notify();
    res.json({});
  });
  // All open lobbies poll the same SFU. Share discovery, never media or grants.
  let discovery,
    validUntil = 0;
  async function discover() {
    const {
      LIVEKIT_URL: url,
      LIVEKIT_API_KEY: key,
      LIVEKIT_API_SECRET: secret,
    } = process.env;
    if (!url || !key || !secret) return [];
    const client = new RoomServiceClient(
      process.env.LIVEKIT_INTERNAL_URL || url.replace(/^ws/, "http"),
      key,
      secret,
    );
    const rooms = (await client.listRooms()).filter((r) =>
      /^mamadtube-live-[0-9]+$/.test(r.name),
    );
    const hosts = await Promise.all(
      rooms.map(async (r) => {
        const id = Number(r.name.split("-").at(-1));
        const participants = await client.listParticipants(r.name);
        return participants.some((p) => p.identity === "u" + id)
          ? db.prepare("SELECT id,name FROM users WHERE id=?").get(id)
          : null;
      }),
    );
    return hosts.filter(Boolean);
  }
  app.get("/api/streams", async (req, res) => {
    if (!discovery || Date.now() > validUntil) {
      validUntil = Infinity;
      discovery = discover().finally(() => {
        validUntil = Date.now() + 1000;
      });
    }
    res.json(await discovery);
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
    const roomId =
      mode === "broadcast"
        ? req.user.id
        : mode === "watch"
          ? req.body.host
          : (req.body.channel ?? 1);
    const table = mode === "voice" ? "voiceRooms" : "users";
    if (
      !Number.isSafeInteger(roomId) ||
      !db.prepare("SELECT 1 FROM " + table + " WHERE id=?").get(roomId) ||
      (mode === "watch" && roomId === req.user.id)
    )
      return bad(res, "درخواست نامعتبر است.");
    const access = new AccessToken(key, secret, {
      identity: "u" + req.user.id,
      name: req.user.name,
      ttl: "10m",
    });
    access.addGrant({
      room:
        (mode === "voice" ? "mamadtube-voice-" : "mamadtube-live-") + roomId,
      roomJoin: true,
      canPublish: mode !== "watch",
      canSubscribe: true,
      canPublishData: mode !== "voice",
      ...(mode === "voice"
        ? { canPublishSources: [TrackSource.MICROPHONE] }
        : {}),
    });
    access
      .toJwt()
      .then((jwt) => res.json({ url, jwt }))
      .catch(next);
  });
  return { memberJoined: () => notify() };
}
