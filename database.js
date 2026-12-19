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
  CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, salt TEXT, hash BLOB);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, uid INTEGER REFERENCES users(id), expires INTEGER);
  CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, uid INTEGER REFERENCES users(id), filename TEXT, mime TEXT, size INTEGER, ready INTEGER DEFAULT 0, created INTEGER);
  CREATE TABLE IF NOT EXISTS entries (id INTEGER PRIMARY KEY, kind TEXT, uid INTEGER REFERENCES users(id), body TEXT, file TEXT UNIQUE REFERENCES files(id), created INTEGER);
  CREATE TABLE IF NOT EXISTS likes (entry INTEGER REFERENCES entries(id) ON DELETE CASCADE, uid INTEGER REFERENCES users(id), PRIMARY KEY(entry,uid));
`);
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
export const token = () => randomBytes(32).toString("hex");
export function invite() {
  const key = randomBytes(12).toString("base64url");
  db.prepare("INSERT INTO invites VALUES (?,?)").run(
    digest(key),
    Date.now() + 86400000,
  );
  return key;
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
INSERT OR IGNORE INTO voiceRooms VALUES(1,'Lobby');
`);
if (!fields.some((f) => f.name === "gid"))
  db.exec("ALTER TABLE entries ADD COLUMN gid INTEGER REFERENCES circles(id)");
db.exec("CREATE INDEX IF NOT EXISTS circle_messages ON entries(gid,id)");
