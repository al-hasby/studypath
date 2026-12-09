export function migrateLearning(db) {
  if (db.prepare("SELECT 1 FROM schema_migrations WHERE version=2").get()) {
    migratePlanningBasis(db);
    return;
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`
      CREATE TABLE curriculum_weeks(id TEXT PRIMARY KEY, ends_on TEXT NOT NULL, theme TEXT NOT NULL);
      CREATE TABLE learning_tasks(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL, subject_id TEXT REFERENCES subjects(id), title TEXT NOT NULL, minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 1440), completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN(0,1)), week_id TEXT REFERENCES curriculum_weeks(id), seed_key TEXT, deleted INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, UNIQUE(user_id,seed_key));
      CREATE INDEX learning_tasks_date ON learning_tasks(user_id,date,deleted);
      ALTER TABLE study_sessions ADD COLUMN task_id INTEGER REFERENCES learning_tasks(id);
      ALTER TABLE study_sessions ADD COLUMN title TEXT NOT NULL DEFAULT '';
      ALTER TABLE study_sessions ADD COLUMN notes TEXT NOT NULL DEFAULT '';
      ALTER TABLE study_sessions ADD COLUMN status TEXT NOT NULL DEFAULT 'finished' CHECK(status IN('running','paused','finished','discarded'));
      ALTER TABLE study_sessions ADD COLUMN elapsed_ms INTEGER NOT NULL DEFAULT 0 CHECK(elapsed_ms>=0);
      ALTER TABLE study_sessions ADD COLUMN running_since TEXT;
      ALTER TABLE study_sessions ADD COLUMN classification TEXT NOT NULL DEFAULT 'evening';
      ALTER TABLE study_sessions ADD COLUMN request_key TEXT;
      CREATE UNIQUE INDEX study_sessions_active ON study_sessions(user_id) WHERE status IN('running','paused');
      CREATE UNIQUE INDEX study_sessions_request ON study_sessions(user_id,request_key) WHERE request_key IS NOT NULL;
      CREATE INDEX study_sessions_history ON study_sessions(user_id,status,started_at);
      CREATE TABLE study_segments(id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL REFERENCES study_sessions(id), started_at TEXT NOT NULL, ended_at TEXT NOT NULL);
      CREATE INDEX study_segments_session ON study_segments(session_id);
    `);
    db.prepare("INSERT INTO schema_migrations VALUES(2,?)").run(
      new Date().toISOString(),
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  migratePlanningBasis(db);
}

function migratePlanningBasis(db) {
  if (db.prepare("SELECT 1 FROM schema_migrations WHERE version=3").get())
    return;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(
      "ALTER TABLE learning_tasks ADD COLUMN planning_basis TEXT NOT NULL DEFAULT 'manual'",
    );
    db.prepare("INSERT INTO schema_migrations VALUES(3,?)").run(
      new Date().toISOString(),
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
