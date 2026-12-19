import { withMedia, withAvatar, signFileTicket } from "./access.js";
import { db, token, storage, invite } from "./database.js";
import { randomBytes } from "node:crypto";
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
const mimeByExt = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogg": "video/ogg",
  ".ogv": "video/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
};
function resolveMime(filename, mime) {
  if (playable.has(mime)) return mime;
  const ext = path.extname(filename).toLowerCase();
  return mimeByExt[ext] || "application/octet-stream";
}
const diskPath = (id) => path.join(storage, id + ".bin");
const bytes = (id) =>
  statSync(diskPath(id), { throwIfNoEntry: false })?.size || 0;
const chunk = 4 * 1024 * 1024;
function isValidImageFile(fileId, mime) {
  if (!["image/gif", "image/png", "image/jpeg", "image/webp"].includes(mime))
    return false;
  const header = Buffer.alloc(12);
  let fd;
  try {
    fd = openSync(diskPath(fileId), "r");
    const count = readSync(fd, header, 0, 12, 0);
    if (count < 3) return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  return {
    "image/gif": ["GIF89a", "GIF87a"].includes(header.toString("ascii", 0, 6)),
    "image/png": header.toString("hex", 0, 8) === "89504e470d0a1a0a",
    "image/jpeg": header.toString("hex", 0, 3) === "ffd8ff",
    "image/webp":
      header.toString("ascii", 0, 4) === "RIFF" &&
      header.toString("ascii", 8, 12) === "WEBP",
  }[mime];
}
function cleanupUnusedFile(fileId) {
  if (!fileId) return;
  const used = db
    .prepare(
      `SELECT 1 FROM entries WHERE file=? OR art=?
       UNION ALL SELECT 1 FROM art WHERE file=?
       UNION ALL SELECT 1 FROM users WHERE avatar=?
       LIMIT 1`,
    )
    .get(fileId, fileId, fileId, fileId);
  if (used) return;
  try {
    if (bytes(fileId)) unlinkSync(diskPath(fileId));
    db.prepare("DELETE FROM files WHERE id=?").run(fileId);
  } catch (e) {
    console.error(e.message);
  }
}

export function installHall(app, bad) {
  const events = new Map();
  function safeWrite(stream, payload) {
    try {
      if (!stream.destroyed && !stream.writableEnded) {
        stream.write(payload);
        return true;
      }
    } catch {}
    events.delete(stream);
    return false;
  }
  function getPresencePeople() {
    // A user with several tabs appears once. Prefer an active call to an open page.
    const distinct = new Map();
    for (const person of events.values()) {
      if (
        !["call", "watch", "broadcast"].includes(distinct.get(person.id)?.area)
      )
        distinct.set(person.id, person);
    }
    return [...distinct.values()];
  }
  function publishPresence() {
    const people = getPresencePeople();
    const message = "event: presence\ndata: " + JSON.stringify(people) + "\n\n";
    // Tabs opened before the dashboard update expect an array of names.
    const names =
      "event: presence\ndata: " +
      JSON.stringify(people.map((person) => person.name)) +
      "\n\n";
    for (const stream of [...events.keys()]) {
      if (stream.locals.legacyPresence) {
        safeWrite(stream, names);
      } else if (stream.locals.tabSession) {
        const signed = people.map((p) =>
          p.avatar
            ? {
                ...p,
                avatarMedia: signFileTicket(
                  stream.locals.session,
                  stream.locals.sessionRow,
                  p.avatar,
                ),
              }
            : p,
        );
        safeWrite(
          stream,
          "event: presence\ndata: " + JSON.stringify(signed) + "\n\n",
        );
      } else {
        safeWrite(stream, message);
      }
    }
  }
  const member = (gid, uid) =>
    Number.isSafeInteger(gid) &&
    db.prepare("SELECT 1 FROM members WHERE gid=? AND uid=?").get(gid, uid);
  function notify(sender, peer, gid) {
    for (const [stream, { id }] of [...events.entries()]) {
      if (gid ? member(gid, id) : peer == null || id === sender || id === peer)
        safeWrite(stream, "data: changed\n\n");
    }
  }
  app.get("/api/events", (req, res) => {
    res.set({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    res.locals.legacyPresence = req.query.area === undefined;
    res.locals.tabSession = req.tab;
    res.locals.session = req.session;
    res.locals.sessionRow = req.sessionRow;
    const area = areas.has(req.query.area) ? req.query.area : null;
    events.set(res, {
      id: req.user.id,
      name: req.user.name,
      displayName: req.user.displayName ?? null,
      avatar: req.user.avatar ?? null,
      area,
    });
    publishPresence();
    const timer = setInterval(() => {
      if (
        !db
          .prepare("SELECT uid FROM sessions WHERE token=? AND expires>?")
          .get(req.session, Date.now())
      )
        res.end();
      else safeWrite(res, ": heartbeat\n\n");
    }, 20000);
    res.on("close", () => {
      clearInterval(timer);
      events.delete(res);
      // Avoid flashing offline when switching areas.
      setTimeout(publishPresence, 250).unref();
    });
  });
  app.get("/api/profile/:id", (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0)
      return bad(res, "درخواست نامعتبر است.");
    const row = db
      .prepare(
        `SELECT u.id,u.name,u.display_name AS displayName,u.bio,u.avatar,u.id=1 AS isAdmin,
        (SELECT count(*) FROM entries e WHERE e.uid=u.id AND e.gid IS NULL AND e.peer IS NULL AND e.kind='posts') AS posts,
        (SELECT count(*) FROM entries e JOIN files f ON f.id=e.file WHERE e.uid=u.id AND e.gid IS NULL AND e.peer IS NULL AND f.mime LIKE 'video/%') AS videos,
        (SELECT count(*) FROM entries e WHERE e.uid=u.id AND e.gid IS NULL AND e.peer IS NULL AND e.file IS NOT NULL) AS files
        FROM users u WHERE u.id=?`,
      )
      .get(id);
    if (!row) return bad(res, "پیدا نشد.", 404);
    const livePerson = getPresencePeople().find((p) => p.id === id);
    const { posts, videos, files, ...profile } = row;
    res.json(
      withAvatar(req, {
        ...profile,
        online: Boolean(livePerson),
        area: livePerson?.area ?? null,
        stats: { posts, videos, files },
      }),
    );
  });
  app.post("/api/profile", (req, res) => {
    const { displayName, bio, avatar } = req.body || {};
    const current = db
      .prepare("SELECT display_name AS displayName,bio,avatar FROM users WHERE id=?")
      .get(req.user.id);
    let nextName = current.displayName;
    let nextBio = current.bio;
    let nextAvatar = current.avatar;
    if (displayName !== undefined) {
      if (displayName !== null && typeof displayName !== "string")
        return bad(res, "درخواست نامعتبر است.");
      const trimmed = (displayName || "").trim().normalize("NFC");
      if (trimmed.length > 40)
        return bad(res, "نام نمایشی باید حداکثر ۴۰ نویسه باشد.");
      nextName = trimmed || null;
    }
    if (bio !== undefined) {
      if (bio !== null && typeof bio !== "string")
        return bad(res, "درخواست نامعتبر است.");
      const trimmed = (bio || "").trim().normalize("NFC");
      if (trimmed.length > 240)
        return bad(res, "درباره من باید حداکثر ۲۴۰ نویسه باشد.");
      nextBio = trimmed || null;
    }
    if (avatar !== undefined) {
      if (avatar === null) {
        nextAvatar = null;
      } else {
        const f =
          typeof avatar === "string" &&
          db
            .prepare(
              `SELECT * FROM files WHERE id=? AND uid=? AND ready=1
               AND NOT EXISTS(SELECT 1 FROM entries WHERE file=files.id)
               AND NOT EXISTS(SELECT 1 FROM art WHERE file=files.id)`,
            )
            .get(avatar, req.user.id);
        if (!f || !isValidImageFile(avatar, f.mime))
          return bad(res, "فایل مناسب را انتخاب کن.");
        nextAvatar = avatar;
      }
    }
    const previousAvatar = current.avatar;
    db.prepare(
      "UPDATE users SET display_name=?,bio=?,avatar=? WHERE id=?",
    ).run(nextName, nextBio, nextAvatar, req.user.id);
    if (previousAvatar && previousAvatar !== nextAvatar)
      cleanupUnusedFile(previousAvatar);
    for (const [stream, info] of events.entries()) {
      if (info.id === req.user.id)
        events.set(stream, {
          ...info,
          displayName: nextName,
          avatar: nextAvatar,
        });
    }
    publishPresence();
    notify();
    res.json(
      withAvatar(req, {
        id: req.user.id,
        name: req.user.name,
        displayName: nextName,
        bio: nextBio,
        avatar: nextAvatar,
        isAdmin: req.user.isAdmin,
      }),
    );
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
  app.post("/api/groups/:id/leave", (req, res) => {
    const gid = Number(req.params.id);
    if (!Number.isSafeInteger(gid) || !member(gid, req.user.id))
      return bad(res, "پیدا نشد.", 404);
    const group = db.prepare("SELECT owner FROM circles WHERE id=?").get(gid);
    if (group?.owner === req.user.id)
      return bad(res, "سازندهٔ گروه نمی‌تواند گروه را ترک کند.");
    db.prepare("DELETE FROM members WHERE gid=? AND uid=?").run(
      gid,
      req.user.id,
    );
    notify(req.user.id, null, gid);
    res.json({});
  });
  app.get("/api/contacts", (req, res) => {
    res.json(
      db
        .prepare(
          `SELECT u.id,u.name,u.display_name AS displayName,u.bio,u.avatar,
     (SELECT MAX(e.id) FROM entries e WHERE (e.uid=u.id AND e.peer=@me) OR (e.peer=u.id AND e.uid=@me)) AS latest,
     (SELECT count(*) FROM entries e WHERE e.peer=@me AND e.uid=u.id AND e.id>coalesce(s.last,0)) AS unread
     FROM users u LEFT JOIN seen s ON s.uid=@me AND s.peer=u.id WHERE u.id!=@me ORDER BY latest DESC,u.name`,
        )
        .all({ me: req.user.id })
        .map((item) => withAvatar(req, item)),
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
          "SELECT * FROM files WHERE id=? AND uid=? AND ready=1 AND NOT EXISTS(SELECT 1 FROM entries WHERE file=files.id) AND NOT EXISTS(SELECT 1 FROM users WHERE avatar=files.id)",
        )
        .get(file, req.user.id);
    if (
      !f ||
      !["emoji", "gif"].includes(style) ||
      !f.mime.startsWith("image/") ||
      (style === "gif" && f.mime !== "image/gif")
    )
      return bad(res, "فایل مناسب را انتخاب کن.");
    if (!isValidImageFile(file, f.mime))
      return bad(res, "فایل مناسب را انتخاب کن.");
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
    const rawQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (rawQuery.length > 100) return bad(res, "درخواست نامعتبر است.");
    const searchSql = rawQuery
      ? " AND (e.body LIKE @q ESCAPE '\\' OR f.filename LIKE @q ESCAPE '\\')"
      : "";
    const args = {
      uid: req.user.id,
      before: Number(req.query.before) || Number.MAX_SAFE_INTEGER,
    };
    if (gid !== null) args.gid = gid;
    if (peer !== null) args.peer = peer;
    if (filter === "e.kind=@kind") args.kind = kind;
    if (rawQuery)
      args.q = "%" + rawQuery.replace(/[\\%_]/g, "\\$&") + "%";
    res.json(
      db
        .prepare(
          `SELECT e.*,a.style,u.name,u.display_name AS displayName,u.avatar,f.filename,f.size,f.mime,
        parent.name AS replyName,parent.display_name AS replyDisplayName,substr(original.body,1,160) AS replyText,
        (SELECT count(*) FROM likes WHERE entry=e.id) AS likes,
        EXISTS(SELECT 1 FROM likes WHERE entry=e.id AND uid=@uid) AS liked,
        (SELECT count(*) FROM comments WHERE entry=e.id) AS comments
        FROM entries e JOIN users u ON u.id=e.uid LEFT JOIN files f ON f.id=e.file
        LEFT JOIN entries original ON original.id=e.reply
        LEFT JOIN users parent ON parent.id=original.uid
        LEFT JOIN art a ON a.file=e.art WHERE ${scope} AND ${filter}${searchSql} AND e.id<@before ORDER BY e.id DESC LIMIT 50`,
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
          "SELECT * FROM files WHERE id=? AND uid=? AND ready=1 AND NOT EXISTS(SELECT 1 FROM art WHERE file=files.id) AND NOT EXISTS(SELECT 1 FROM users WHERE avatar=files.id)",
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
  app.post("/api/items/:id/edit", (req, res) => {
    const id = Number(req.params.id);
    const { body } = req.body || {};
    if (!Number.isSafeInteger(id) || typeof body !== "string" || body.length > 4000)
      return bad(res, "درخواست نامعتبر است.");
    const entry = db
      .prepare("SELECT id,uid,peer,gid,file,art FROM entries WHERE id=?")
      .get(id);
    if (!entry || entry.uid !== req.user.id) return bad(res, "مطلب پیدا نشد.", 404);
    const text = body.trim();
    if (!text && !entry.file && !entry.art)
      return bad(res, "متن یا فایل لازم است.");
    const edited = Date.now();
    db.prepare("UPDATE entries SET body=?,edited=? WHERE id=?").run(
      text,
      edited,
      id,
    );
    notify(entry.uid, entry.peer, entry.gid);
    res.json({ id, body: text, edited });
  });
  app.post("/api/items/:id/delete", (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id)) return bad(res, "درخواست نامعتبر است.");
    const entry = db
      .prepare("SELECT id,uid,peer,gid,file FROM entries WHERE id=?")
      .get(id);
    if (!entry || entry.uid !== req.user.id) return bad(res, "مطلب پیدا نشد.", 404);
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE entries SET reply=NULL WHERE reply=?").run(id);
      db.prepare("DELETE FROM likes WHERE entry=?").run(id);
      db.prepare("DELETE FROM comments WHERE entry=?").run(id);
      db.prepare("DELETE FROM entries WHERE id=?").run(id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    if (entry.file) cleanupUnusedFile(entry.file);
    notify(entry.uid, entry.peer, entry.gid);
    res.json({});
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
    let liked = 0;
    if (
      !db
        .prepare("DELETE FROM likes WHERE entry=? AND uid=?")
        .run(id, req.user.id).changes
    ) {
      db.prepare("INSERT INTO likes VALUES(?,?)").run(id, req.user.id);
      liked = 1;
    }
    const likes = db
      .prepare("SELECT count(*) AS total FROM likes WHERE entry=?")
      .get(id).total;
    notify(entry.uid, entry.peer, entry.gid);
    res.json({ likes, liked });
  });
  function accessibleEntry(id, uid) {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    const entry = db
      .prepare(
        "SELECT id,uid,peer,gid,kind FROM entries WHERE id=? AND (peer IS NULL OR uid=? OR peer=?)",
      )
      .get(id, uid, uid);
    if (!entry || (entry.gid && !member(entry.gid, uid))) return null;
    return entry;
  }
  app.get("/api/items/:id/comments", (req, res) => {
    const id = Number(req.params.id);
    const entry = accessibleEntry(id, req.user.id);
    if (!entry) return bad(res, "مطلب پیدا نشد.", 404);
    const rows = db
      .prepare(
        `SELECT c.id,c.entry,c.uid,c.body,c.created,c.edited,u.name,u.display_name AS displayName,u.avatar
         FROM comments c JOIN users u ON u.id=c.uid
         WHERE c.entry=? ORDER BY c.id ASC LIMIT 200`,
      )
      .all(id)
      .map((row) =>
        withAvatar(req, {
          ...row,
          canDelete: Boolean(
            req.user.isAdmin ||
              row.uid === req.user.id ||
              entry.uid === req.user.id,
          ),
        }),
      );
    res.json(rows);
  });
  app.post("/api/items/:id/comments", (req, res) => {
    const id = Number(req.params.id);
    const entry = accessibleEntry(id, req.user.id);
    if (!entry) return bad(res, "مطلب پیدا نشد.", 404);
    const raw = req.body?.body;
    if (typeof raw !== "string") return bad(res, "درخواست نامعتبر است.");
    const body = raw.trim();
    if (!body || body.length > 1000)
      return bad(res, "دیدگاه باید بین ۱ تا ۱۰۰۰ نویسه باشد.");
    const created = Date.now();
    const r = db
      .prepare("INSERT INTO comments(entry,uid,body,created) VALUES(?,?,?,?)")
      .run(id, req.user.id, body, created);
    const total = db
      .prepare("SELECT count(*) AS total FROM comments WHERE entry=?")
      .get(id).total;
    notify(entry.uid, entry.peer, entry.gid);
    res.json({
      comment: withAvatar(req, {
        id: r.lastInsertRowid,
        entry: id,
        uid: req.user.id,
        body,
        created,
        edited: null,
        name: req.user.name,
        displayName: req.user.displayName ?? null,
        avatar: req.user.avatar ?? null,
        canDelete: true,
      }),
      comments: total,
    });
  });
  app.post("/api/comments/:id/delete", (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0)
      return bad(res, "درخواست نامعتبر است.");
    const comment = db
      .prepare("SELECT id,entry,uid FROM comments WHERE id=?")
      .get(id);
    if (!comment) return bad(res, "پیدا نشد.", 404);
    const entry = accessibleEntry(comment.entry, req.user.id);
    if (!entry) return bad(res, "پیدا نشد.", 404);
    if (
      !req.user.isAdmin &&
      comment.uid !== req.user.id &&
      entry.uid !== req.user.id
    )
      return bad(res, "درخواست نامعتبر است.", 403);
    db.prepare("DELETE FROM comments WHERE id=?").run(id);
    const total = db
      .prepare("SELECT count(*) AS total FROM comments WHERE entry=?")
      .get(comment.entry).total;
    notify(entry.uid, entry.peer, entry.gid);
    res.json({ entry: comment.entry, comments: total });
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
    const safeName = path.basename(filename).replace(/[\x00-\x1f]/g, "");
    db.prepare(
      "INSERT INTO files(id,uid,filename,mime,size,created) VALUES(?,?,?,?,?,?)",
    ).run(
      id,
      req.user.id,
      safeName,
      resolveMime(safeName, mime),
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
      try {
        const { bavail, bsize } = statfsSync(storage);
        if (bavail * bsize < req.body.length + 128 * 1024 * 1024)
          return bad(res, "فضای ذخیره‌سازی کافی نیست.", 507);
      } catch {}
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
        "SELECT id FROM files WHERE created<? AND NOT EXISTS(SELECT 1 FROM entries WHERE file=files.id) AND NOT EXISTS(SELECT 1 FROM art WHERE file=files.id) AND NOT EXISTS(SELECT 1 FROM users WHERE avatar=files.id)",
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
          EXISTS(SELECT 1 FROM users WHERE avatar=f.id)
          OR ((f.uid=@me OR @shared=1) AND EXISTS(SELECT 1 FROM art WHERE file=f.id))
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
  let cachedClient, cachedConfigKey;
  function getLiveKitConfig() {
    const {
      LIVEKIT_URL: url,
      LIVEKIT_API_KEY: key,
      LIVEKIT_API_SECRET: secret,
    } = process.env;
    if (!url || !key || !secret) return null;
    const internalUrl = process.env.LIVEKIT_INTERNAL_URL || url.replace(/^ws/, "http");
    return { url, internalUrl, key, secret };
  }
  function getRoomClient() {
    const cfg = getLiveKitConfig();
    if (!cfg) return null;
    const key = cfg.internalUrl + "|" + cfg.key + "|" + cfg.secret;
    if (cachedClient && cachedConfigKey === key) return cachedClient;
    cachedClient = new RoomServiceClient(cfg.internalUrl, cfg.key, cfg.secret);
    cachedConfigKey = key;
    return cachedClient;
  }
  app.get("/api/rtc/status", (req, res) => {
    res.json({ configured: Boolean(getLiveKitConfig()) });
  });
  let voiceOccupancy,
    voiceValidUntil = 0;
  async function discoverVoice() {
    const client = getRoomClient();
    if (!client) return new Map();
    const rooms = (await client.listRooms()).filter((r) =>
      /^mamadtube-voice-[0-9]+$/.test(r.name),
    );
    const map = new Map();
    await Promise.all(
      rooms.map(async (r) => {
        const roomId = Number(r.name.split("-").at(-1));
        const participants = await client
          .listParticipants(r.name)
          .catch(() => []);
        const ids = [
          ...new Set(
            participants
              .map((p) => Number(/^u([0-9]+)(?:-|$)/.exec(p.identity)?.[1]))
              .filter((n) => Number.isSafeInteger(n) && n > 0),
          ),
        ];
        if (!ids.length) return;
        const users = ids
          .map((uid) =>
            db
              .prepare(
                "SELECT id,name,display_name AS displayName,avatar FROM users WHERE id=?",
              )
              .get(uid),
          )
          .filter(Boolean);
        map.set(roomId, users);
      }),
    );
    return map;
  }
  app.get("/api/voice-rooms", async (req, res) => {
    const rows = db.prepare("SELECT * FROM voiceRooms ORDER BY id").all();
    let occupancy = new Map();
    if (getLiveKitConfig()) {
      try {
        if (!voiceOccupancy || Date.now() > voiceValidUntil) {
          voiceValidUntil = Infinity;
          voiceOccupancy = discoverVoice()
            .catch(() => new Map())
            .finally(() => {
              voiceValidUntil = Date.now() + 2000;
            });
        }
        occupancy = await voiceOccupancy;
      } catch {
        occupancy = new Map();
      }
    }
    res.json(
      rows.map((room) => {
        const people = (occupancy.get(room.id) || []).map((u) =>
          withAvatar(req, { ...u }),
        );
        return {
          ...room,
          count: people.length,
          participants: people,
          canDelete: Boolean(
            room.id !== 1 && (req.user.isAdmin || room.owner === req.user.id),
          ),
        };
      }),
    );
  });
  app.post("/api/voice-rooms", (req, res) => {
    const name = req.body?.name;
    if (typeof name !== "string" || !name.trim() || name.length > 48)
      return bad(res, "درخواست نامعتبر است.");
    const result = db
      .prepare("INSERT OR IGNORE INTO voiceRooms(name,owner) VALUES(?,?)")
      .run(name.trim(), req.user.id);
    if (!result.changes) return bad(res, "این نام قبلاً انتخاب شده.");
    notify();
    res.json({
      id: result.lastInsertRowid,
      name: name.trim(),
      owner: req.user.id,
    });
  });
  app.post("/api/voice-rooms/:id/delete", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0)
      return bad(res, "درخواست نامعتبر است.");
    if (id === 1) return bad(res, "اتاق پیش‌فرض قابل حذف نیست.");
    const room = db.prepare("SELECT * FROM voiceRooms WHERE id=?").get(id);
    if (!room) return bad(res, "پیدا نشد.", 404);
    if (!req.user.isAdmin && room.owner !== req.user.id)
      return bad(res, "فقط سازنده یا مدیر می‌تواند این اتاق را حذف کند.", 403);
    const client = getRoomClient();
    if (client) {
      const active = await client
        .listParticipants("mamadtube-voice-" + id)
        .catch(() => []);
      if (active.length > 0)
        return bad(res, "اول همه از اتاق خارج شوند.", 409);
    }
    db.prepare("DELETE FROM voiceRooms WHERE id=?").run(id);
    voiceValidUntil = 0;
    notify();
    res.json({});
  });
  let liveRoomOccupancy,
    liveRoomValidUntil = 0;
  async function discoverLiveRooms() {
    const client = getRoomClient();
    if (!client) return new Map();
    const rooms = (await client.listRooms()).filter((r) =>
      /^mamadtube-channel-[0-9]+$/.test(r.name),
    );
    const map = new Map();
    await Promise.all(
      rooms.map(async (r) => {
        const roomId = Number(r.name.split("-").at(-1));
        const participants = await client
          .listParticipants(r.name)
          .catch(() => []);
        const broadcasterIds = new Set();
        const viewerIds = new Set();
        for (const p of participants) {
          const match = /^u([0-9]+)-(p|w)(?:-|$)/.exec(p.identity);
          if (!match) continue;
          const uid = Number(match[1]);
          if (match[2] === "p") broadcasterIds.add(uid);
          else viewerIds.add(uid);
        }
        const broadcasters = [...broadcasterIds]
          .map((uid) =>
            db
              .prepare(
                "SELECT id,name,display_name AS displayName,avatar FROM users WHERE id=?",
              )
              .get(uid),
          )
          .filter(Boolean);
        map.set(roomId, {
          broadcasters,
          viewers: viewerIds.size,
          count: broadcasters.length + viewerIds.size,
        });
      }),
    );
    return map;
  }
  app.get("/api/live-rooms", async (req, res) => {
    const rows = db.prepare("SELECT * FROM liveRooms ORDER BY id").all();
    let occupancy = new Map();
    if (getLiveKitConfig()) {
      try {
        if (!liveRoomOccupancy || Date.now() > liveRoomValidUntil) {
          liveRoomValidUntil = Infinity;
          liveRoomOccupancy = discoverLiveRooms()
            .catch(() => new Map())
            .finally(() => {
              liveRoomValidUntil = Date.now() + 2000;
            });
        }
        occupancy = await liveRoomOccupancy;
      } catch {
        occupancy = new Map();
      }
    }
    res.json(
      rows.map((room) => {
        const info = occupancy.get(room.id);
        const broadcasters = (info?.broadcasters || []).map((u) =>
          withAvatar(req, { ...u }),
        );
        return {
          ...room,
          broadcasters,
          viewers: info?.viewers || 0,
          count: info?.count || 0,
          canDelete: Boolean(
            room.id !== 1 && (req.user.isAdmin || room.owner === req.user.id),
          ),
        };
      }),
    );
  });
  app.post("/api/live-rooms", (req, res) => {
    const name = req.body?.name;
    if (typeof name !== "string" || !name.trim() || name.length > 48)
      return bad(res, "درخواست نامعتبر است.");
    const result = db
      .prepare("INSERT OR IGNORE INTO liveRooms(name,owner) VALUES(?,?)")
      .run(name.trim(), req.user.id);
    if (!result.changes) return bad(res, "این نام قبلاً انتخاب شده.");
    notify();
    res.json({
      id: result.lastInsertRowid,
      name: name.trim(),
      owner: req.user.id,
    });
  });
  app.post("/api/live-rooms/:id/delete", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0)
      return bad(res, "درخواست نامعتبر است.");
    if (id === 1) return bad(res, "کانال پیش‌فرض قابل حذف نیست.");
    const room = db.prepare("SELECT * FROM liveRooms WHERE id=?").get(id);
    if (!room) return bad(res, "پیدا نشد.", 404);
    if (!req.user.isAdmin && room.owner !== req.user.id)
      return bad(res, "فقط سازنده یا مدیر می‌تواند این کانال را حذف کند.", 403);
    const client = getRoomClient();
    if (client) {
      const active = await client
        .listParticipants("mamadtube-channel-" + id)
        .catch(() => []);
      if (active.length > 0)
        return bad(res, "اول همه از کانال خارج شوند.", 409);
    }
    db.prepare("DELETE FROM liveRooms WHERE id=?").run(id);
    liveRoomValidUntil = 0;
    notify();
    res.json({});
  });
  // All open lobbies poll the same SFU. Share discovery, never media or grants.
  let discovery,
    validUntil = 0;
  async function discover() {
    const client = getRoomClient();
    if (!client) return [];
    const rooms = (await client.listRooms()).filter((r) =>
      /^mamadtube-live-[0-9]+$/.test(r.name),
    );
    const hosts = await Promise.all(
      rooms.map(async (r) => {
        const id = Number(r.name.split("-").at(-1));
        const participants = await client
          .listParticipants(r.name)
          .catch(() => []);
        const hostIdentity = "u" + id;
        if (!participants.some((p) => p.identity === hostIdentity)) return null;
        const user = db
          .prepare(
            "SELECT id,name,display_name AS displayName,avatar FROM users WHERE id=?",
          )
          .get(id);
        if (!user) return null;
        const viewers = new Set(
          participants
            .filter((p) => p.identity !== hostIdentity)
            .map((p) => p.identity.split("-")[0]),
        );
        return { ...user, viewerCount: viewers.size };
      }),
    );
    return hosts.filter(Boolean);
  }
  app.get("/api/streams", async (req, res) => {
    if (!getLiveKitConfig()) return res.json([]);
    try {
      if (!discovery || Date.now() > validUntil) {
        validUntil = Infinity;
        discovery = discover().finally(() => {
          validUntil = Date.now() + 1000;
        });
      }
      const list = await discovery;
      res.json(list.map((host) => withAvatar(req, { ...host })));
    } catch (e) {
      validUntil = 0;
      discovery = null;
      console.error("LiveKit discovery:", e.message);
      bad(res, "اتصال به سرور LiveKit برقرار نشد.", 503);
    }
  });
  app.post("/api/rtc", (req, res, next) => {
    const cfg = getLiveKitConfig();
    if (!cfg)
      return bad(
        res,
        "سرور صدای زنده و استریم هنوز به این نسخه وصل نشده.",
        503,
      );
    const { mode } = req.body || {};
    if (!["voice", "watch", "broadcast"].includes(mode))
      return bad(res, "نوع اتصال معتبر نیست.");
    const isLiveChannel =
      mode !== "voice" && req.body?.channel !== undefined && req.body?.channel !== null;
    let roomId;
    let table;
    let room;
    let identity;
    if (mode === "voice") {
      roomId = req.body?.channel ?? 1;
      table = "voiceRooms";
      room = "mamadtube-voice-" + roomId;
      identity = "u" + req.user.id;
    } else if (isLiveChannel) {
      roomId = req.body.channel;
      table = "liveRooms";
      room = "mamadtube-channel-" + roomId;
      identity =
        mode === "broadcast"
          ? "u" + req.user.id + "-p"
          : "u" + req.user.id + "-w-" + randomBytes(4).toString("hex");
    } else {
      roomId = mode === "broadcast" ? req.user.id : req.body?.host;
      table = "users";
      room = "mamadtube-live-" + roomId;
      identity =
        mode === "watch"
          ? "u" + req.user.id + "-w-" + randomBytes(4).toString("hex")
          : "u" + req.user.id;
    }
    if (
      !Number.isSafeInteger(roomId) ||
      roomId <= 0 ||
      !db.prepare("SELECT 1 FROM " + table + " WHERE id=?").get(roomId) ||
      (!isLiveChannel && mode === "watch" && roomId === req.user.id)
    )
      return bad(res, "درخواست نامعتبر است.");
    const access = new AccessToken(cfg.key, cfg.secret, {
      identity,
      name: req.user.displayName || req.user.name,
      ttl: "10m",
    });
    access.addGrant({
      room,
      roomJoin: true,
      canPublish: mode !== "watch",
      canSubscribe: true,
      canPublishData: mode !== "voice",
      ...(mode === "voice"
        ? { canPublishSources: [TrackSource.MICROPHONE] }
        : mode === "broadcast"
          ? {
              canPublishSources: [
                TrackSource.MICROPHONE,
                TrackSource.CAMERA,
                TrackSource.SCREEN_SHARE,
                TrackSource.SCREEN_SHARE_AUDIO,
              ],
            }
          : {}),
    });
    access
      .toJwt()
      .then((jwt) => res.json({ url: cfg.url, jwt, room, mode }))
      .catch(next);
  });
  return { memberJoined: () => notify() };
}
