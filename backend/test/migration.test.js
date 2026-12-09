import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../src/db.js";
import { durationByDate } from "../src/learning.js";

test("upgrading a Phase 01 database preserves existing values and session duration", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
   PRAGMA foreign_keys=ON;
   CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,applied_at TEXT NOT NULL);
   INSERT INTO schema_migrations VALUES(1,'2026-12-01T00:00:00Z');
   CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,password_hash TEXT);
   INSERT INTO users VALUES(1,'existing-account','original-hash');
   CREATE TABLE user_settings(user_id INTEGER PRIMARY KEY,daily_minutes INTEGER);
   INSERT INTO user_settings VALUES(1,115);
   CREATE TABLE subjects(id TEXT PRIMARY KEY);
   INSERT INTO subjects VALUES('PK');
   CREATE TABLE study_sessions(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),subject_id TEXT NOT NULL REFERENCES subjects(id),topic_id INTEGER,started_at TEXT NOT NULL,ended_at TEXT,duration_minutes INTEGER);
   INSERT INTO study_sessions VALUES(7,1,'PK',NULL,'2026-12-09T12:00:00.000Z','2026-12-09T12:30:00.000Z',30);
  `);
    const account = db.prepare("SELECT * FROM users").get();
    const legacy = db.prepare("SELECT * FROM study_sessions").get();
    migrate(db);
    migrate(db);
    assert.deepEqual(db.prepare("SELECT * FROM users").get(), account);
    assert.equal(
      db.prepare("SELECT daily_minutes FROM user_settings").get().daily_minutes,
      115,
    );
    for (const [key, value] of Object.entries(legacy))
      assert.equal(
        db.prepare("SELECT * FROM study_sessions").get()[key],
        value,
      );
    assert.deepEqual(
      db
        .prepare("SELECT version FROM schema_migrations ORDER BY version")
        .all()
        .map((x) => x.version),
      [1, 2, 3, 4, 5],
    );
    assert.deepEqual(durationByDate(db, 1, "2026-12-09", "2026-12-09"), [
      { date: "2026-12-09", minutes: 30 },
    ]);
    assert.equal(
      db.prepare("SELECT count(*) n FROM learning_tasks").get().n,
      0,
    );
  } finally {
    db.close();
  }
});
