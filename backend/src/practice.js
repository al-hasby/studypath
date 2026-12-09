import { z } from "zod";
import { example } from "./practice-example.js";
import {
  validateImport,
  subjects,
  difficulty,
  packageType,
  grade,
  normalizeShort,
} from "./practice-import.js";

const iso = (time) => new Date(time).toISOString();
const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const taskIds = z
  .array(z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
  .max(30);
const mode = z.enum(["learning", "exam"]);
const lifecycle = z.enum(["active", "archived", "deleted"]);
const answerInput = z.union([
  z.string().max(200),
  z.array(z.string().max(80)).max(8),
  z.null(),
]);
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function mountPractice(app, db, now) {
  const sql = (statement) => db.prepare(statement);
  const base = "/api/practice";
  const user = (req) => req.session.user_id;
  app.get(base + "/template", (_req, res) =>
    res.attachment("practice-package.example.json").json(example),
  );
  const packageById = (uid, key) => {
    const row = sql(
      "SELECT * FROM practice_packages WHERE id=? AND user_id=?",
    ).get(key, uid);
    if (!row) fail(404, "Paket tidak ditemukan.");
    return row;
  };
  const latest = (key) =>
    sql(`
    SELECT v.*,s.title FROM practice_versions v JOIN practice_sets s ON s.id=v.set_id
    WHERE v.package_id=? ORDER BY v.version DESC LIMIT 1
  `).get(key);
  const metadata = (pkg, version) => {
    const { set_id, title, description, kind, date, minutes } = version;
    const questions = sql(
      "SELECT subject_id subject,topic,difficulty FROM practice_question_details d JOIN questions q ON q.id=d.question_id WHERE q.practice_set_id=?",
    ).all(set_id);
    const runs = sql(
      "SELECT attempt_id id,mode,status,accuracy FROM practice_runs WHERE package_id=? ORDER BY attempt_id DESC LIMIT 10",
    ).all(pkg.id);
    const completed = !!sql(
      "SELECT 1 FROM practice_runs WHERE package_id=? AND status IN ('submitted','expired') LIMIT 1",
    ).get(pkg.id);
    const active = sql(
      "SELECT attempt_id id FROM practice_runs WHERE package_id=? AND status IN ('running','paused')",
    ).get(pkg.id);
    return {
      id: pkg.id,
      externalId: pkg.external_id,
      state: pkg.state,
      version: version.version,
      title,
      description,
      type: kind,
      date,
      estimatedMinutes: minutes,
      count: questions.length,
      subjects: [...new Set(questions.map((q) => q.subject))],
      topics: [...new Set(questions.map((q) => q.topic))],
      runs,
      activeId: active?.id ?? null,
      completed,
      taskIds: sql(
        "SELECT task_id FROM practice_task_links WHERE package_id=? ORDER BY task_id",
      )
        .all(pkg.id)
        .map((row) => row.task_id),
    };
  };

  function importState(uid, data, hash) {
    const pkg = sql(
      "SELECT * FROM practice_packages WHERE user_id=? AND external_id=?",
    ).get(uid, data.externalId);
    const current = pkg && latest(pkg.id);
    const duplicate =
      pkg &&
      sql(
        "SELECT version FROM practice_versions WHERE package_id=? AND hash=?",
      ).get(pkg.id, hash);
    return { pkg, current, duplicate };
  }
  for (const operation of ["preview", "commit"]) {
    app.post(base + "/import/" + operation, (req, res) => {
      const envelope = z
        .strictObject({
          package: z.unknown(),
          expectedHash: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .optional(),
          replaceVersion: z.number().int().positive().optional(),
        })
        .parse(req.body);
      const { data, hash, issues } = validateImport(envelope.package);
      if (issues)
        return res
          .status(400)
          .json({ error: "Periksa struktur paket.", issues });
      const uid = user(req);
      if (operation === "preview") {
        const { pkg, current, duplicate } = importState(uid, data, hash);
        return res.json({
          hash,
          status: duplicate ? "duplicate" : pkg ? "conflict" : "new",
          version: duplicate?.version ?? current?.version ?? null,
          title: data.title,
          count: data.questions.length,
          subjects: [...new Set(data.questions.map((q) => q.subject))],
          date: data.date,
          estimatedMinutes: data.estimatedMinutes,
          type: data.type,
          passages: data.passages.length,
        });
      }
      if (envelope.expectedHash !== hash)
        fail(409, "Validasi ulang paket sebelum menyimpan.");
      const result = transaction(db, () => {
        const { pkg, current, duplicate } = importState(uid, data, hash);
        if (duplicate)
          return { id: pkg.id, version: duplicate.version, duplicate: true };
        if (current && current.version !== envelope.replaceVersion)
          fail(
            409,
            "ID paket sudah digunakan. Validasi ulang dan konfirmasi versi baru.",
          );
        const packageId =
          pkg?.id ??
          Number(
            sql(
              "INSERT INTO practice_packages(user_id,external_id) VALUES(?,?)",
            ).run(uid, data.externalId).lastInsertRowid,
          );
        const version = (current?.version ?? 0) + 1;
        const stamp = iso(now());
        const setId = Number(
          sql(
            "INSERT INTO practice_sets(subject_id,title,created_at) VALUES(?,?,?)",
          ).run(data.questions[0].subject, data.title, stamp).lastInsertRowid,
        );
        sql("INSERT INTO practice_versions VALUES(?,?,?,?,?,?,?,?,?)").run(
          setId,
          packageId,
          version,
          hash,
          data.description,
          data.type,
          data.date,
          data.estimatedMinutes,
          JSON.stringify(data.passages),
        );
        const insertQuestion = sql(
          "INSERT INTO questions(practice_set_id,prompt,answer,explanation,created_at) VALUES(?,?,?,?,?)",
        );
        const insertDetail = sql(
          "INSERT INTO practice_question_details VALUES(?,?,?,?,?,?,?,?,?,?)",
        );
        data.questions.forEach((q, index) => {
          const questionId = insertQuestion.run(
            setId,
            q.prompt,
            JSON.stringify(q.correctAnswer ?? q.acceptedAnswers),
            q.explanation,
            stamp,
          ).lastInsertRowid;
          insertDetail.run(
            questionId,
            q.externalId,
            q.subject,
            q.topic,
            q.difficulty,
            index + 1,
            q.type,
            JSON.stringify(q.options ?? []),
            q.passageId ?? null,
            q.estimatedSeconds ?? null,
          );
        });
        if (pkg && pkg.state !== "active")
          sql("UPDATE practice_packages SET state='active' WHERE id=?").run(
            packageId,
          );
        return { id: packageId, version, duplicate: false };
      });
      return res.status(result.duplicate ? 200 : 201).json(result);
    });
  }

  function readAttempt(uid, attemptId) {
    const row = sql(`
      SELECT r.*,a.started_at,a.completed_at,a.practice_set_id,s.title,v.version,v.passages,p.state package_state
      FROM practice_runs r JOIN practice_attempts a ON a.id=r.attempt_id
      JOIN practice_sets s ON s.id=a.practice_set_id JOIN practice_versions v ON v.set_id=s.id
      JOIN practice_packages p ON p.id=r.package_id WHERE r.user_id=? AND r.attempt_id=?
    `).get(uid, attemptId);
    if (!row) fail(404, "Percobaan tidak ditemukan.");
    return row;
  }
  const open = (row) => row.status === "running" || row.status === "paused";
  const responses = (key) =>
    sql(`
    SELECT r.*,d.external_id,d.subject_id,d.topic,d.difficulty,d.kind,d.options,d.passage_id,d.estimated_seconds,
      q.prompt,q.answer,q.explanation
    FROM practice_responses r JOIN questions q ON q.id=r.question_id
    JOIN practice_question_details d ON d.question_id=q.id
    WHERE r.attempt_id=? ORDER BY r.position
  `).all(key);
  const readAnswer = (row) =>
    row.answer_json === null ? null : JSON.parse(row.answer_json);
  const evaluation = (row) =>
    grade(row.kind, JSON.parse(row.answer), readAnswer(row));
  function flushFocus(row, time) {
    if (row.focus_question_id && row.focus_ms !== null) {
      const duration = Math.min(30000, Math.max(0, time - row.focus_ms));
      sql(
        "UPDATE practice_responses SET active_ms=active_ms+? WHERE attempt_id=? AND question_id=?",
      ).run(duration, row.attempt_id, row.focus_question_id);
    }
  }
  function stopInterval(row, time) {
    if (row.running_since_ms === null) return row.elapsed_ms;
    const end = Math.max(row.running_since_ms, time);
    if (end > row.running_since_ms)
      sql("INSERT INTO practice_intervals VALUES(?,?,?)").run(
        row.attempt_id,
        row.running_since_ms,
        end,
      );
    return row.elapsed_ms + end - row.running_since_ms;
  }
  function finalize(row, time, status) {
    const ms = stopInterval(row, time);
    flushFocus(row, time);
    let correct = 0,
      incorrect = 0,
      unanswered = 0;
    const insert = sql(
      "INSERT INTO practice_answers(attempt_id,question_id,answer,is_correct,created_at) VALUES(?,?,?,?,?)",
    );
    for (const item of responses(row.attempt_id)) {
      const result = evaluation(item);
      if (result === null) {
        unanswered++;
        continue;
      }
      if (result) correct++;
      else incorrect++;
      insert.run(
        row.attempt_id,
        item.question_id,
        item.answer_json,
        Number(result),
        iso(time),
      );
    }
    const accuracy = (100 * correct) / (correct + incorrect + unanswered);
    sql(`UPDATE practice_runs SET status=?,running_since_ms=NULL,focus_question_id=NULL,focus_ms=NULL,
      elapsed_ms=?,correct=?,incorrect=?,unanswered=?,accuracy=? WHERE attempt_id=?`).run(
      status,
      ms,
      correct,
      incorrect,
      unanswered,
      accuracy,
      row.attempt_id,
    );
    sql("UPDATE practice_attempts SET completed_at=? WHERE id=?").run(
      iso(time),
      row.attempt_id,
    );
  }
  function settle(uid, attemptId) {
    let row = readAttempt(uid, attemptId);
    if (open(row) && row.deadline_ms !== null && now() >= row.deadline_ms) {
      transaction(db, () => finalize(row, row.deadline_ms, "expired"));
      row = readAttempt(uid, attemptId);
    }
    return row;
  }
  function settleDue(uid) {
    for (const row of sql(
      "SELECT attempt_id FROM practice_runs WHERE user_id=? AND status='running' AND deadline_ms<=?",
    ).all(uid, now()))
      settle(uid, row.attempt_id);
  }
  const brief = (row) => ({
    id: row.attempt_id,
    packageId: row.package_id,
    title: row.title,
    version: row.version,
    mode: row.mode,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    deadlineMs: row.deadline_ms,
    serverNow: now(),
    elapsedMs:
      row.elapsed_ms +
      (row.running_since_ms === null
        ? 0
        : Math.max(0, now() - row.running_since_ms)),
    correct: row.correct,
    incorrect: row.incorrect,
    unanswered: row.unanswered,
    accuracy: row.accuracy,
    packageState: row.package_state,
  });
  function publicQuestion(row, item, passages) {
    const reveal = !open(row) || (row.mode === "learning" && item.locked);
    return {
      id: item.question_id,
      externalId: item.external_id,
      position: item.position,
      subject: item.subject_id,
      topic: item.topic,
      difficulty: item.difficulty,
      type: item.kind,
      prompt: item.prompt,
      options: JSON.parse(item.options),
      estimatedSeconds: item.estimated_seconds,
      passage: passages.find((p) => p.id === item.passage_id) ?? null,
      answer: readAnswer(item),
      flagged: !!item.flagged,
      locked: !!item.locked,
      revision: item.revision,
      activeMs: item.active_ms,
      ...(reveal
        ? {
            correctAnswer: JSON.parse(item.answer),
            explanation: item.explanation,
            isCorrect: evaluation(item),
          }
        : {}),
    };
  }
  function answerValue(item, value) {
    if (value === null) return null;
    const options = JSON.parse(item.options).map((o) => o.id);
    if (
      item.kind === "single_choice" &&
      typeof value === "string" &&
      options.includes(value)
    )
      return value;
    if (
      item.kind === "multiple_choice" &&
      Array.isArray(value) &&
      new Set(value).size === value.length &&
      value.every((id) => options.includes(id))
    )
      return value.length ? value.slice().sort() : null;
    if (
      ["short_answer", "numeric"].includes(item.kind) &&
      typeof value === "string"
    )
      return normalizeShort(value) ? value.trim() : null;
    fail(400, "Jawaban tidak sesuai dengan tipe soal.");
  }
  const attempt = (req) => settle(user(req), id.parse(req.params.attempt));
  function requireRunning(row) {
    if (!open(row)) fail(409, "Percobaan sudah berakhir.");
    if (row.status !== "running")
      fail(409, "Lanjutkan percobaan terlebih dahulu.");
  }

  app.get(base + "/summary", (req, res) => {
    const uid = user(req);
    settleDue(uid);
    const totals =
      sql(`SELECT count(*) completed,coalesce(sum(correct),0) correct,
      coalesce(sum(correct+incorrect+unanswered),0) questions FROM practice_runs WHERE user_id=? AND status IN ('submitted','expired')`).get(
        uid,
      );
    const unfinished =
      sql(`SELECT r.attempt_id id,s.title FROM practice_runs r JOIN practice_attempts a ON a.id=r.attempt_id
      JOIN practice_sets s ON s.id=a.practice_set_id WHERE r.user_id=? AND r.status IN ('running','paused') ORDER BY id DESC LIMIT 5`).all(
        uid,
      );
    res.json({ ...totals, unfinished });
  });
  app.get(base + "/packages", (req, res) => {
    const filters = z
      .object({
        q: z.string().trim().max(200).default(""),
        subject: subjects.optional(),
        difficulty: difficulty.optional(),
        type: packageType.optional(),
        date: z.iso.date().optional(),
        completion: z.enum(["completed", "unfinished", "new"]).optional(),
        state: lifecycle.default("active"),
        before: id.optional(),
      })
      .parse(req.query);
    const uid = user(req);
    settleDue(uid);
    const rows = sql(`
      SELECT p.*,v.set_id FROM practice_packages p JOIN practice_versions v ON v.package_id=p.id
      JOIN practice_sets s ON s.id=v.set_id
      WHERE p.user_id=? AND p.state=? AND p.id<? AND v.version=(SELECT max(version) FROM practice_versions WHERE package_id=p.id)
      AND (? IS NULL OR v.date=?) AND (? IS NULL OR v.kind=?)
      AND EXISTS(SELECT 1 FROM questions q JOIN practice_question_details d ON d.question_id=q.id
        WHERE q.practice_set_id=v.set_id AND (? IS NULL OR d.subject_id=?) AND (? IS NULL OR d.difficulty=?)
        AND (instr(lower(s.title),lower(?))>0 OR instr(lower(d.topic),lower(?))>0))
      AND CASE ?
        WHEN 'completed' THEN EXISTS(SELECT 1 FROM practice_runs WHERE package_id=p.id AND status IN ('submitted','expired'))
        WHEN 'unfinished' THEN EXISTS(SELECT 1 FROM practice_runs WHERE package_id=p.id AND status IN ('running','paused'))
        WHEN 'new' THEN NOT EXISTS(SELECT 1 FROM practice_runs WHERE package_id=p.id)
        ELSE 1 END
      ORDER BY p.id DESC LIMIT 31`).all(
      uid,
      filters.state,
      filters.before ?? Number.MAX_SAFE_INTEGER,
      filters.date ?? null,
      filters.date ?? null,
      filters.type ?? null,
      filters.type ?? null,
      filters.subject ?? null,
      filters.subject ?? null,
      filters.difficulty ?? null,
      filters.difficulty ?? null,
      filters.q,
      filters.q,
      filters.completion ?? null,
    );
    res.json({
      packages: rows.slice(0, 30).map((pkg) => metadata(pkg, latest(pkg.id))),
      next: rows.length > 30 ? rows[29].id : null,
    });
  });
  app.get(base + "/packages/:package", (req, res) => {
    const uid = user(req);
    settleDue(uid);
    const pkg = packageById(uid, id.parse(req.params.package));
    res.json(metadata(pkg, latest(pkg.id)));
  });
  app.patch(base + "/packages/:package", (req, res) => {
    const pkg = packageById(user(req), id.parse(req.params.package));
    const { state, confirm } = z
      .strictObject({ state: lifecycle, confirm: z.literal(true) })
      .parse(req.body);
    if (pkg.state === "deleted" && state !== "deleted")
      fail(409, "Impor versi baru untuk mengaktifkan paket yang dihapus.");
    sql("UPDATE practice_packages SET state=? WHERE id=?").run(state, pkg.id);
    res.json({ state, confirmed: confirm });
  });
  app.put(base + "/packages/:package/tasks", (req, res) => {
    const uid = user(req);
    const pkg = packageById(uid, id.parse(req.params.package));
    const keys = [...new Set(taskIds.parse(req.body.taskIds))];
    transaction(db, () => {
      for (const key of keys)
        if (
          !sql(
            "SELECT 1 FROM learning_tasks WHERE id=? AND user_id=? AND deleted=0",
          ).get(key, uid)
        )
          fail(400, "Salah satu tugas tidak tersedia.");
      sql("DELETE FROM practice_task_links WHERE package_id=?").run(pkg.id);
      const insert = sql("INSERT INTO practice_task_links VALUES(?,?)");
      for (const key of keys) insert.run(pkg.id, key);
    });
    res.json({ taskIds: keys });
  });
  app.get(base + "/packages/:package/history", (req, res) => {
    const uid = user(req);
    const pkg = packageById(uid, id.parse(req.params.package));
    settleDue(uid);
    const before =
      id.optional().parse(req.query.before) ?? Number.MAX_SAFE_INTEGER;
    const rows = sql(
      "SELECT attempt_id FROM practice_runs WHERE user_id=? AND package_id=? AND attempt_id<? ORDER BY attempt_id DESC LIMIT 31",
    ).all(uid, pkg.id, before);
    res.json({
      attempts: rows
        .slice(0, 30)
        .map((r) => brief(readAttempt(uid, r.attempt_id))),
      next: rows.length > 30 ? rows[29].attempt_id : null,
    });
  });
  app.get(base + "/attempts/active", (req, res) => {
    const uid = user(req);
    settleDue(uid);
    const rows = sql(
      "SELECT attempt_id FROM practice_runs WHERE user_id=? AND status IN ('running','paused') ORDER BY attempt_id DESC LIMIT 30",
    ).all(uid);
    res.json({
      attempts: rows.map((r) => brief(readAttempt(uid, r.attempt_id))),
    });
  });
  app.post(base + "/packages/:package/attempts", (req, res) => {
    const uid = user(req);
    const pkg = packageById(uid, id.parse(req.params.package));
    const input = z
      .strictObject({
        mode,
        requestKey: z.uuid(),
        minutes: z.number().int().min(1).max(360).optional(),
      })
      .parse(req.body);
    settleDue(uid);
    const key = transaction(db, () => {
      const existing = sql(
        "SELECT attempt_id,package_id FROM practice_runs WHERE user_id=? AND request_key=?",
      ).get(uid, input.requestKey);
      if (existing) {
        if (existing.package_id !== pkg.id)
          fail(409, "Kunci permintaan sudah digunakan.");
        return existing.attempt_id;
      }
      const active = sql(
        "SELECT attempt_id FROM practice_runs WHERE user_id=? AND package_id=? AND status IN ('running','paused')",
      ).get(uid, pkg.id);
      if (active) return active.attempt_id;
      if (pkg.state !== "active") fail(409, "Paket harus aktif untuk memulai.");
      const version = latest(pkg.id),
        time = now();
      const attemptId = sql(
        "INSERT INTO practice_attempts(user_id,practice_set_id,started_at) VALUES(?,?,?)",
      ).run(uid, version.set_id, iso(time)).lastInsertRowid;
      const deadline =
        input.mode === "exam"
          ? time + (input.minutes ?? version.minutes) * 60000
          : null;
      sql(
        "INSERT INTO practice_runs(attempt_id,user_id,package_id,request_key,mode,status,deadline_ms,running_since_ms) VALUES(?,?,?,?,?,'running',?,?)",
      ).run(
        attemptId,
        uid,
        pkg.id,
        input.requestKey,
        input.mode,
        deadline,
        time,
      );
      sql(`INSERT INTO practice_responses(attempt_id,question_id,position)
        SELECT ?,d.question_id,d.position FROM practice_question_details d JOIN questions q ON q.id=d.question_id WHERE q.practice_set_id=?`).run(
        attemptId,
        version.set_id,
      );
      sql(
        "INSERT INTO practice_attempt_tasks SELECT ?,task_id FROM practice_task_links WHERE package_id=?",
      ).run(attemptId, pkg.id);
      return Number(attemptId);
    });
    res.json(brief(readAttempt(uid, key)));
  });
  app.get(base + "/attempts/:attempt", (req, res) => {
    const row = attempt(req);
    const questions = sql(
      "SELECT question_id id,position,answer_json IS NOT NULL answered,flagged,locked FROM practice_responses WHERE attempt_id=? ORDER BY position",
    ).all(row.attempt_id);
    res.json({
      ...brief(row),
      questions,
      currentQuestionId: row.focus_question_id,
    });
  });
  const questionRow = (row, key) => {
    const item =
      sql(`SELECT r.*,d.*,q.prompt,q.answer,q.explanation FROM practice_responses r
      JOIN practice_question_details d ON d.question_id=r.question_id JOIN questions q ON q.id=r.question_id
      WHERE r.attempt_id=? AND r.question_id=?`).get(row.attempt_id, key);
    if (!item) fail(404, "Soal tidak ditemukan.");
    return item;
  };
  app.get(base + "/attempts/:attempt/questions/:question", (req, res) => {
    const row = attempt(req);
    res.json(
      publicQuestion(
        row,
        questionRow(row, id.parse(req.params.question)),
        JSON.parse(row.passages),
      ),
    );
  });
  app.put(base + "/attempts/:attempt/focus", (req, res) => {
    const row = attempt(req);
    requireRunning(row);
    const { questionId } = z
      .strictObject({ questionId: id.nullable() })
      .parse(req.body);
    if (questionId !== null) questionRow(row, questionId);
    transaction(db, () => {
      const time = now();
      flushFocus(row, time);
      sql(
        "UPDATE practice_runs SET focus_question_id=coalesce(?,focus_question_id),focus_ms=? WHERE attempt_id=?",
      ).run(questionId, questionId === null ? null : time, row.attempt_id);
    });
    res.json({ ok: true });
  });
  app.put(base + "/attempts/:attempt/questions/:question", (req, res) => {
    const row = attempt(req);
    requireRunning(row);
    const item = questionRow(row, id.parse(req.params.question));
    const input = z
      .strictObject({
        answer: answerInput.optional(),
        flagged: z.boolean().optional(),
        revision: z.number().int().nonnegative(),
      })
      .parse(req.body);
    const answer =
      input.answer === undefined
        ? item.answer_json
        : JSON.stringify(answerValue(item, input.answer));
    const storedAnswer = answer === "null" ? null : answer;
    const flagged =
      input.flagged === undefined ? item.flagged : Number(input.flagged);
    if (storedAnswer !== item.answer_json || flagged !== item.flagged) {
      if (item.revision !== input.revision)
        fail(409, "Jawaban berubah di tab lain. Muat ulang soal.");
      if (item.locked && storedAnswer !== item.answer_json)
        fail(409, "Jawaban ini sudah dikunci.");
      sql(
        "UPDATE practice_responses SET answer_json=?,flagged=?,revision=revision+1 WHERE attempt_id=? AND question_id=?",
      ).run(storedAnswer, flagged, row.attempt_id, item.question_id);
    }
    res.json(
      publicQuestion(
        row,
        questionRow(row, item.question_id),
        JSON.parse(row.passages),
      ),
    );
  });
  app.post(
    base + "/attempts/:attempt/questions/:question/check",
    (req, res) => {
      const row = attempt(req);
      requireRunning(row);
      if (row.mode !== "learning")
        fail(409, "Pembahasan tersedia setelah ujian dikumpulkan.");
      const item = questionRow(row, id.parse(req.params.question));
      if (item.answer_json === null)
        fail(400, "Isi jawaban sebelum memeriksa.");
      const { revision } = z
        .strictObject({ revision: z.number().int().nonnegative() })
        .parse(req.body);
      if (!item.locked) {
        if (revision !== item.revision)
          fail(409, "Jawaban berubah di tab lain. Muat ulang soal.");
        sql(
          "UPDATE practice_responses SET locked=1,revision=revision+1 WHERE attempt_id=? AND question_id=?",
        ).run(row.attempt_id, item.question_id);
      }
      res.json(
        publicQuestion(
          row,
          questionRow(row, item.question_id),
          JSON.parse(row.passages),
        ),
      );
    },
  );
  app.post(base + "/attempts/:attempt/:action", (req, res, next) => {
    const action = req.params.action;
    if (!["pause", "resume", "submit"].includes(action)) return next();
    const row = attempt(req);
    if (action === "submit") {
      if (open(row)) {
        const time = now();
        const expired = row.deadline_ms !== null && time >= row.deadline_ms;
        transaction(db, () =>
          finalize(
            row,
            expired ? row.deadline_ms : time,
            expired ? "expired" : "submitted",
          ),
        );
      }
    } else {
      if (row.mode !== "learning" || !open(row))
        fail(409, "Aksi tidak tersedia untuk percobaan ini.");
      if (action === "pause" && row.status === "running")
        transaction(db, () => {
          const time = now(),
            elapsed = stopInterval(row, time);
          flushFocus(row, time);
          sql(
            "UPDATE practice_runs SET status='paused',elapsed_ms=?,running_since_ms=NULL,focus_ms=NULL WHERE attempt_id=?",
          ).run(elapsed, row.attempt_id);
        });
      if (action === "resume" && row.status === "paused")
        sql(
          "UPDATE practice_runs SET status='running',running_since_ms=? WHERE attempt_id=?",
        ).run(now(), row.attempt_id);
    }
    res.json(brief(readAttempt(user(req), row.attempt_id)));
  });
  const associatedTasks = (row) =>
    sql(`SELECT t.id,t.date,t.title,t.completed FROM practice_attempt_tasks l
    JOIN learning_tasks t ON t.id=l.task_id WHERE l.attempt_id=? AND t.user_id=? AND t.deleted=0 ORDER BY t.date,t.id`).all(
      row.attempt_id,
      row.user_id,
    );
  const durationRecord = (row) =>
    sql(
      "SELECT session_id FROM practice_duration_records WHERE attempt_id=?",
    ).get(row.attempt_id)?.session_id ?? null;
  app.get(base + "/attempts/:attempt/results", (req, res) => {
    const row = attempt(req);
    if (open(row)) fail(409, "Kumpulkan percobaan untuk melihat hasil.");
    const passages = JSON.parse(row.passages);
    const questions = responses(row.attempt_id).map((item) =>
      publicQuestion(row, item, passages),
    );
    const breakdown = (key) => {
      const groups = new Map();
      for (const item of questions) {
        const label = key(item);
        const group = groups.get(label) ?? {
          label,
          correct: 0,
          incorrect: 0,
          unanswered: 0,
          total: 0,
        };
        group.total++;
        group[
          item.isCorrect === null
            ? "unanswered"
            : item.isCorrect
              ? "correct"
              : "incorrect"
        ]++;
        groups.set(label, group);
      }
      return [...groups.values()];
    };
    res.json({
      ...brief(row),
      questions,
      subjects: breakdown((q) => q.subject),
      topics: breakdown((q) => q.subject + " · " + q.topic),
      tasks: associatedTasks(row),
      sessionId: durationRecord(row),
    });
  });
  app.post(base + "/attempts/:attempt/integrate", (req, res) => {
    const row = attempt(req);
    if (open(row)) fail(409, "Kumpulkan percobaan terlebih dahulu.");
    const input = z
      .strictObject({
        completeTaskIds: taskIds,
        recordDuration: z.boolean(),
        subject: subjects.optional(),
      })
      .parse(req.body);
    const sessionId = transaction(db, () => {
      const allowed = new Set(associatedTasks(row).map((task) => task.id));
      for (const key of input.completeTaskIds) {
        if (!allowed.has(key))
          fail(400, "Tugas tersebut tidak terkait dengan percobaan.");
        sql(
          "UPDATE learning_tasks SET completed=1,updated_at=? WHERE id=? AND user_id=? AND completed=0",
        ).run(iso(now()), key, row.user_id);
      }
      const existing = durationRecord(row);
      if (!input.recordDuration || existing) return existing;
      if (!row.elapsed_ms) fail(400, "Durasi latihan kosong.");
      const options = sql(
        "SELECT DISTINCT d.subject_id FROM practice_responses r JOIN practice_question_details d ON d.question_id=r.question_id WHERE r.attempt_id=? ORDER BY d.subject_id",
      )
        .all(row.attempt_id)
        .map((item) => item.subject_id);
      const subject = input.subject ?? options[0];
      if (!options.includes(subject)) fail(400, "Pilih subtes dari paket ini.");
      const hour = Number(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Jakarta",
          hour: "2-digit",
          hourCycle: "h23",
        }).format(new Date(row.started_at)),
      );
      const classification =
        hour < 11 ? "morning" : hour < 18 ? "afternoon" : "evening";
      const session =
        sql(`INSERT INTO study_sessions(user_id,subject_id,started_at,ended_at,duration_minutes,title,status,elapsed_ms,classification)
        VALUES(?,?,?,?,?,?,'finished',?,?)`).run(
          row.user_id,
          subject,
          row.started_at,
          row.completed_at,
          row.elapsed_ms / 60000,
          row.title,
          row.elapsed_ms,
          classification,
        );
      const key = Number(session.lastInsertRowid);
      const insert = sql(
        "INSERT INTO study_segments(session_id,started_at,ended_at) VALUES(?,?,?)",
      );
      for (const interval of sql(
        "SELECT start_ms,end_ms FROM practice_intervals WHERE attempt_id=? ORDER BY start_ms",
      ).all(row.attempt_id))
        insert.run(key, iso(interval.start_ms), iso(interval.end_ms));
      sql("INSERT INTO practice_duration_records VALUES(?,?)").run(
        row.attempt_id,
        key,
      );
      return key;
    });
    res.json({ sessionId, tasks: associatedTasks(row) });
  });
}
