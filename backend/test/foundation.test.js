import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase, migrate, jakartaDate } from "../src/db.js";
import { createAccount, verifyPassword } from "../src/auth.js";
import { createApp } from "../src/app.js";

test("migrations, seed integrity, password hashing and Jakarta midnight", async () => {
  const db = openDatabase(":memory:");
  try {
    migrate(db);
    await createAccount(db, "student", "a-long-test-password");
    assert.equal(db.prepare("SELECT count(*) AS n FROM subjects").get().n, 7);
    assert.equal(
      db.prepare("SELECT sum(allocation) AS n FROM subjects").get().n,
      100,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM study_sessions").get().n,
      0,
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM tryouts").get().n, 0);
    assert.equal(
      await verifyPassword(
        "wrong",
        db.prepare("SELECT password_hash FROM users").get().password_hash,
      ),
      false,
    );
    await assert.rejects(createAccount(db, "another", "another-long-password"));
    assert.throws(() =>
      db.exec(
        "INSERT INTO curriculum_topics(subject_id,title) VALUES('BAD','test')",
      ),
    );
    assert.equal(jakartaDate(new Date("2026-09-01T17:01:00Z")), "2026-09-02");
  } finally {
    db.close();
  }
});

test("login, persisted hashed session, CSRF, origin, expiration and logout", async () => {
  const db = openDatabase(":memory:");
  await createAccount(db, "student", "a-long-test-password");
  let time = Date.now();
  let app = await createApp(db, { now: () => time });
  let server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  let url = `http://127.0.0.1:${server.address().port}`;
  const request = (path, options = {}) => fetch(url + path, options);
  const post = (body, extra = {}) => ({
    method: "POST",
    headers: {
      origin: "http://localhost:5173",
      "content-type": "application/json",
      ...extra,
    },
    body: JSON.stringify(body),
  });
  try {
    assert.equal((await request("/api/foundation")).status, 401);
    assert.equal(
      (
        await request(
          "/api/auth/login",
          post({ username: "student", password: "bad" }),
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await request(
          "/api/auth/login",
          post({}, { origin: "https://evil.example" }),
        )
      ).status,
      403,
    );
    const login = await request(
      "/api/auth/login",
      post({ username: "student", password: "a-long-test-password" }),
    );
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const { csrfToken } = await login.json();
    assert.match(login.headers.get("set-cookie"), /HttpOnly/);
    assert.match(login.headers.get("set-cookie"), /SameSite=Lax/);
    assert.notEqual(
      db.prepare("SELECT token_hash FROM sessions").get().token_hash,
      cookie.split("=")[1],
    );
    await new Promise((resolve) => server.close(resolve));
    app = await createApp(db, { now: () => time });
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    url = `http://127.0.0.1:${server.address().port}`;
    assert.equal(
      (await request("/api/auth/session", { headers: { cookie } })).status,
      200,
    );
    const foundation = await request("/api/foundation", {
      headers: { cookie },
    });
    assert.equal((await foundation.json()).settings.daily_minutes, 105);
    assert.equal(
      (await request("/api/auth/logout", post({}, { cookie }))).status,
      403,
    );
    assert.equal(
      (
        await request(
          "/api/auth/logout",
          post({}, { cookie, "x-csrf-token": csrfToken }),
        )
      ).status,
      204,
    );
    assert.equal(
      (await request("/api/auth/session", { headers: { cookie } })).status,
      401,
    );
    const again = await request(
      "/api/auth/login",
      post({ username: "student", password: "a-long-test-password" }),
    );
    const expired = again.headers.get("set-cookie").split(";")[0];
    time += 8 * 86400_000;
    assert.equal(
      (await request("/api/auth/session", { headers: { cookie: expired } }))
        .status,
      401,
    );
    for (let i = 0; i < 5; i++)
      await request(
        "/api/auth/login",
        post({ username: "student", password: "bad" }),
      );
    assert.equal(
      (
        await request(
          "/api/auth/login",
          post({ username: "student", password: "bad" }),
        )
      ).status,
      429,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
