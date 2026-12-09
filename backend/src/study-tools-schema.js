export function migrateStudyTools(db) {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!db.prepare("SELECT 1 FROM schema_migrations WHERE version=5").get()) {
      db.exec(`
        CREATE TABLE error_log_details(
          error_id INTEGER PRIMARY KEY REFERENCES error_logs(id) ON DELETE CASCADE,
          category TEXT NOT NULL CHECK(category IN ('E01','E02','E03','E04','E05','E06','E07')),
          attempt_id INTEGER REFERENCES practice_attempts(id),
          UNIQUE(attempt_id,error_id)
        );
        CREATE INDEX error_source_attempt ON error_log_details(attempt_id);
        CREATE TABLE review_schedule(
          review_id INTEGER PRIMARY KEY REFERENCES review_items(id) ON DELETE CASCADE,
          step INTEGER NOT NULL CHECK(step BETWEEN 0 AND 4)
        );
      `);
      db.prepare("INSERT INTO schema_migrations VALUES(5,?)").run(
        new Date().toISOString(),
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
