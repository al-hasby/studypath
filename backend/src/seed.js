import { openDatabase } from "./db.js";
import { seedCurriculum } from "./curriculum.js";
const db = openDatabase();
try {
  const users = db.prepare("SELECT id FROM users").all();
  for (const user of users) seedCurriculum(db, user.id);
  console.log(
    users.length
      ? "Curriculum plans seeded; existing plans preserved."
      : "Create the initial account with pnpm setup first.",
  );
} finally {
  db.close();
}
