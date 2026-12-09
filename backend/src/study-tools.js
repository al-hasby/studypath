import { z } from "zod";
import { jakartaDate } from "./db.js";
import { addDays } from "./curriculum.js";
import { durationByDate } from "./learning.js";
import { subjects } from "./practice-import.js";

const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const title = z.string().trim().min(1).max(200);
const body = z.string().trim().max(8000);
const category = z.enum(["E01", "E02", "E03", "E04", "E05", "E06", "E07"]);
const intervals = [1, 3, 7, 14, 30];
const tryoutInput = z.strictObject({
  title,
  date: z.iso.date(),
  scores: z.record(subjects, z.number().min(0).max(1000)),
  overallScore: z.number().min(0).max(1000).nullable().default(null),
});
const noteInput = z.strictObject({ title, body, subject: subjects.nullable() });
const errorInput = z.strictObject({
  description: body.min(1),
  category,
  subject: subjects.optional(),
  source: z.strictObject({ attemptId: id, questionId: id }).optional(),
});
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function transact(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function mountStudyTools(app, db, now) {
  const user = (req) => req.session.user_id;
  const timestamp = () => new Date(now()).toISOString();
  const today = () => jakartaDate(new Date(now()));
  function owned(table, key, uid) {
    const row = db
      .prepare("SELECT * FROM " + table + " WHERE id=? AND user_id=?")
      .get(key, uid);
    if (!row) fail(404, "Catatan tidak ditemukan.");
    return row;
  }
  function tryouts(uid, from, to, before = Number.MAX_SAFE_INTEGER) {
    const rows = db
      .prepare(
        `SELECT t.id,t.title,t.taken_on date,t.overall_score overallScore,
      (SELECT json_group_object(subject_id,score) FROM tryout_scores WHERE tryout_id=t.id) scores
      FROM tryouts t WHERE t.user_id=? AND t.id<? AND t.taken_on BETWEEN ? AND ?
      ORDER BY t.id DESC LIMIT 201`,
      )
      .all(uid, before, from, to);
    return {
      items: rows
        .slice(0, 200)
        .map((row) => ({ ...row, scores: JSON.parse(row.scores ?? "{}") })),
      next: rows.length > 200 ? rows[199].id : null,
    };
  }
  app.get("/api/tryouts", (req, res) =>
    res.json(
      tryouts(
        user(req),
        "0000-01-01",
        "9999-12-31",
        id.optional().parse(req.query.before),
      ),
    ),
  );
  for (const method of ["post", "put"]) {
    app[method](
      "/api/tryouts" + (method === "put" ? "/:id" : ""),
      (req, res) => {
        const v = tryoutInput.parse(req.body),
          uid = user(req);
        if (v.date > today())
          fail(400, "Tanggal tryout tidak boleh di masa depan.");
        const key = transact(db, () => {
          if (method === "post") {
            const key = db
              .prepare(
                "INSERT INTO tryouts(user_id,title,taken_on,overall_score,created_at) VALUES(?,?,?,?,?)",
              )
              .run(
                uid,
                v.title,
                v.date,
                v.overallScore,
                timestamp(),
              ).lastInsertRowid;
            saveScores(key, v.scores);
            return Number(key);
          }
          const key = owned("tryouts", id.parse(req.params.id), uid).id;
          db.prepare(
            "UPDATE tryouts SET title=?,taken_on=?,overall_score=? WHERE id=? AND user_id=?",
          ).run(v.title, v.date, v.overallScore, key, uid);
          saveScores(key, v.scores);
          return key;
        });
        res.status(method === "post" ? 201 : 200).json({ id: key });
      },
    );
  }
  function saveScores(key, scores) {
    const set =
      db.prepare(`INSERT INTO tryout_scores(tryout_id,subject_id,score) VALUES(?,?,?)
      ON CONFLICT(tryout_id,subject_id) DO UPDATE SET score=excluded.score`);
    for (const [subject, score] of Object.entries(scores))
      set.run(key, subject, score);
  }
  function remove(table, req, res) {
    const uid = user(req),
      key = id.parse(req.params.id);
    owned(table, key, uid);
    db.prepare("DELETE FROM " + table + " WHERE id=? AND user_id=?").run(
      key,
      uid,
    );
    res.status(204).end();
  }
  app.delete("/api/tryouts/:id", (req, res) => remove("tryouts", req, res));
  app.get("/api/notes", (req, res) => {
    const filter = z
      .object({
        subject: subjects.optional(),
        q: z.string().trim().max(200).default(""),
        before: id.optional(),
      })
      .parse(req.query);
    const rows = db
      .prepare(
        `SELECT id,subject_id subject,title,body,updated_at FROM notes WHERE user_id=? AND id<?
      AND (? IS NULL OR subject_id=?) AND (instr(lower(title),lower(?)) OR instr(lower(body),lower(?)))
      ORDER BY id DESC LIMIT 51`,
      )
      .all(
        user(req),
        filter.before ?? Number.MAX_SAFE_INTEGER,
        filter.subject ?? null,
        filter.subject ?? null,
        filter.q,
        filter.q,
      );
    res.json({
      items: rows.slice(0, 50),
      next: rows.length > 50 ? rows[49].id : null,
    });
  });
  app.post("/api/notes", (req, res) => {
    const v = noteInput.parse(req.body),
      stamp = timestamp();
    const row = db
      .prepare(
        "INSERT INTO notes(user_id,subject_id,title,body,created_at,updated_at) VALUES(?,?,?,?,?,?)",
      )
      .run(user(req), v.subject, v.title, v.body, stamp, stamp);
    res.status(201).json({ id: Number(row.lastInsertRowid) });
  });
  app.put("/api/notes/:id", (req, res) => {
    const v = noteInput.parse(req.body),
      uid = user(req),
      key = owned("notes", id.parse(req.params.id), uid).id;
    db.prepare(
      "UPDATE notes SET subject_id=?,title=?,body=?,updated_at=? WHERE id=? AND user_id=?",
    ).run(v.subject, v.title, v.body, timestamp(), key, uid);
    res.json({ id: key });
  });
  app.delete("/api/notes/:id", (req, res) => remove("notes", req, res));

  app.get("/api/errors", (req, res) => {
    const before =
      id.optional().parse(req.query.before) ?? Number.MAX_SAFE_INTEGER;
    const rows = db
      .prepare(
        `SELECT e.id,e.subject_id subject,e.question_id questionId,e.description,e.created_at,e.resolved_at,
      d.category,d.attempt_id attemptId,q.topic,r.id reviewId,r.due_on due,r.completed_at
      FROM error_logs e LEFT JOIN error_log_details d ON d.error_id=e.id
      LEFT JOIN practice_question_details q ON q.question_id=e.question_id
      LEFT JOIN review_items r ON r.id=(SELECT min(id) FROM review_items WHERE error_log_id=e.id AND user_id=e.user_id)
      WHERE e.user_id=? AND e.id<? ORDER BY e.id DESC LIMIT 51`,
      )
      .all(user(req), before);
    res.json({
      items: rows.slice(0, 50),
      next: rows.length > 50 ? rows[49].id : null,
    });
  });
  app.post("/api/errors", (req, res) => {
    const v = errorInput.parse(req.body),
      uid = user(req);
    const result = transact(db, () => {
      let subject = v.subject,
        question = null,
        attempt = null;
      if (v.source) {
        ({ questionId: question, attemptId: attempt } = v.source);
        const row = db
          .prepare(
            `SELECT d.subject_id,p.is_correct,p.id answer_id FROM practice_runs r
          JOIN practice_responses x ON x.attempt_id=r.attempt_id AND x.question_id=?
          JOIN practice_question_details d ON d.question_id=x.question_id
          LEFT JOIN practice_answers p ON p.attempt_id=r.attempt_id AND p.question_id=x.question_id
          WHERE r.attempt_id=? AND r.user_id=? AND r.status IN ('submitted','expired')`,
          )
          .get(question, attempt, uid);
        if (!row) fail(404, "Soal dari hasil latihan tidak ditemukan.");
        if (row.is_correct === 1)
          fail(400, "Pilih soal keliru atau belum dijawab.");
        subject = row.subject_id;
        const existing = db
          .prepare(
            `SELECT e.id FROM error_logs e JOIN error_log_details d ON d.error_id=e.id
          WHERE e.user_id=? AND d.attempt_id=? AND e.question_id=?`,
          )
          .get(uid, attempt, question);
        if (existing) return { id: existing.id, created: false };
      }
      if (!subject) fail(400, "Pilih subtes.");
      const stamp = timestamp();
      const key = db
        .prepare(
          "INSERT INTO error_logs(user_id,question_id,subject_id,description,created_at) VALUES(?,?,?,?,?)",
        )
        .run(uid, question, subject, v.description, stamp).lastInsertRowid;
      db.prepare("INSERT INTO error_log_details VALUES(?,?,?)").run(
        key,
        v.category,
        attempt,
      );
      const review = db
        .prepare(
          "INSERT INTO review_items(user_id,error_log_id,due_on,created_at) VALUES(?,?,?,?)",
        )
        .run(uid, key, addDays(today(), intervals[0]), stamp).lastInsertRowid;
      db.prepare("INSERT INTO review_schedule VALUES(?,0)").run(review);
      return { id: Number(key), created: true };
    });
    res.status(result.created ? 201 : 200).json(result);
  });
  app.put("/api/errors/:id", (req, res) => {
    const v = errorInput.omit({ source: true }).parse(req.body),
      uid = user(req);
    const row = owned("error_logs", id.parse(req.params.id), uid);
    transact(db, () => {
      db.prepare(
        "UPDATE error_logs SET description=?,subject_id=? WHERE id=? AND user_id=?",
      ).run(
        v.description,
        row.question_id ? row.subject_id : (v.subject ?? row.subject_id),
        row.id,
        uid,
      );
      db.prepare(
        `INSERT INTO error_log_details(error_id,category) VALUES(?,?)
        ON CONFLICT(error_id) DO UPDATE SET category=excluded.category`,
      ).run(row.id, v.category);
    });
    res.json({ id: row.id });
  });
  app.delete("/api/errors/:id", (req, res) => {
    const uid = user(req),
      row = owned("error_logs", id.parse(req.params.id), uid);
    transact(db, () => {
      db.prepare(
        "DELETE FROM review_items WHERE user_id=? AND error_log_id=?",
      ).run(uid, row.id);
      db.prepare("DELETE FROM error_logs WHERE id=? AND user_id=?").run(
        row.id,
        uid,
      );
    });
    res.status(204).end();
  });
  app.get("/api/reviews", (req, res) => {
    const show = z
      .enum(["due", "upcoming", "done"])
      .default("due")
      .parse(req.query.show);
    const date = today();
    const rows = db
      .prepare(
        `SELECT r.id,r.due_on due,r.completed_at,e.id errorId,e.subject_id subject,e.description,
      d.category,d.attempt_id attemptId,e.question_id questionId,c.title topic,coalesce(s.step,0) step
      FROM review_items r LEFT JOIN review_schedule s ON s.review_id=r.id
      LEFT JOIN curriculum_topics c ON c.id=r.topic_id LEFT JOIN error_logs e ON e.id=r.error_log_id AND e.user_id=r.user_id
      LEFT JOIN error_log_details d ON d.error_id=e.id WHERE r.user_id=?
      AND CASE ? WHEN 'done' THEN r.completed_at IS NOT NULL WHEN 'upcoming' THEN r.completed_at IS NULL AND r.due_on>?
      ELSE r.completed_at IS NULL AND r.due_on<=? END ORDER BY r.due_on,r.id LIMIT 100`,
      )
      .all(user(req), show, date, date);
    res.json({
      items: rows.map((row) => ({ ...row, interval: intervals[row.step] })),
      date,
    });
  });
  app.post("/api/reviews/:id/complete", (req, res) => {
    const { step } = z
      .strictObject({ step: z.number().int().min(0).max(4) })
      .parse(req.body);
    const uid = user(req),
      key = id.parse(req.params.id);
    const result = transact(db, () => {
      const row = owned("review_items", key, uid);
      const current =
        db
          .prepare("SELECT step FROM review_schedule WHERE review_id=?")
          .get(key)?.step ?? 0;
      if (row.completed_at || step < current)
        return { step: current, due: row.due_on, complete: !!row.completed_at };
      if (step !== current || row.due_on > today())
        fail(409, "Tinjauan belum jatuh tempo.");
      if (current === intervals.length - 1) {
        db.prepare("UPDATE review_items SET completed_at=? WHERE id=?").run(
          timestamp(),
          key,
        );
        if (row.error_log_id)
          db.prepare(
            "UPDATE error_logs SET resolved_at=? WHERE id=? AND user_id=?",
          ).run(timestamp(), row.error_log_id, uid);
        return { step: current, due: row.due_on, complete: true };
      }
      const due = addDays(today(), intervals[current + 1]);
      db.prepare(
        "INSERT INTO review_schedule VALUES(?,?) ON CONFLICT(review_id) DO UPDATE SET step=excluded.step",
      ).run(key, current + 1);
      db.prepare("UPDATE review_items SET due_on=? WHERE id=?").run(due, key);
      return { step: current + 1, due, complete: false };
    });
    res.json(result);
  });
  app.get("/api/analytics", (req, res) => {
    const days = z.coerce
      .number()
      .int()
      .min(1)
      .max(366)
      .default(30)
      .parse(req.query.days);
    const uid = user(req),
      to = today(),
      from = addDays(to, 1 - days);
    const fromUtc = new Date(from + "T00:00:00+07:00").toISOString();
    const toUtc = new Date(addDays(to, 1) + "T00:00:00+07:00").toISOString();
    const practice = db
      .prepare(
        `SELECT count(*) attempts,coalesce(sum(r.correct),0) correct,
      coalesce(sum(r.incorrect),0) incorrect,coalesce(sum(r.unanswered),0) unanswered
      FROM practice_runs r JOIN practice_attempts a ON a.id=r.attempt_id
      WHERE r.user_id=? AND r.status IN('submitted','expired') AND a.completed_at>=? AND a.completed_at<?`,
      )
      .get(uid, fromUtc, toUtc);
    const performance = db
      .prepare(
        `SELECT d.subject_id subject,count(*) total,coalesce(sum(p.is_correct),0) correct,
      count(p.id)-coalesce(sum(p.is_correct),0) incorrect,count(*)-count(p.id) unanswered
      FROM practice_runs r JOIN practice_attempts a ON a.id=r.attempt_id
      JOIN practice_responses x ON x.attempt_id=r.attempt_id JOIN practice_question_details d ON d.question_id=x.question_id
      LEFT JOIN practice_answers p ON p.attempt_id=x.attempt_id AND p.question_id=x.question_id
      WHERE r.user_id=? AND r.status IN('submitted','expired') AND a.completed_at>=? AND a.completed_at<?
      GROUP BY d.subject_id ORDER BY d.subject_id`,
      )
      .all(uid, fromUtc, toUtc);
    const study = durationByDate(db, uid, from, to);
    res.json({
      from,
      to,
      study,
      minutes: study.reduce((total, day) => total + day.minutes, 0),
      practice,
      performance,
      tryouts: tryouts(uid, from, to).items,
      target: db
        .prepare(
          "SELECT target_score, baseline_score, baseline_date FROM user_settings WHERE user_id=?",
        )
        .get(uid),
    });
  });
}
