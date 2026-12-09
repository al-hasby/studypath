import express from "express";
import { z } from "zod";
import {
  hashPassword,
  verifyPassword,
  randomToken,
  hashToken,
} from "./auth.js";
import { jakartaDate } from "./db.js";
import { mountLearning } from "./learning.js";
import { mountPractice } from "./practice.js";
import { mountStudyTools } from "./study-tools.js";
import { mountAiPractice } from "./ai-practice.js";

export async function createApp(
  db,
  {
    origin = process.env.APP_ORIGIN || "http://localhost:5173",
    secure = process.env.COOKIE_SECURE === "true",
    sessionDays = Number(process.env.SESSION_DAYS || 7),
    now = () => Date.now(),
    aiEnv = process.env,
    aiFetch = fetch,
  } = {},
) {
  if (!Number.isInteger(sessionDays) || sessionDays < 1 || sessionDays > 30)
    throw new Error("SESSION_DAYS must be 1–30");
  if (
    process.env.NODE_ENV === "production" &&
    (!secure || !origin.startsWith("https://"))
  )
    throw new Error(
      "Production requires HTTPS APP_ORIGIN and COOKIE_SECURE=true",
    );
  const app = express();
  app.disable("x-powered-by");
  const dummyHash = await hashPassword(randomToken());
  const limits = new Map();
  app.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
    });
    next();
  });
  const json = express.json({ limit: "16kb" });
  const parsePracticeImport = express.json({ limit: "768kb", inflate: false });
  const isPracticeImport = (req) =>
    req.method === "POST" &&
    /^\/api\/practice\/import\/(preview|commit)\/?$/i.test(req.path);
  app.use((req, res, next) =>
    isPracticeImport(req) ? next() : json(req, res, next),
  );
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/api",
  };
  app.use("/api", (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    if (req.get("origin") !== origin)
      return res.status(403).json({ error: "Origin tidak diizinkan." });
    if (!req.is("application/json"))
      return res.status(415).json({ error: "Gunakan application/json." });
    next();
  });
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.post("/api/auth/login", async (req, res, next) => {
    const key = req.ip;
    const time = now();
    for (const [ip, entry] of limits)
      if (entry.until <= time) limits.delete(ip);
    const entry = limits.get(key) || { count: 0, until: time + 15 * 60_000 };
    if (entry.count >= 5 || (!limits.has(key) && limits.size >= 1000)) {
      res.set("Retry-After", String(Math.ceil((entry.until - time) / 1000)));
      return res
        .status(429)
        .json({ error: "Terlalu banyak percobaan. Coba lagi nanti." });
    }
    entry.count++;
    limits.set(key, entry);
    const parsed = z
      .object({
        username: z.string().min(3).max(64),
        password: z.string().min(1).max(128),
      })
      .safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ error: "Username dan password wajib diisi." });
    try {
      const user = db
        .prepare("SELECT * FROM users WHERE username=?")
        .get(parsed.data.username);
      const valid = await verifyPassword(
        parsed.data.password,
        user?.password_hash || dummyHash,
      );
      if (!user || !valid)
        return res.status(401).json({ error: "Username atau password salah." });
      const token = randomToken(),
        csrf = randomToken(),
        created = new Date(time).toISOString(),
        expires = new Date(time + sessionDays * 86400_000).toISOString();
      db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(created);
      db.prepare(
        "INSERT INTO sessions(user_id,token_hash,csrf_token,expires_at,created_at) VALUES(?,?,?,?,?)",
      ).run(user.id, hashToken(token), csrf, expires, created);
      limits.delete(key);
      res.cookie("studypath_session", token, {
        ...cookieOptions,
        maxAge: sessionDays * 86400_000,
      });
      res.json({ user: { username: user.username }, csrfToken: csrf });
    } catch (error) {
      next(error);
    }
  });
  app.use("/api", (req, res, next) => {
    const token = req.headers.cookie
      ?.split(";")
      .map((v) => v.trim())
      .find((v) => v.startsWith("studypath_session="))
      ?.slice("studypath_session=".length);
    if (!token || !/^[a-f0-9]{64}$/.test(token))
      return res.status(401).json({ error: "Silakan masuk." });
    const session = db
      .prepare(
        "SELECT sessions.*,users.username FROM sessions JOIN users ON users.id=user_id WHERE token_hash=? AND expires_at>?",
      )
      .get(hashToken(token), new Date(now()).toISOString());
    if (!session)
      return res
        .status(401)
        .json({ error: "Sesi berakhir. Silakan masuk kembali." });
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.get("x-csrf-token") !== session.csrf_token
    )
      return res.status(403).json({ error: "Token keamanan tidak valid." });
    req.session = session;
    next();
  });
  app.get("/api/auth/session", (req, res) =>
    res.json({
      user: { username: req.session.username },
      csrfToken: req.session.csrf_token,
    }),
  );
  app.post("/api/auth/logout", (req, res) => {
    db.prepare("DELETE FROM sessions WHERE id=?").run(req.session.id);
    res.clearCookie("studypath_session", cookieOptions);
    res.status(204).end();
  });
  app.get("/api/foundation", (req, res) =>
    res.json({
      settings: db
        .prepare("SELECT * FROM user_settings WHERE user_id=?")
        .get(req.session.user_id),
      subjects: db
        .prepare("SELECT * FROM subjects ORDER BY allocation DESC,id")
        .all(),
      schedule: db
        .prepare(
          "SELECT weekday,subject_id,title FROM study_plans WHERE user_id=? ORDER BY weekday,id",
        )
        .all(req.session.user_id),
      academicDate: jakartaDate(new Date(now())),
    }),
  );
  mountLearning(app, db, now);
  app.use((req, res, next) =>
    isPracticeImport(req) ? parsePracticeImport(req, res, next) : next(),
  );
  mountPractice(app, db, now);
  mountStudyTools(app, db, now);
  mountAiPractice(app, now, aiEnv, aiFetch);
  app.use((_req, res) =>
    res.status(404).json({ error: "Endpoint tidak ditemukan." }),
  );
  app.use((error, _req, res, _next) => {
    const status =
      error instanceof z.ZodError
        ? 400
        : error.status ||
          (error.type === "entity.parse.failed"
            ? 400
            : error.type === "entity.too.large"
              ? 413
              : 500);
    if (status === 500) console.error("Request failed:", error.message);
    res.status(status).json({
      error:
        status === 500
          ? "Terjadi kesalahan server."
          : error.status && !error.type
            ? error.message
            : "Permintaan tidak valid.",
    });
  });
  return app;
}
