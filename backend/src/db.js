import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { migrateLearning } from "./learning-schema.js";
import { migratePractice } from "./practice-schema.js";
import { migrateStudyTools } from "./study-tools-schema.js";

export function openDatabase(
  path = process.env.DATABASE_PATH || "./data/studypath.sqlite",
) {
  if (path !== ":memory:")
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA cache_size=-4096;",
  );
  migrate(db);
  return db;
}

export function migrate(db) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  if (db.prepare("SELECT 1 FROM schema_migrations WHERE version=1").get()) {
    migrateLearning(db);
    migratePractice(db);
    migrateStudyTools(db);
    return;
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`
      CREATE TABLE users(id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL UNIQUE CHECK(length(username) BETWEEN 3 AND 64), password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE sessions(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, csrf_token TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE INDEX sessions_expiry ON sessions(expires_at);
      CREATE TABLE user_settings(user_id INTEGER PRIMARY KEY REFERENCES users(id), target_program TEXT NOT NULL, target_year INTEGER NOT NULL CHECK(target_year>=2027), target_score INTEGER NOT NULL CHECK(target_score BETWEEN 0 AND 1000), daily_minutes INTEGER NOT NULL CHECK(daily_minutes BETWEEN 1 AND 1440), main_time TEXT NOT NULL, package_time TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta', baseline_score INTEGER NOT NULL, baseline_date TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE subjects(id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, allocation INTEGER NOT NULL CHECK(allocation BETWEEN 0 AND 100));
      CREATE TABLE curriculum_topics(id INTEGER PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subjects(id), title TEXT NOT NULL CHECK(length(title)>0), parent_id INTEGER REFERENCES curriculum_topics(id), created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE study_plans(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6), subject_id TEXT REFERENCES subjects(id), title TEXT NOT NULL, minutes INTEGER CHECK(minutes>0), created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE study_sessions(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), subject_id TEXT NOT NULL REFERENCES subjects(id), topic_id INTEGER REFERENCES curriculum_topics(id), started_at TEXT NOT NULL, ended_at TEXT, duration_minutes INTEGER CHECK(duration_minutes>=0), CHECK(ended_at IS NULL OR ended_at>=started_at));
      CREATE TABLE practice_sets(id INTEGER PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subjects(id), title TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE questions(id INTEGER PRIMARY KEY, practice_set_id INTEGER NOT NULL REFERENCES practice_sets(id) ON DELETE CASCADE, topic_id INTEGER REFERENCES curriculum_topics(id), prompt TEXT NOT NULL, answer TEXT NOT NULL, explanation TEXT, created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE practice_attempts(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), practice_set_id INTEGER NOT NULL REFERENCES practice_sets(id), started_at TEXT NOT NULL, completed_at TEXT);
      CREATE TABLE practice_answers(id INTEGER PRIMARY KEY, attempt_id INTEGER NOT NULL REFERENCES practice_attempts(id) ON DELETE CASCADE, question_id INTEGER NOT NULL REFERENCES questions(id), answer TEXT NOT NULL, is_correct INTEGER NOT NULL CHECK(is_correct IN(0,1)), created_at TEXT NOT NULL, UNIQUE(attempt_id,question_id));
      CREATE TABLE tryouts(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, taken_on TEXT NOT NULL, overall_score REAL CHECK(overall_score BETWEEN 0 AND 1000), created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE tryout_scores(id INTEGER PRIMARY KEY, tryout_id INTEGER NOT NULL REFERENCES tryouts(id) ON DELETE CASCADE, subject_id TEXT NOT NULL REFERENCES subjects(id), score REAL NOT NULL CHECK(score BETWEEN 0 AND 1000), UNIQUE(tryout_id,subject_id));
      CREATE TABLE error_logs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), question_id INTEGER REFERENCES questions(id), subject_id TEXT NOT NULL REFERENCES subjects(id), description TEXT NOT NULL, resolved_at TEXT, created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE review_items(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), topic_id INTEGER REFERENCES curriculum_topics(id), error_log_id INTEGER REFERENCES error_logs(id), due_on TEXT NOT NULL, completed_at TEXT, created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE INDEX review_due ON review_items(user_id,due_on);
      CREATE TABLE notes(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), subject_id TEXT REFERENCES subjects(id), title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    `);
    for (const [table, column] of [
      ["curriculum_topics", "subject_id"],
      ["study_plans", "user_id"],
      ["study_sessions", "user_id"],
      ["questions", "practice_set_id"],
      ["practice_attempts", "user_id"],
      ["error_logs", "user_id"],
      ["notes", "user_id"],
    ])
      db.exec(`CREATE INDEX idx_${table}_${column} ON ${table}(${column})`);
    const subjects = [
      ["PK", "Pengetahuan Kuantitatif", 25],
      ["PM", "Penalaran Matematika", 25],
      ["LBI", "Literasi Bahasa Indonesia", 15],
      ["PBM", "Pemahaman Bacaan dan Menulis", 15],
      ["PU", "Penalaran Umum", 10],
      ["LBE", "Literasi Bahasa Inggris", 5],
      ["PPU", "Pengetahuan dan Pemahaman Umum", 5],
    ];
    const insert = db.prepare("INSERT INTO subjects VALUES(?,?,?)");
    subjects.forEach((row) => insert.run(...row));
    db.prepare("INSERT INTO schema_migrations VALUES(1,?)").run(
      new Date().toISOString(),
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  migrateLearning(db);
  migratePractice(db);
  migrateStudyTools(db);
}

export const jakartaDate = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
