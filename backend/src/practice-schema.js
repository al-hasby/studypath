export function migratePractice(db) {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!db.prepare("SELECT 1 FROM schema_migrations WHERE version=4").get()) {
      db.exec(`
        CREATE TABLE practice_packages(
          id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
          external_id TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'active' CHECK(state IN('active','archived','deleted')),
          UNIQUE(user_id,external_id)
        );
        CREATE TABLE practice_versions(
          set_id INTEGER PRIMARY KEY REFERENCES practice_sets(id),
          package_id INTEGER NOT NULL REFERENCES practice_packages(id),
          version INTEGER NOT NULL, hash TEXT NOT NULL, description TEXT NOT NULL,
          kind TEXT NOT NULL, date TEXT NOT NULL, minutes INTEGER NOT NULL, passages TEXT NOT NULL,
          UNIQUE(package_id,version), UNIQUE(package_id,hash)
        );
        CREATE TABLE practice_question_details(
          question_id INTEGER PRIMARY KEY REFERENCES questions(id),
          external_id TEXT NOT NULL, subject_id TEXT NOT NULL REFERENCES subjects(id),
          topic TEXT NOT NULL, difficulty TEXT NOT NULL, position INTEGER NOT NULL,
          kind TEXT NOT NULL, options TEXT NOT NULL, passage_id TEXT, estimated_seconds INTEGER
        );
        CREATE INDEX practice_question_filters ON practice_question_details(subject_id,difficulty,topic);
        CREATE TABLE practice_runs(
          attempt_id INTEGER PRIMARY KEY REFERENCES practice_attempts(id),
          user_id INTEGER NOT NULL REFERENCES users(id), package_id INTEGER NOT NULL REFERENCES practice_packages(id),
          request_key TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN('learning','exam')),
          status TEXT NOT NULL CHECK(status IN('running','paused','submitted','expired')),
          deadline_ms INTEGER, running_since_ms INTEGER, elapsed_ms INTEGER NOT NULL DEFAULT 0,
          correct INTEGER, incorrect INTEGER, unanswered INTEGER, accuracy REAL,
          focus_question_id INTEGER REFERENCES questions(id), focus_ms INTEGER,
          UNIQUE(user_id,request_key)
        );
        CREATE UNIQUE INDEX practice_one_open ON practice_runs(user_id,package_id) WHERE status IN('running','paused');
        CREATE INDEX practice_history ON practice_runs(user_id,package_id,attempt_id DESC);
        CREATE TABLE practice_responses(
          attempt_id INTEGER NOT NULL REFERENCES practice_attempts(id),
          question_id INTEGER NOT NULL REFERENCES questions(id), position INTEGER NOT NULL,
          answer_json TEXT, flagged INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0,
          revision INTEGER NOT NULL DEFAULT 0, active_ms INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY(attempt_id,question_id), UNIQUE(attempt_id,position)
        );
        CREATE TABLE practice_intervals(
          attempt_id INTEGER NOT NULL REFERENCES practice_attempts(id), start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL,
          PRIMARY KEY(attempt_id,start_ms)
        );
        CREATE TABLE practice_task_links(
          package_id INTEGER NOT NULL REFERENCES practice_packages(id),
          task_id INTEGER NOT NULL REFERENCES learning_tasks(id), PRIMARY KEY(package_id,task_id)
        );
        CREATE TABLE practice_attempt_tasks(
          attempt_id INTEGER NOT NULL REFERENCES practice_attempts(id),
          task_id INTEGER NOT NULL REFERENCES learning_tasks(id), PRIMARY KEY(attempt_id,task_id)
        );
        CREATE TABLE practice_duration_records(
          attempt_id INTEGER PRIMARY KEY REFERENCES practice_attempts(id), session_id INTEGER NOT NULL UNIQUE REFERENCES study_sessions(id)
        );
      `);
      db.prepare("INSERT INTO schema_migrations VALUES(4,?)").run(
        new Date().toISOString(),
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
