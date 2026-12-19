import { createHmac, timingSafeEqual } from "node:crypto";
import { db, token, digest } from "./database.js";

// A one-use handshake keeps the session HttpOnly whenever cookies work.
const pending = new Map();
export function requestConfirmation(req, session) {
  if (req.get("X-Hall-Confirm") !== "1") return;
  const ticket = token();
  pending.set(ticket, session);
  setTimeout(() => pending.delete(ticket), 60000).unref();
  return ticket;
}
export function confirm(req, res) {
  const ticket = req.body?.ticket;
  const value = pending.get(ticket);
  pending.delete(ticket);
  if (
    !value ||
    !db
      .prepare("SELECT 1 FROM sessions WHERE token=? AND expires>?")
      .get(digest(value), Date.now())
  )
    return res.status(401).json({ error: "دوباره وارد شو." });
  res.json({ tab: req.session === digest(value) ? null : value });
}

// Media elements cannot send a custom header. Scope each ticket to one
// file, its current session and a limited time. Still check entry access.
function signature(key, file, until) {
  return createHmac("sha256", key)
    .update("file/" + file + "/" + until)
    .digest("hex");
}
export function signFileTicket(session, sessionRow, file) {
  const until = (Math.floor(Date.now() / 3600000) + 6) * 3600000;
  return sessionRow + "." + until + "." + signature(session, file, until);
}
export function withMedia(req, item) {
  const file = item.file || item.art;
  if (file && req.tab)
    item.media = signFileTicket(req.session, req.sessionRow, file);
  return withAvatar(req, item);
}
export function withAvatar(req, item) {
  if (item?.avatar && req.tab)
    item.avatarMedia = signFileTicket(req.session, req.sessionRow, item.avatar);
  return item;
}
function mediaSession(req) {
  if (req.method !== "GET" && req.method !== "HEAD") return;
  const file = req.path.match(/^\/file\/([a-f0-9]{64})$/)?.[1];
  const match =
    typeof req.query.media === "string" &&
    req.query.media.match(/^(\d{1,16})\.(\d{13})\.([a-f0-9]{64})$/);
  if (!file || !match || Number(match[2]) <= Date.now()) return;
  const session = db
    .prepare("SELECT token FROM sessions WHERE rowid=? AND expires>?")
    .get(match[1], Date.now())?.token;
  if (
    session &&
    timingSafeEqual(
      Buffer.from(match[3]),
      Buffer.from(signature(session, file, match[2])),
    )
  )
    return session;
}
export function authenticate(req) {
  const tab = req.get("X-Hall-Session");
  const value =
    tab ??
    req.headers.cookie?.match(/(?:^|; *)hall=([a-f0-9]{64})(?:;|$)/)?.[1];
  req.tab = !!tab;
  req.session =
    req.query.media !== undefined
      ? mediaSession(req)
      : /^[a-f0-9]{64}$/.test(value)
        ? digest(value)
        : null;
  if (!req.session) return;
  const row = db
    .prepare(
      "SELECT sessions.rowid AS sid,users.id,name,display_name AS displayName,bio,avatar,users.id=1 AS isAdmin FROM sessions JOIN users ON uid=users.id WHERE token=? AND expires>?",
    )
    .get(req.session, Date.now());
  if (row) {
    const { sid, ...user } = row;
    req.user = user;
    req.sessionRow = sid;
    withAvatar(req, req.user);
  }
}
