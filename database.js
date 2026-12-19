import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import path from "node:path";

export const storage = path.resolve(process.env.HALL_DATA || "storage");
mkdirSync(storage, { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(path.join(storage, "hall.db"));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, salt TEXT, hash BLOB);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, uid INTEGER REFERENCES users(id), expires INTEGER);
  CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, uid INTEGER REFERENCES users(id), filename TEXT, mime TEXT, size INTEGER, ready INTEGER DEFAULT 0, created INTEGER);
  CREATE TABLE IF NOT EXISTS entries (id INTEGER PRIMARY KEY, kind TEXT, uid INTEGER REFERENCES users(id), body TEXT, file TEXT UNIQUE REFERENCES files(id), created INTEGER);
  CREATE TABLE IF NOT EXISTS likes (entry INTEGER REFERENCES entries(id) ON DELETE CASCADE, uid INTEGER REFERENCES users(id), PRIMARY KEY(entry,uid));
`);
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
export const token = () => randomBytes(32).toString("hex");
// NULL expiry means reusable. Keep the original hashed one-time codes on upgrade.
db.exec("BEGIN IMMEDIATE");
try {
  const old = db
    .prepare("PRAGMA table_info(invites)")
    .all()
    .some((c) => c.name === "expires" && c.notnull);
  if (old) db.exec("ALTER TABLE invites RENAME TO old_invites");
  db.exec(`CREATE TABLE IF NOT EXISTS invites (
   code TEXT PRIMARY KEY, expires INTEGER, owner INTEGER REFERENCES users(id),
   reference TEXT UNIQUE, hint TEXT, created INTEGER,
   CHECK(expires IS NOT NULL OR (owner IS NOT NULL AND reference IS NOT NULL))
 )`);
  if (old)
    db.exec(
      "INSERT INTO invites(code,expires) SELECT code,expires FROM old_invites; DROP TABLE old_invites",
    );
  db.exec("COMMIT");
} catch (e) {
  db.exec("ROLLBACK");
  throw e;
}
export function invite(owner = null, custom = "") {
  const key = custom || randomBytes(12).toString("base64url");
  const now = Date.now();
  const result = db
    .prepare(
      `INSERT INTO invites(code,expires,owner,reference,hint,created)
 VALUES(?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING`,
    )
    .run(
      digest(key),
      owner ? null : now + 86400000,
      owner,
      owner ? token() : null,
      owner ? Array.from(key).slice(-2).join("") : null,
      now,
    );
  return result.changes ? key : null;
}

// Preserve existing entries as group content when upgrading an installation.
db.exec(`
 CREATE TABLE IF NOT EXISTS art(file TEXT PRIMARY KEY REFERENCES files(id),style TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS seen(uid INTEGER REFERENCES users(id),peer INTEGER REFERENCES users(id),last INTEGER,PRIMARY KEY(uid,peer));
`);
const fields = db.prepare("PRAGMA table_info(entries)").all();
if (!fields.some((f) => f.name === "peer"))
  db.exec("ALTER TABLE entries ADD COLUMN peer INTEGER REFERENCES users(id)");
if (!fields.some((f) => f.name === "reply"))
  db.exec(
    "ALTER TABLE entries ADD COLUMN reply INTEGER REFERENCES entries(id)",
  );
if (!fields.some((f) => f.name === "art"))
  db.exec("ALTER TABLE entries ADD COLUMN art TEXT REFERENCES art(file)");
db.exec(`
 CREATE INDEX IF NOT EXISTS inbox ON entries(peer,uid,id);
 CREATE INDEX IF NOT EXISTS shared_art ON entries(art);
`);
db.exec(`
CREATE TABLE IF NOT EXISTS circles(id INTEGER PRIMARY KEY,name TEXT NOT NULL,owner INTEGER REFERENCES users(id));
CREATE TABLE IF NOT EXISTS members(gid INTEGER REFERENCES circles(id),uid INTEGER REFERENCES users(id),PRIMARY KEY(gid,uid));
CREATE TABLE IF NOT EXISTS voiceRooms(id INTEGER PRIMARY KEY,name TEXT UNIQUE NOT NULL);
INSERT OR IGNORE INTO voiceRooms(id,name) VALUES(1,'Lobby');
CREATE TABLE IF NOT EXISTS liveRooms(id INTEGER PRIMARY KEY,name TEXT UNIQUE NOT NULL);
INSERT OR IGNORE INTO liveRooms(id,name) VALUES(1,'Main');
`);
const voiceFields = db.prepare("PRAGMA table_info(voiceRooms)").all();
if (!voiceFields.some((f) => f.name === "owner"))
  db.exec("ALTER TABLE voiceRooms ADD COLUMN owner INTEGER REFERENCES users(id)");
const liveFields = db.prepare("PRAGMA table_info(liveRooms)").all();
if (!liveFields.some((f) => f.name === "owner"))
  db.exec("ALTER TABLE liveRooms ADD COLUMN owner INTEGER REFERENCES users(id)");
db.exec(`
  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY,
    entry INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    uid INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    created INTEGER NOT NULL,
    edited INTEGER
  );
  CREATE INDEX IF NOT EXISTS entry_comments ON comments(entry, id);
`);
const userFields = db.prepare("PRAGMA table_info(users)").all();
if (!userFields.some((f) => f.name === "display_name"))
  db.exec("ALTER TABLE users ADD COLUMN display_name TEXT");
if (!userFields.some((f) => f.name === "bio"))
  db.exec("ALTER TABLE users ADD COLUMN bio TEXT");
if (!userFields.some((f) => f.name === "avatar"))
  db.exec("ALTER TABLE users ADD COLUMN avatar TEXT REFERENCES files(id)");
if (!fields.some((f) => f.name === "gid"))
  db.exec("ALTER TABLE entries ADD COLUMN gid INTEGER REFERENCES circles(id)");
if (!fields.some((f) => f.name === "edited"))
  db.exec("ALTER TABLE entries ADD COLUMN edited INTEGER");
db.exec("CREATE INDEX IF NOT EXISTS circle_messages ON entries(gid,id)");
