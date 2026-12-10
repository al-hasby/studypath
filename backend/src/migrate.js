import { openDatabase } from "./db.js";
const db = openDatabase();
try {
  if (process.argv.includes("--checkpoint")) {
    const { busy, log, checkpointed } = db
      .prepare("PRAGMA wal_checkpoint(TRUNCATE)")
      .get();
    if (busy !== 0 || log !== 0 || checkpointed !== 0) {
      throw new Error("Migration WAL could not be fully checkpointed.");
    }
  }
} finally {
  db.close();
}
console.log("Database migrations complete.");
