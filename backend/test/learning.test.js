import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase, migrate, jakartaDate } from "../src/db.js";
import { seedCurriculum, weeklySchedule, monday } from "../src/curriculum.js";
import { createAccount } from "../src/auth.js";
import { createApp } from "../src/app.js";

test("incremental migration preserves account, settings and legacy records; seed is idempotent", async () => {
  const db = openDatabase(":memory:");
  try {
    await createAccount(db, "student", "test-password-long");
    db.prepare(
      "INSERT INTO study_sessions(user_id,subject_id,started_at,ended_at,duration_minutes) VALUES(1,'PK','2026-12-08T12:00:00Z','2026-12-08T12:20:00Z',20)",
    ).run();
    const user = db.prepare("SELECT * FROM users").get(),
      settings = db.prepare("SELECT * FROM user_settings").get();
    migrate(db);
    seedCurriculum(db, 1);
    const count = db.prepare("SELECT count(*) n FROM learning_tasks").get().n;
    const task = db
      .prepare("SELECT * FROM learning_tasks ORDER BY id LIMIT 1")
      .get();
    db.prepare(
      "UPDATE learning_tasks SET title='Edit pribadi',date='2026-12-15',completed=1 WHERE id=?",
    ).run(task.id);
    db.prepare("UPDATE learning_tasks SET deleted=1 WHERE id=?").run(
      task.id + 1,
    );
    seedCurriculum(db, 1);
    migrate(db);
    assert.deepEqual(db.prepare("SELECT * FROM users").get(), user);
    assert.deepEqual(db.prepare("SELECT * FROM user_settings").get(), settings);
    assert.equal(
      db.prepare("SELECT count(*) n FROM study_sessions").get().n,
      1,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM learning_tasks").get().n,
      count,
    );
    assert.equal(
      db.prepare("SELECT title FROM learning_tasks WHERE id=?").get(task.id)
        .title,
      "Edit pribadi",
    );
    assert.equal(
      db
        .prepare("SELECT deleted FROM learning_tasks WHERE id=?")
        .get(task.id + 1).deleted,
      1,
    );
    assert.equal(
      weeklySchedule.flat().reduce((n, v) => n + v[1], 0),
      735,
    );
    assert.equal(
      db
        .prepare(
          "SELECT sum(minutes) n FROM learning_tasks WHERE week_id='2026-12-14'",
        )
        .get().n,
      735,
    );
    assert.equal(
      db
        .prepare(
          "SELECT subject_id FROM learning_tasks WHERE date='2027-01-06' ORDER BY id LIMIT 1",
        )
        .get().subject_id,
      "PBM",
    );
    assert.equal(monday("2026-12-13"), "2026-12-07");
    assert.equal(jakartaDate(new Date("2026-12-09T16:59:59Z")), "2026-12-09");
    assert.equal(jakartaDate(new Date("2026-12-09T17:00:00Z")), "2026-12-10");
  } finally {
    db.close();
  }
});

test("authenticated planner and persistent timer lifecycle, validation, idempotency and Jakarta aggregation", async () => {
  const db = openDatabase(":memory:");
  await createAccount(db, "student", "test-password-long");
  let time = Date.parse("2026-12-09T16:59:00Z");
  let server;
  let cookie = "",
    csrf = "";
  async function start() {
    const app = await createApp(db, { now: () => time });
    server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
  }
  await start();
  const request = (path, method = "GET", body, auth = true) =>
    fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method,
      headers: {
        origin: "http://localhost:5173",
        "content-type": "application/json",
        ...(auth ? { cookie, "x-csrf-token": csrf } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  let key = 0;
  const uuid = () =>
    `00000000-0000-4000-8000-${String(++key).padStart(12, "0")}`;
  try {
    for (const route of [
      "/dashboard",
      "/roadmap",
      "/plans",
      "/durations",
      "/study-sessions",
      "/study-sessions/active",
    ])
      assert.equal((await request(route)).status, 401);
    for (const route of ["/tasks", "/study-sessions", "/study-sessions/manual"])
      assert.equal((await request(route, "POST", {})).status, 401);
    const login = await request(
      "/auth/login",
      "POST",
      { username: "student", password: "test-password-long" },
      false,
    );
    cookie = login.headers.get("set-cookie").split(";")[0];
    csrf = (await login.json()).csrfToken;
    assert.equal((await request("/tasks", "POST", {})).status, 400);
    assert.equal((await request("/plans?from=2026-02-30")).status, 400);
    const create = await request("/tasks", "POST", {
      date: "2026-12-09",
      subject_id: "PK",
      title: "Pecahan",
      minutes: 25,
    });
    assert.equal(create.status, 201);
    const task = await create.json();
    assert.equal(
      (
        await request(`/tasks/${task.id}`, "PATCH", {
          minutes: 35,
          title: "Pecahan lanjutan",
          completed: true,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await request(`/tasks/${task.id}`, "PATCH", {
          completed: false,
          date: "2026-12-10",
        })
      ).status,
      200,
    );
    assert.equal(
      (await request("/tasks/999999", "PATCH", { completed: true })).status,
      404,
    );
    assert.equal(
      (await request(`/tasks/${task.id}`, "PATCH", { subject_id: "BAD" }))
        .status,
      400,
    );
    const body = {
      subject_id: "PK",
      title: "Pecahan",
      task_id: task.id,
      request_key: uuid(),
    };
    const started = await request("/study-sessions", "POST", body);
    assert.equal(started.status, 201);
    const s = (await started.json()).session;
    assert.equal(
      (await (await request("/study-sessions", "POST", body)).json()).session
        .id,
      s.id,
    );
    assert.equal(
      (
        await request("/study-sessions", "POST", {
          ...body,
          request_key: uuid(),
        })
      ).status,
      409,
    );
    time += 120000;
    assert.equal(
      (await request(`/study-sessions/${s.id}/pause`, "POST", {})).status,
      200,
    );
    time += 600000;
    await new Promise((r) => server.close(r));
    await start();
    const active = await (await request("/study-sessions/active")).json();
    assert.equal(active.session.status, "paused");
    assert.equal(active.session.elapsed_ms, 120000);
    assert.equal(
      (await request(`/study-sessions/${s.id}/resume`, "POST", {})).status,
      200,
    );
    time += 60000;
    const finished = await (
      await request(`/study-sessions/${s.id}/finish`, "POST", {
        notes: "Selesai",
        complete_task: true,
      })
    ).json();
    assert.equal(finished.session.duration_minutes, 3);
    assert.equal(
      db.prepare("SELECT completed FROM learning_tasks WHERE id=?").get(task.id)
        .completed,
      1,
    );
    time += 60000;
    assert.equal(
      (
        await (
          await request(`/study-sessions/${s.id}/finish`, "POST", {})
        ).json()
      ).session.duration_minutes,
      3,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM study_segments").get().n,
      2,
    );
    assert.equal(
      (await request(`/study-sessions/${s.id}/resume`, "POST", {})).status,
      409,
    );
    const days = (
      await (await request("/durations?from=2026-12-09&to=2026-12-10")).json()
    ).days;
    assert.deepEqual(days, [
      { date: "2026-12-09", minutes: 1 },
      { date: "2026-12-10", minutes: 2 },
    ]);
    const manual = {
      subject_id: "LBI",
      title: "Bacaan",
      started_at: "2026-12-09T08:00:00+07:00",
      minutes: 30,
      request_key: uuid(),
    };
    assert.equal(
      (
        await request("/study-sessions/manual", "POST", {
          ...manual,
          minutes: -1,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request("/study-sessions/manual", "POST", {
          ...manual,
          started_at: "2030-01-01T00:00:00Z",
        })
      ).status,
      400,
    );
    const saved = await (
      await request("/study-sessions/manual", "POST", manual)
    ).json();
    assert.equal(
      (await (await request("/study-sessions/manual", "POST", manual)).json())
        .session.id,
      saved.session.id,
    );
    const summary = await (await request("/dashboard")).json();
    assert.equal(summary.actual_minutes, 2);
    assert.equal(
      db.prepare("SELECT count(*) n FROM study_sessions").get().n,
      2,
    );
    const independent = await (
      await request("/study-sessions", "POST", {
        subject_id: "PU",
        title: "Logika",
        request_key: uuid(),
      })
    ).json();
    time += 1000;
    await request(
      `/study-sessions/${independent.session.id}/discard`,
      "POST",
      {},
    );
    assert.equal(
      (await (await request("/study-sessions/active")).json()).session,
      null,
    );
    assert.equal(
      (await request(`/tasks/${task.id}`, "DELETE", {})).status,
      204,
    );
    seedCurriculum(db, 1);
    assert.equal(
      db.prepare("SELECT deleted FROM learning_tasks WHERE id=?").get(task.id)
        .deleted,
      1,
    );
  } finally {
    await new Promise((r) => server.close(r));
    db.close();
  }
});
