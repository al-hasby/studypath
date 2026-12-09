import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/db.js";
import { createAccount } from "../src/auth.js";
import { createApp } from "../src/app.js";
import { migratePractice } from "../src/practice-schema.js";
import { grade, validateImport } from "../src/practice-import.js";
import { example } from "../src/practice-example.js";

const invalid = (examples) => {
  const sample = structuredClone(example);
  examples(sample);
  return validateImport(sample).issues;
};
test("import format checks version, bounds, shared passages and unambiguous keys", () => {
  assert.deepEqual(
    JSON.parse(
      readFileSync(
        new URL(
          "../../docs/examples/practice-package.example.json",
          import.meta.url,
        ),
      ),
    ),
    example,
  );
  assert.equal(validateImport(example).data.questions.length, 4);
  assert.equal(
    validateImport(example).hash,
    validateImport(JSON.parse(JSON.stringify(example))).hash,
  );
  for (const [modify, path] of [
    [(p) => (p.schemaVersion = 2), "$.schemaVersion"],
    [
      (p) => (p.questions[0].correctAnswer = "Z"),
      "$.questions[0].correctAnswer",
    ],
    [
      (p) => (p.questions[1].correctAnswer = ["A", "A"]),
      "$.questions[1].correctAnswer",
    ],
    [
      (p) => (p.questions[2].acceptedAnswers = ["1.5", "01,50"]),
      "$.questions[2].acceptedAnswers",
    ],
    [
      (p) => (p.questions[3].acceptedAnswers = ["A", "ａ"]),
      "$.questions[3].acceptedAnswers",
    ],
    [
      (p) => (p.questions[3].externalId = p.questions[0].externalId),
      "$.questions[3].externalId",
    ],
    [(p) => (p.questions[2].passageId = "nope"), "$.questions[2].passageId"],
    [(p) => (p.questions = Array(101).fill(p.questions[0])), "$.questions"],
  ])
    assert.ok(
      invalid(modify).some((issue) => issue.path === path),
      path,
    );
  assert.equal(invalid((p) => (p.extra = [[[[[[[[[[1]]]]]]]]]]))[0].path, "$");
  assert.equal(grade("multiple_choice", ["A", "B"], ["B", "A"]), true);
  assert.equal(grade("multiple_choice", ["A", "B"], ["A"]), false);
  assert.equal(grade("numeric", ["1.5"], "+01,500"), true);
  assert.equal(grade("numeric", ["0"], "-0.000"), true);
  assert.equal(grade("numeric", ["1.5"], "3/2"), false);
  assert.equal(grade("short_answer", ["kata baku"], " ＫＡＴＡ   Baku "), true);
  assert.equal(grade("short_answer", ["kata baku"], "kata baku!"), false);
});

async function fixture(work) {
  const db = openDatabase(":memory:");
  const login = {
    username: "practice-test",
    password: "practice-test-password-01",
  };
  await createAccount(db, login.username, login.password);
  let time = Date.parse("2026-12-09T12:00:00Z"),
    server,
    cookie,
    csrf;
  const origin = "http://localhost:5173";
  async function start() {
    const app = await createApp(db, { origin, now: () => time });
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
  }
  const request = async (
    path,
    method = "GET",
    body,
    auth = true,
    extra = {},
  ) => {
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api" + path,
      {
        method,
        headers: {
          origin,
          "content-type": "application/json",
          ...(auth ? { cookie, "x-csrf-token": csrf } : {}),
          ...extra,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    const data = await response.json();
    return { status: response.status, data, headers: response.headers };
  };
  await start();
  const information = await request("/auth/login", "POST", login, false);
  assert.equal(information.status, 200);
  cookie = information.headers.get("set-cookie").split(";")[0];
  csrf = information.data.csrfToken;
  try {
    await work({
      db,
      request,
      advance: (ms) => (time += ms),
      restart: async () => {
        await new Promise((resolve) => server.close(resolve));
        await start();
      },
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
}
const root = "/practice";
const route = (key) => root + "/attempts/" + key;
const preview = (request, pkg) =>
  request(root + "/import/preview", "POST", { package: pkg });
const commit = (request, pkg, hash, replaceVersion) =>
  request(root + "/import/commit", "POST", {
    package: pkg,
    expectedHash: hash,
    replaceVersion,
  });
async function importExample(request) {
  const checked = await preview(request, example);
  assert.equal(checked.status, 200);
  const saved = await commit(request, example, checked.data.hash);
  assert.equal(saved.status, 201);
  return saved.data.id;
}
const packagePath = (key) => root + "/packages/" + key;
const start = (request, key, mode = "learning", requestKey = randomUUID()) =>
  request(packagePath(key) + "/attempts", "POST", {
    mode,
    requestKey,
    minutes: 1,
  });
function noSecrets(payload) {
  assert.doesNotMatch(
    JSON.stringify(payload),
    /"(?:correctAnswer|acceptedAnswers|explanation)"\s*:/,
  );
}

test("authenticated import validates preview, rolls back atomically and resolves package conflicts explicitly", () =>
  fixture(async ({ db, request }) => {
    assert.equal(
      (await request(root + "/packages", "GET", undefined, false)).status,
      401,
    );
    assert.equal(
      (
        await request(
          root + "/import/preview",
          "POST",
          { package: example },
          true,
          { "x-csrf-token": "invalid" },
        )
      ).status,
      403,
    );
    const bad = { ...example, schemaVersion: 9 };
    assert.equal((await preview(request, bad)).status, 400);
    assert.equal(
      (await preview(request, { ...example, description: "a".repeat(800000) }))
        .status,
      413,
    );
    const checked = await preview(request, example);
    noSecrets(checked.data);
    assert.equal((await commit(request, example, "a".repeat(64))).status, 409);
    db.exec(
      "CREATE TRIGGER force_import_failure BEFORE INSERT ON questions WHEN NEW.prompt LIKE 'Pilih%' BEGIN SELECT RAISE(ABORT,'test rollback'); END",
    );
    assert.equal(
      (await commit(request, example, checked.data.hash)).status,
      500,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM practice_packages").get().n,
      0,
    );
    assert.equal(db.prepare("SELECT count(*) n FROM questions").get().n, 0);
    db.exec("DROP TRIGGER force_import_failure");
    const key = await importExample(request);
    assert.equal(
      (await commit(request, example, checked.data.hash)).data.duplicate,
      true,
    );
    const different = { ...example, title: "Versi pembaruan" };
    const conflict = (await preview(request, different)).data;
    assert.equal(conflict.status, "conflict");
    assert.equal((await commit(request, different, conflict.hash)).status, 409);
    const version = await commit(request, different, conflict.hash, 1);
    assert.equal(version.data.version, 2);
    assert.equal(version.data.id, key);
    const list = (
      await request(root + "/packages?subject=LBE&difficulty=easy&q=explicit")
    ).data;
    assert.equal(list.packages[0].count, 4);
    noSecrets(list);
    assert.equal(
      (await request(root + "/packages?subject=LBE&difficulty=hard")).data
        .packages.length,
      0,
    );
    assert.equal((await request(packagePath(999))).status, 404);
  }));

test("learning lock, autosave replay, grading, immutable versions and optional integration", () =>
  fixture(async ({ db, request, advance, restart }) => {
    const key = await importExample(request);
    const plan = (await request("/plans?from=2026-12-09")).data.tasks[0];
    assert.equal(
      (
        await request(packagePath(key) + "/tasks", "PUT", {
          taskIds: [plan.id],
        })
      ).status,
      200,
    );
    const requestKey = randomUUID();
    const a = (await start(request, key, "learning", requestKey)).data;
    assert.equal(
      (await start(request, key, "learning", requestKey)).data.id,
      a.id,
    );
    assert.equal((await start(request, key)).data.id, a.id);
    const path = route(a.id);
    const nav = (await request(path)).data;
    noSecrets(nav);
    assert.equal((await request(path + "/results")).status, 409);
    const questions = nav.questions.map((q) => path + "/questions/" + q.id);
    const [one, two, three, four] = questions;
    const original = (await request(one)).data;
    assert.equal(original.passage.id, (await request(three)).data.passage.id);
    noSecrets(original);
    assert.equal(
      (await request(two, "PUT", { revision: 0, answer: ["A", "A"] })).status,
      400,
    );
    const answer = { revision: 0, answer: "B", flagged: true };
    assert.equal((await request(one, "PUT", answer)).data.revision, 1);
    assert.equal((await request(one, "PUT", answer)).data.revision, 1);
    assert.equal(
      (await request(one, "PUT", { revision: 0, answer: "A" })).status,
      409,
    );
    const checked = (await request(one + "/check", "POST", { revision: 1 }))
      .data;
    assert.equal(checked.correctAnswer, "B");
    assert.equal(checked.isCorrect, true);
    assert.equal(
      (await request(one, "PUT", { revision: 2, answer: "A" })).status,
      409,
    );
    noSecrets((await request(two)).data);
    await request(path + "/focus", "PUT", { questionId: nav.questions[0].id });
    advance(15000);
    await request(path + "/pause", "POST", {});
    advance(60000);
    await restart();
    assert.equal((await request(path)).data.elapsedMs, 15000);
    assert.equal(
      (await request(two, "PUT", { revision: 0, answer: ["C", "A"] })).status,
      409,
    );
    await request(path + "/resume", "POST", {});
    assert.equal(
      (await request(two, "PUT", { revision: 0, answer: ["C", "A"] })).status,
      200,
    );
    assert.equal(
      (await request(three, "PUT", { revision: 0, answer: "01,50" })).status,
      200,
    );
    assert.equal(
      (await request(four, "PUT", { revision: 0, answer: "Aktifitas" })).status,
      200,
    );
    advance(45000);
    const final = (await request(path + "/submit", "POST", {})).data;
    assert.equal(final.elapsedMs, 60000);
    assert.equal(final.correct, 3);
    assert.equal(final.incorrect, 1);
    assert.equal(final.accuracy, 75);
    assert.equal(
      (await request(path + "/submit", "POST", {})).data.completedAt,
      final.completedAt,
    );
    assert.equal(
      (await request(two, "PUT", { revision: 1, answer: null })).status,
      409,
    );
    const changed = structuredClone(example);
    changed.questions[0].correctAnswer = "A";
    const checkedVersion = (await preview(request, changed)).data;
    await commit(request, changed, checkedVersion.hash, 1);
    await request(packagePath(key), "PATCH", {
      state: "deleted",
      confirm: true,
    });
    const result = (await request(path + "/results")).data;
    assert.equal(result.version, 1);
    assert.equal(result.questions[0].correctAnswer, "B");
    assert.equal(result.questions[0].activeMs, 15000);
    assert.equal(result.tasks[0].id, plan.id);
    assert.equal(result.topics.length, 4);
    assert.equal(
      (await request(packagePath(key) + "/history")).data.attempts.length,
      1,
    );
    const integrate = {
      completeTaskIds: [plan.id],
      recordDuration: true,
      subject: "PK",
    };
    const saved = (await request(path + "/integrate", "POST", integrate)).data;
    assert.equal(saved.tasks[0].completed, 1);
    assert.equal(
      (await request(path + "/integrate", "POST", integrate)).data.sessionId,
      saved.sessionId,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM study_sessions").get().n,
      1,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM study_segments").get().n,
      2,
    );
    assert.equal((await request("/dashboard")).data.actual_minutes, 1);
    assert.equal((await request(root + "/summary")).data.completed, 1);
  }));

test("exam expiry is authoritative across restart and rejects late answers", () =>
  fixture(async ({ request, advance, restart }) => {
    const key = await importExample(request);
    const started = (await start(request, key, "exam")).data;
    const path = route(started.id);
    const nav = (await request(path)).data;
    const question = path + "/questions/" + nav.questions[0].id;
    assert.equal(
      (await request(question, "PUT", { revision: 0, answer: "B" })).status,
      200,
    );
    assert.equal(
      (await request(question + "/check", "POST", { revision: 1 })).status,
      409,
    );
    assert.equal((await request(path + "/pause", "POST", {})).status, 409);
    noSecrets((await request(question)).data);
    advance(25000);
    await restart();
    assert.equal((await request(path)).data.deadlineMs, started.deadlineMs);
    advance(36000);
    assert.equal(
      (await request(question, "PUT", { revision: 1, answer: "A" })).status,
      409,
    );
    const result = (await request(path + "/results")).data;
    assert.equal(result.status, "expired");
    assert.equal(result.correct, 1);
    assert.equal(result.unanswered, 3);
    assert.equal(result.elapsedMs, 60000);
    assert.equal(
      (await request(path + "/submit", "POST", {})).data.completedAt,
      result.completedAt,
    );
    assert.equal(
      (await request(root + "/attempts/active")).data.attempts.length,
      0,
    );
    assert.notEqual((await start(request, key, "exam")).data.id, started.id);
  }));

test("migration 4 preserves version 3 practice rows and their references", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      PRAGMA foreign_keys=ON;
      CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT);
      INSERT INTO schema_migrations VALUES(3,'before');
      CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT);
      CREATE TABLE subjects(id TEXT PRIMARY KEY);
      CREATE TABLE learning_tasks(id INTEGER PRIMARY KEY, title TEXT);
      CREATE TABLE study_sessions(id INTEGER PRIMARY KEY, duration_minutes INTEGER);
      CREATE TABLE practice_sets(id INTEGER PRIMARY KEY, title TEXT);
      CREATE TABLE questions(id INTEGER PRIMARY KEY, practice_set_id INTEGER REFERENCES practice_sets(id), answer TEXT);
      CREATE TABLE practice_attempts(id INTEGER PRIMARY KEY, practice_set_id INTEGER REFERENCES practice_sets(id));
      CREATE TABLE practice_answers(id INTEGER PRIMARY KEY, attempt_id INTEGER REFERENCES practice_attempts(id), question_id INTEGER REFERENCES questions(id), answer TEXT);
      INSERT INTO users VALUES(1,'existing');
      INSERT INTO learning_tasks VALUES(4,'existing task');
      INSERT INTO study_sessions VALUES(5,22);
      INSERT INTO practice_sets VALUES(7,'existing set');
      INSERT INTO questions VALUES(8,7,'legacy-key');
      INSERT INTO practice_attempts VALUES(9,7);
      INSERT INTO practice_answers VALUES(10,9,8,'legacy-answer');
    `);
    migratePractice(db);
    migratePractice(db);
    assert.equal(
      db.prepare("SELECT username FROM users").get().username,
      "existing",
    );
    assert.equal(
      db.prepare("SELECT title FROM learning_tasks").get().title,
      "existing task",
    );
    assert.equal(
      db.prepare("SELECT duration_minutes FROM study_sessions").get()
        .duration_minutes,
      22,
    );
    assert.equal(
      db.prepare("SELECT answer FROM questions").get().answer,
      "legacy-key",
    );
    assert.equal(
      db.prepare("SELECT answer FROM practice_answers").get().answer,
      "legacy-answer",
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});
