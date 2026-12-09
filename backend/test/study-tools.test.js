import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openDatabase, migrate } from "../src/db.js";
import { createAccount } from "../src/auth.js";
import { createApp } from "../src/app.js";
import { example } from "../src/practice-example.js";

const origin = "http://localhost:5173";
const score = {
  PU: 500,
  PPU: 520,
  PBM: 580,
  PK: 670,
  LBI: 610,
  LBE: 650,
  PM: 630,
};
async function fixture(work, extra = {}) {
  const db = openDatabase(":memory:");
  await createAccount(db, "study-test", "test-password-1234");
  let now = Date.parse("2026-12-09T16:30:00Z");
  const app = await createApp(db, {
    origin,
    now: () => now,
    aiEnv: {},
    ...extra,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  let cookie, csrfToken;
  const authenticate = async () => {
    const login = await fetch(base + "/auth/login", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({
        username: "study-test",
        password: "test-password-1234",
      }),
    });
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie").split(";")[0];
    ({ csrfToken } = await login.json());
  };
  await authenticate();
  const request = async (
    path,
    method = "GET",
    payload,
    auth = true,
    csrf = true,
  ) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        origin,
        "content-type": "application/json",
        ...(auth ? { cookie } : {}),
        ...(csrf ? { "x-csrf-token": csrfToken } : {}),
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    return {
      status: res.status,
      data: res.status === 204 ? null : await res.json(),
    };
  };
  try {
    await work({
      db,
      request,
      authenticate,
      at: (value) => (now = Date.parse(value)),
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
}
test("tryout CRUD requires seven scores, uses supplied overall score and keeps Phase 03 settings", () =>
  fixture(async ({ db, request }) => {
    assert.equal(
      (await request("/tryouts", "GET", undefined, false)).status,
      401,
    );
    assert.equal(
      (await request("/notes", "POST", {}, true, false)).status,
      403,
    );
    const payload = {
      title: "Simulasi",
      date: "2026-12-09",
      scores: score,
      overallScore: 605.5,
    };
    assert.equal(
      (await request("/tryouts", "POST", { ...payload, scores: { PK: 20 } }))
        .status,
      400,
    );
    assert.equal(
      (
        await request("/tryouts", "POST", {
          ...payload,
          scores: { ...score, PM: 1001 },
        })
      ).status,
      400,
    );
    assert.equal(
      (await request("/tryouts", "POST", { ...payload, date: "2026-12-10" }))
        .status,
      400,
    );
    let result = await request("/tryouts", "POST", payload);
    assert.equal(result.status, 201);
    const id = result.data.id;
    assert.equal(
      (await request("/tryouts", "GET")).data.items[0].overallScore,
      605.5,
    );
    assert.equal(
      (
        await request("/tryouts/" + id, "PUT", {
          ...payload,
          overallScore: null,
          scores: { ...score, PK: 700 },
        })
      ).status,
      200,
    );
    const edited = (await request("/analytics?days=7")).data.tryouts[0];
    assert.equal(edited.overallScore, null);
    assert.equal(edited.scores.PK, 700);
    assert.equal((await request("/tryouts/" + id, "DELETE", {})).status, 204);
    assert.equal(db.prepare("SELECT count(*) n FROM tryout_scores").get().n, 0);
    assert.equal((await request("/tryouts/" + id, "PUT", payload)).status, 404);
    const old = (await request("/foundation")).data.settings;
    const settings = (
      await request("/settings", "PATCH", {
        target_program: "Matematika",
        target_year: 2028,
        target_score: 720,
        package_time: "07:30",
      })
    ).data;
    assert.equal(settings.target_program, "Matematika");
    assert.equal(settings.target_year, 2028);
    assert.equal(settings.target_score, 720);
    assert.equal(settings.daily_minutes, old.daily_minutes);
    assert.equal(settings.baseline_score, old.baseline_score);
    assert.equal(
      (await request("/settings", "PATCH", { package_time: "29:30" })).status,
      400,
    );
    const account = db.prepare("SELECT * FROM users").get();
    migrate(db);
    assert.deepEqual(db.prepare("SELECT * FROM users").get(), account);
  }));
test("note CRUD with subject filtering and authenticated manual error edits", () =>
  fixture(async ({ request }) => {
    const draft = {
      title: "Langkah induksi",
      subject: "PU",
      body: "Contoh kata kunci.",
    };
    const created = await request("/notes", "POST", draft);
    assert.equal(created.status, 201);
    const key = "/notes/" + created.data.id;
    assert.equal(
      (await request("/notes?subject=PU&q=kata")).data.items.length,
      1,
    );
    assert.equal((await request("/notes?subject=PK")).data.items.length, 0);
    assert.equal(
      (
        await request(key, "PUT", {
          ...draft,
          subject: null,
          body: "Lebih singkat.",
        })
      ).status,
      200,
    );
    assert.equal(
      (await request("/notes?q=singkat")).data.items[0].subject,
      null,
    );
    assert.equal((await request(key, "DELETE", {})).status, 204);
    assert.equal(
      (
        await request("/errors", "POST", {
          subject: "PK",
          description: "Salah hitung",
          category: "E08",
        })
      ).status,
      400,
    );
    const error = await request("/errors", "POST", {
      subject: "PK",
      description: "Salah hitung",
      category: "E04",
    });
    assert.equal(error.status, 201);
    assert.equal(
      (
        await request("/errors/" + error.data.id, "PUT", {
          category: "E05",
          description: "Kurang teliti",
          subject: "PM",
        })
      ).status,
      200,
    );
    assert.equal((await request("/errors")).data.items[0].subject, "PM");
    assert.equal(
      (await request("/errors/" + error.data.id, "DELETE", {})).status,
      204,
    );
    assert.equal(
      (await request("/reviews?show=upcoming")).data.items.length,
      0,
    );
  }));
test("practice-linked errors reject correct or foreign questions and schedule five Jakarta reviews", () =>
  fixture(async ({ request, at, authenticate }) => {
    const draft = (
      await request("/practice/import/preview", "POST", { package: example })
    ).data;
    const pkg = (
      await request("/practice/import/commit", "POST", {
        package: example,
        expectedHash: draft.hash,
      })
    ).data;
    const attempt = (
      await request("/practice/packages/" + pkg.id + "/attempts", "POST", {
        mode: "learning",
        requestKey: randomUUID(),
      })
    ).data;
    const path = "/practice/attempts/" + attempt.id;
    const [first, second] = (await request(path)).data.questions;
    const source = { attemptId: attempt.id, questionId: second.id },
      payload = {
        source,
        category: "E01",
        description: "Ulangi aturan bilangan genap.",
      };
    assert.equal((await request("/errors", "POST", payload)).status, 404);
    await request(path + "/questions/" + first.id, "PUT", {
      answer: "B",
      revision: 0,
    });
    await request(path + "/submit", "POST", {});
    assert.equal(
      (
        await request("/errors", "POST", {
          ...payload,
          source: { ...source, questionId: first.id },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request("/errors", "POST", {
          ...payload,
          source: { ...source, questionId: 9999 },
        })
      ).status,
      404,
    );
    const result = await request("/errors", "POST", payload);
    assert.equal(result.status, 201);
    assert.deepEqual((await request("/errors", "POST", payload)).data, {
      id: result.data.id,
      created: false,
    });
    let next = (await request("/reviews?show=upcoming")).data.items[0];
    assert.equal(next.due, "2026-12-10");
    const route = "/reviews/" + next.id + "/complete";
    assert.equal((await request(route, "POST", { step: 0 })).status, 409);
    const dates = [
      "2026-12-10",
      "2026-12-13",
      "2026-12-20",
      "2027-01-03",
      "2027-02-02",
    ];
    for (const [step, date] of dates.entries()) {
      at(date + "T00:00:00+07:00");
      await authenticate();
      [next] = (await request("/reviews")).data.items;
      assert.equal(next.step, step);
      assert.equal(next.due, date);
      const reviewed = await request(route, "POST", { step });
      assert.equal(reviewed.status, 200);
      assert.deepEqual(
        (await request(route, "POST", { step })).data,
        reviewed.data,
      );
    }
    assert.equal((await request("/reviews?show=done")).data.items[0].step, 4);
    assert.ok((await request("/errors")).data.items[0].resolved_at);
    at("2026-12-09T16:40:00Z");
    const analytics = (await request("/analytics?days=30")).data;
    assert.deepEqual(
      { ...analytics.practice },
      { attempts: 1, correct: 1, incorrect: 0, unanswered: 3 },
    );
    assert.equal(
      analytics.performance.find((row) => row.subject === "LBE").correct,
      1,
    );
    await request("/study-sessions/manual", "POST", {
      title: "Sesi QA",
      subject_id: "PK",
      started_at: "2026-12-09T16:00:00Z",
      minutes: 10,
      request_key: randomUUID(),
    });
    assert.equal((await request("/analytics?days=7")).data.minutes, 10);
  }));
test("optional AI generator sends only generation parameters and validates returned drafts", async () => {
  await fixture(async ({ request }) => {
    assert.deepEqual((await request("/practice/generate")).data, {
      available: false,
    });
    const input = {
      subject: "LBE",
      topic: "Library visits",
      difficulty: "easy",
      type: "topic",
      count: 1,
    };
    assert.equal(
      (await request("/practice/generate", "POST", input)).status,
      503,
    );
  });
  let calls = 0;
  await fixture(
    async ({ request, at, db }) => {
      const input = {
        subject: "LBE",
        topic: "Library visits",
        difficulty: "easy",
        type: "topic",
        count: 1,
      };
      assert.equal(
        (await request("/practice/generate", "POST", input, false)).status,
        401,
      );
      assert.deepEqual((await request("/practice/generate")).data, {
        available: true,
      });
      const response = await request("/practice/generate", "POST", input);
      assert.equal(response.status, 200);
      assert.match(response.data.package.externalId, /^ai-/);
      assert.equal(
        db.prepare("SELECT count(*) n FROM practice_packages").get().n,
        0,
      );
      assert.equal(
        (await request("/practice/generate", "POST", input)).status,
        429,
      );
      at("2026-12-09T16:31:00Z");
      assert.equal(
        (await request("/practice/generate", "POST", input)).status,
        422,
      );
      assert.doesNotMatch(JSON.stringify(response.data), /test-server-key/);
    },
    {
      aiEnv: {
        STUDYPATH_AI_ENDPOINT: "https://provider.example/v1/chat/completions",
        STUDYPATH_AI_MODEL: "test-model",
        STUDYPATH_AI_API_KEY: "test-server-key",
      },
      aiFetch: async (url, options) => {
        calls++;
        assert.equal(url.href, "https://provider.example/v1/chat/completions");
        assert.equal(options.headers.Authorization, "Bearer test-server-key");
        assert.equal(options.redirect, "error");
        const request = JSON.parse(options.body);
        assert.equal(request.model, "test-model");
        assert.doesNotMatch(options.body, /study-test|test-password-1234/);
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify(
                    calls === 1
                      ? {
                          ...example,
                          type: "topic",
                          questions: [example.questions[0]],
                        }
                      : { ...example, schemaVersion: 2 },
                  ),
                },
              },
            ],
          }),
        );
      },
    },
  );
});
