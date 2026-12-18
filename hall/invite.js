import { db, invite } from "./database.js";
if (!db.prepare("SELECT id FROM users WHERE id=1").get()) {
  // A fresh installation has only one valid setup code at a time.
  db.exec("BEGIN IMMEDIATE");
  db.prepare(
    "DELETE FROM invites WHERE NOT EXISTS (SELECT id FROM users WHERE id=1)",
  ).run();
  const code = invite();
  db.exec("COMMIT");
  console.error(
    "First setup: choose Sign up, use the username admin and choose your own password.",
  );
  console.log(code);
} else console.log(invite());
