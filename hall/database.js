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
