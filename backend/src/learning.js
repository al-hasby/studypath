import { z } from "zod";
import { jakartaDate } from "./db.js";
import {
  addDays,
  monday,
  seedCurriculum,
  weeklySchedule,
} from "./curriculum.js";

const dateSchema = z.iso.date();
const subjectSchema = z.enum(["PK", "PM", "PBM", "PU", "LBI", "LBE", "PPU"]);
const taskSchema = z.object({
  date: dateSchema,
  subject_id: subjectSchema.nullable(),
  title: z.string().trim().min(1).max(200),
  minutes: z.number().int().min(1).max(1440),
  completed: z.boolean().optional(),
});
const sessionSchema = z.object({
  task_id: z.number().int().positive().nullable().optional(),
  subject_id: subjectSchema,
  title: z.string().trim().min(1).max(200),
  notes: z.string().max(4000).default(""),
  request_key: z.uuid(),
});
const classification = (time) => {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date(time)),
  );
  return hour < 11 ? "morning" : hour < 18 ? "afternoon" : "evening";
};
const fail = (status, message) => {
  const error = new Error(message);
  error.status = status;
  throw error;
};
function transaction(db, fn) {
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
export function durationByDate(db, userId, from, to) {
  const totals = {};
  const rows = db
    .prepare(
      `SELECT g.started_at,g.ended_at FROM study_segments g JOIN study_sessions s ON s.id=g.session_id WHERE s.user_id=? AND s.status='finished' AND g.ended_at>? AND g.started_at<?`,
    )
    .all(
      userId,
      new Date(from + "T00:00:00+07:00").toISOString(),
      new Date(addDays(to, 1) + "T00:00:00+07:00").toISOString(),
    );
  // Compare instants in JavaScript: stored timestamps are normalized to UTC.
  for (const row of rows) {
    let start = Math.max(
      Date.parse(row.started_at),
      Date.parse(from + "T00:00:00+07:00"),
    );
    const end = Math.min(
      Date.parse(row.ended_at),
      Date.parse(addDays(to, 1) + "T00:00:00+07:00"),
    );
    while (start < end) {
      const date = jakartaDate(new Date(start));
      const next = Date.parse(addDays(date, 1) + "T00:00:00+07:00");
      const stop = Math.min(end, next);
      totals[date] = (totals[date] || 0) + stop - start;
      start = stop;
    }
  }
  // Preserve Phase 01 records that predate timestamp segments.
  for (const row of db
    .prepare(
      `SELECT started_at,duration_minutes FROM study_sessions s WHERE user_id=? AND status='finished' AND NOT EXISTS(SELECT 1 FROM study_segments WHERE session_id=s.id)`,
    )
    .all(userId)) {
    const date = jakartaDate(new Date(row.started_at));
    if (date >= from && date <= to)
      totals[date] = (totals[date] || 0) + (row.duration_minutes || 0) * 60000;
  }
  return Object.entries(totals)
    .sort()
    .map(([date, milliseconds]) => ({ date, minutes: milliseconds / 60000 }));
}
export function mountLearning(app, db, now) {
  const seeded = new Set();
  app.use("/api", (req, _res, next) => {
    try {
      if (!seeded.has(req.session.user_id)) {
        seedCurriculum(db, req.session.user_id);
        seeded.add(req.session.user_id);
      }
      next();
    } catch (error) {
      next(error);
    }
  });
  const tasks = (user, from, to) =>
    db
      .prepare(
        `SELECT t.*,COALESCE((SELECT sum(duration_minutes) FROM study_sessions s WHERE s.task_id=t.id AND s.user_id=t.user_id AND s.status='finished'),0) actual_minutes FROM learning_tasks t WHERE user_id=? AND deleted=0 AND date BETWEEN ? AND ? ORDER BY date,id`,
      )
      .all(user, from, to);
  const ownedTask = (id, user) => {
    const task = db
      .prepare(
        "SELECT * FROM learning_tasks WHERE id=? AND user_id=? AND deleted=0",
      )
      .get(id, user);
    if (!task) fail(404, "Tugas tidak ditemukan.");
    return task;
  };
  const sessionView = (row) =>
    row
      ? {
          ...row,
          elapsed_ms:
            row.elapsed_ms +
            (row.status === "running"
              ? Math.max(0, now() - Date.parse(row.running_since))
              : 0),
          server_now: new Date(now()).toISOString(),
        }
      : null;
  app.get("/api/plans", (req, res) => {
    const from = dateSchema.parse(
      req.query.from || jakartaDate(new Date(now())),
    );
    const to = dateSchema.parse(req.query.to || from);
    if (to < from || Date.parse(to) - Date.parse(from) > 31 * 86400000)
      fail(400, "Rentang rencana maksimal 31 hari.");
    res.json({
      tasks: tasks(req.session.user_id, from, to),
      days: durationByDate(db, req.session.user_id, from, to),
      from,
      to,
    });
  });
  app.get("/api/roadmap", (req, res) => {
    const weeks = db
      .prepare(
        `SELECT w.*,count(t.id) total,COALESCE(sum(t.completed),0) completed FROM curriculum_weeks w LEFT JOIN learning_tasks t ON t.week_id=w.id AND t.user_id=? AND t.deleted=0 GROUP BY w.id ORDER BY w.id`,
      )
      .all(req.session.user_id);
    res.json({
      weeks,
      topics: db
        .prepare(
          "SELECT * FROM learning_tasks WHERE user_id=? AND deleted=0 AND week_id IS NOT NULL ORDER BY date,id",
        )
        .all(req.session.user_id),
    });
  });
  app.post("/api/tasks", (req, res) => {
    const v = taskSchema.parse(req.body);
    const result = db
      .prepare(
        "INSERT INTO learning_tasks(user_id,date,subject_id,title,minutes,completed,updated_at) VALUES(?,?,?,?,?,?,?)",
      )
      .run(
        req.session.user_id,
        v.date,
        v.subject_id,
        v.title,
        v.minutes,
        Number(v.completed || false),
        new Date(now()).toISOString(),
      );
    res
      .status(201)
      .json(ownedTask(Number(result.lastInsertRowid), req.session.user_id));
  });
  app.patch("/api/tasks/:id", (req, res) => {
    const old = ownedTask(Number(req.params.id), req.session.user_id);
    const v = taskSchema.partial().strict().parse(req.body);
    const value = { ...old, ...v };
    db.prepare(
      "UPDATE learning_tasks SET date=?,subject_id=?,title=?,minutes=?,completed=?,planning_basis=?,updated_at=? WHERE id=? AND user_id=?",
    ).run(
      value.date,
      value.subject_id,
      value.title,
      value.minutes,
      Number(value.completed),
      v.title !== undefined || v.subject_id !== undefined
        ? "manual"
        : old.planning_basis,
      new Date(now()).toISOString(),
      old.id,
      req.session.user_id,
    );
    res.json(ownedTask(old.id, req.session.user_id));
  });
  app.delete("/api/tasks/:id", (req, res) => {
    const t = ownedTask(Number(req.params.id), req.session.user_id);
    db.prepare(
      "UPDATE learning_tasks SET deleted=1,updated_at=? WHERE id=? AND user_id=?",
    ).run(new Date(now()).toISOString(), t.id, req.session.user_id);
    res.status(204).end();
  });
  app.patch("/api/settings", (req, res) => {
    const uid = req.session.user_id;
    const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
    const v = z
      .strictObject({
        daily_minutes: z.number().int().min(1).max(1440),
        main_time: time,
        package_time: time,
        target_program: z.string().trim().min(1).max(200),
        target_year: z.number().int().min(2027).max(2100),
        target_score: z.number().int().min(0).max(1000),
      })
      .partial()
      .parse(req.body);
    const old = db
      .prepare("SELECT * FROM user_settings WHERE user_id=?")
      .get(uid);
    const settings = {
      ...old,
      ...v,
      updated_at: new Date(now()).toISOString(),
    };
    db.prepare(
      "UPDATE user_settings SET daily_minutes=?,main_time=?,package_time=?,target_program=?,target_year=?,target_score=?,updated_at=? WHERE user_id=?",
    ).run(
      settings.daily_minutes,
      settings.main_time,
      settings.package_time,
      settings.target_program,
      settings.target_year,
      settings.target_score,
      settings.updated_at,
      uid,
    );
    res.json(settings);
  });
  app.get("/api/study-sessions/active", (req, res) =>
    res.json({
      session: sessionView(
        db
          .prepare(
            "SELECT * FROM study_sessions WHERE user_id=? AND status IN('running','paused')",
          )
          .get(req.session.user_id),
      ),
    }),
  );
  app.get("/api/study-sessions", (req, res) =>
    res.json({
      sessions: db
        .prepare(
          "SELECT * FROM study_sessions WHERE user_id=? AND status='finished' ORDER BY started_at DESC LIMIT 200",
        )
        .all(req.session.user_id),
    }),
  );
  const validateAssociation = (v, user) => {
    if (v.task_id) {
      const t = ownedTask(v.task_id, user);
      if (t.subject_id && t.subject_id !== v.subject_id)
        fail(400, "Subtes harus sesuai dengan tugas.");
    }
  };
  app.post("/api/study-sessions", (req, res) => {
    const v = sessionSchema.parse(req.body),
      user = req.session.user_id;
    const result = transaction(db, () => {
      const existing = db
        .prepare(
          "SELECT * FROM study_sessions WHERE user_id=? AND request_key=?",
        )
        .get(user, v.request_key);
      if (existing) return existing;
      if (
        db
          .prepare(
            "SELECT 1 FROM study_sessions WHERE user_id=? AND status IN('running','paused')",
          )
          .get(user)
      )
        fail(409, "Selesaikan atau buang sesi aktif terlebih dahulu.");
      validateAssociation(v, user);
      const time = new Date(now()).toISOString();
      const row = db
        .prepare(
          "INSERT INTO study_sessions(user_id,subject_id,task_id,title,notes,started_at,status,running_since,classification,request_key) VALUES(?,?,?,?,?,?,'running',?,?,?)",
        )
        .run(
          user,
          v.subject_id,
          v.task_id || null,
          v.title,
          v.notes,
          time,
          time,
          classification(time),
          v.request_key,
        );
      return db
        .prepare("SELECT * FROM study_sessions WHERE id=?")
        .get(row.lastInsertRowid);
    });
    res.status(201).json({ session: sessionView(result) });
  });
  app.post("/api/study-sessions/manual", (req, res) => {
    const v = sessionSchema
        .extend({
          started_at: z.iso.datetime({ offset: true }),
          minutes: z.number().int().min(1).max(1440),
          complete_task: z.boolean().default(false),
        })
        .parse(req.body),
      user = req.session.user_id;
    const start = Date.parse(v.started_at),
      end = start + v.minutes * 60000;
    if (start > now() || end > now())
      fail(400, "Sesi manual tidak boleh berada di masa depan.");
    const result = transaction(db, () => {
      const existing = db
        .prepare(
          "SELECT * FROM study_sessions WHERE user_id=? AND request_key=?",
        )
        .get(user, v.request_key);
      if (existing) return existing;
      validateAssociation(v, user);
      const a = new Date(start).toISOString(),
        b = new Date(end).toISOString();
      const row = db
        .prepare(
          "INSERT INTO study_sessions(user_id,subject_id,task_id,title,notes,started_at,ended_at,duration_minutes,elapsed_ms,status,classification,request_key) VALUES(?,?,?,?,?,?,?,?,?,'finished',?,?)",
        )
        .run(
          user,
          v.subject_id,
          v.task_id || null,
          v.title,
          v.notes,
          a,
          b,
          v.minutes,
          v.minutes * 60000,
          classification(a),
          v.request_key,
        );
      db.prepare(
        "INSERT INTO study_segments(session_id,started_at,ended_at) VALUES(?,?,?)",
      ).run(row.lastInsertRowid, a, b);
      if (v.complete_task && v.task_id)
        db.prepare(
          "UPDATE learning_tasks SET completed=1,updated_at=? WHERE id=? AND user_id=?",
        ).run(new Date(now()).toISOString(), v.task_id, user);
      return db
        .prepare("SELECT * FROM study_sessions WHERE id=?")
        .get(row.lastInsertRowid);
    });
    res.status(201).json({ session: result });
  });
  app.post("/api/study-sessions/:id/:action", (req, res) => {
    const action = z
      .enum(["pause", "resume", "finish", "discard"])
      .parse(req.params.action);
    const v = z
      .object({
        notes: z.string().max(4000).optional(),
        complete_task: z.boolean().default(false),
      })
      .parse(req.body);
    const result = transaction(db, () => {
      const s = db
        .prepare("SELECT * FROM study_sessions WHERE id=? AND user_id=?")
        .get(Number(req.params.id), req.session.user_id);
      if (!s) fail(404, "Sesi tidak ditemukan.");
      if (s.status === "finished" && action === "finish") return s;
      if (s.status === "discarded" && action === "discard") return s;
      if (!["running", "paused"].includes(s.status))
        fail(409, "Sesi sudah berakhir.");
      if (
        (action === "pause" && s.status === "paused") ||
        (action === "resume" && s.status === "running")
      )
        return s;
      const time = new Date(now()).toISOString();
      let elapsed = s.elapsed_ms;
      if (s.status === "running") {
        if (now() < Date.parse(s.running_since))
          fail(409, "Waktu server tidak konsisten.");
        elapsed += now() - Date.parse(s.running_since);
        db.prepare(
          "INSERT INTO study_segments(session_id,started_at,ended_at) VALUES(?,?,?)",
        ).run(s.id, s.running_since, time);
      }
      const status = {
        pause: "paused",
        resume: "running",
        finish: "finished",
        discard: "discarded",
      }[action];
      db.prepare(
        "UPDATE study_sessions SET status=?,elapsed_ms=?,running_since=?,ended_at=?,duration_minutes=?,notes=? WHERE id=? AND user_id=?",
      ).run(
        status,
        elapsed,
        status === "running" ? time : null,
        ["finished", "discarded"].includes(status) ? time : null,
        status === "finished" ? elapsed / 60000 : null,
        v.notes ?? s.notes,
        s.id,
        req.session.user_id,
      );
      if (action === "finish" && v.complete_task && s.task_id)
        db.prepare(
          "UPDATE learning_tasks SET completed=1,updated_at=? WHERE id=? AND user_id=? AND deleted=0",
        ).run(time, s.task_id, req.session.user_id);
      return db.prepare("SELECT * FROM study_sessions WHERE id=?").get(s.id);
    });
    res.json({ session: sessionView(result) });
  });
  app.get("/api/durations", (req, res) => {
    const from = dateSchema.parse(
      req.query.from || monday(jakartaDate(new Date(now()))),
    );
    const to = dateSchema.parse(req.query.to || addDays(from, 6));
    if (to < from || Date.parse(to) - Date.parse(from) > 366 * 86400000)
      fail(400, "Rentang durasi maksimal satu tahun.");
    res.json({ days: durationByDate(db, req.session.user_id, from, to) });
  });
  app.get("/api/dashboard", (req, res) => {
    const user = req.session.user_id,
      date = jakartaDate(new Date(now())),
      from = monday(date),
      to = addDays(from, 6);
    const plan = tasks(user, date, date),
      duration = durationByDate(db, user, from, to);
    res.json({
      date,
      tasks: plan,
      planned_minutes: plan.reduce((n, t) => n + t.minutes, 0),
      actual_minutes: duration.find((d) => d.date === date)?.minutes || 0,
      completed: plan.filter((t) => t.completed).length,
      days: Array.from({ length: 7 }, (_, i) => {
        const day = addDays(from, i);
        return {
          date: day,
          minutes: duration.find((d) => d.date === day)?.minutes || 0,
        };
      }),
      upcoming: db
        .prepare(
          "SELECT * FROM learning_tasks WHERE user_id=? AND deleted=0 AND completed=0 AND date>? ORDER BY date,id LIMIT 6",
        )
        .all(user, date),
      reviews: db
        .prepare(
          "SELECT r.*,t.title FROM review_items r LEFT JOIN curriculum_topics t ON t.id=r.topic_id WHERE r.user_id=? AND r.completed_at IS NULL AND r.due_on<=? ORDER BY r.due_on LIMIT 20",
        )
        .all(user, date),
      active: sessionView(
        db
          .prepare(
            "SELECT * FROM study_sessions WHERE user_id=? AND status IN('running','paused')",
          )
          .get(user),
      ),
      weekly_schedule: weeklySchedule,
    });
  });
}
