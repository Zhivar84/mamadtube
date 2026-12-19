import { db, token } from "./database.js";
import { scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";

const exists = () => db.prepare("SELECT 1 FROM users LIMIT 1").get();
if (process.argv.includes("--check")) process.exit(exists() ? 0 : 2);
if (exists()) throw new Error("Installation already has accounts");
const password = readFileSync(0, "utf8");
if (password.length < 8 || password.length > 128) process.exit(3);
const salt = token();
const hash = scryptSync(password, salt, 64, {
  N: 32768,
  maxmem: 64 * 1024 * 1024,
});
db.exec("BEGIN IMMEDIATE");
try {
  if (exists()) throw new Error("Installation already has accounts");
  db.prepare("INSERT INTO users(id,name,salt,hash) VALUES(1,'admin',?,?)").run(
    salt,
    hash,
  );
  db.exec("DELETE FROM invites; COMMIT");
} catch (e) {
  db.exec("ROLLBACK");
  throw e;
}
