import {
  randomBytes,
  scrypt as derive,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
const scrypt = promisify(derive);
export const randomToken = () => randomBytes(32).toString("hex");
export const hashToken = (token) =>
  createHash("sha256").update(token).digest("hex");
export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await scrypt(password, salt, 64)).toString("hex")}`;
}
export async function verifyPassword(password, stored) {
  const [salt, digest] = stored.split(":");
  const actual = await scrypt(password, salt, 64);
  const expected = Buffer.from(digest, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
export async function createAccount(db, username, password) {
  if (!/^[a-zA-Z0-9_.-]{3,64}$/.test(username))
    throw new Error(
      "Username must be 3–64 letters, numbers, dots, hyphens or underscores.",
    );
  if (password.length < 12 || password.length > 128)
    throw new Error("Password must be 12–128 characters.");
  const passwordHash = await hashPassword(password);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "INSERT INTO users(id,username,password_hash) VALUES(1,?,?)",
    ).run(username, passwordHash);
    db.prepare("INSERT INTO user_settings VALUES(1,?,?,?,?,?,?,?,?,?,?)").run(
      "S1 Statistika Universitas Padjadjaran",
      2027,
      700,
      105,
      "19:30",
      "06:00",
      "Asia/Jakarta",
      526,
      "2026-09-02",
      new Date().toISOString(),
    );
    const schedule = [
      [1, "PK"],
      [1, "PBM"],
      [2, "PM"],
      [2, "LBI"],
      [3, "PBM"],
      [3, "PU"],
      [4, "PK"],
      [4, "LBE"],
      [5, "PM"],
      [5, "PPU"],
      [6, "PK"],
      [6, "PM"],
      [6, "LBI"],
      [0, null],
    ];
    const insert = db.prepare(
      "INSERT INTO study_plans(user_id,weekday,subject_id,title) VALUES(1,?,?,?)",
    );
    schedule.forEach(([day, subject]) =>
      insert.run(day, subject, subject || "Mini tryout dan evaluasi"),
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
