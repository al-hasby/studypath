import { createHash } from "node:crypto";
import { z } from "zod";

export const subjects = z.enum(["PU", "PPU", "PBM", "PK", "LBI", "LBE", "PM"]);
export const difficulty = z.enum(["easy", "medium", "hard"]);
export const packageType = z.enum(["daily", "topic", "mixed", "mini_tryout"]);
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/);
const content = (max) => z.string().trim().min(1).max(max);
const option = z.strictObject({ id, text: content(3000) });
const common = {
  externalId: id,
  subject: subjects,
  topic: content(160),
  difficulty,
  prompt: content(16000),
  explanation: content(16000),
  passageId: id.optional(),
  estimatedSeconds: z.number().int().min(1).max(3600).optional(),
};
const question = z.discriminatedUnion("type", [
  z.strictObject({
    ...common,
    type: z.literal("single_choice"),
    options: z.array(option).min(2).max(8),
    correctAnswer: id,
  }),
  z.strictObject({
    ...common,
    type: z.literal("multiple_choice"),
    options: z.array(option).min(2).max(8),
    correctAnswer: z.array(id).min(2).max(8),
  }),
  z.strictObject({
    ...common,
    type: z.literal("short_answer"),
    acceptedAnswers: z.array(content(200)).min(1).max(20),
  }),
  z.strictObject({
    ...common,
    type: z.literal("numeric"),
    acceptedAnswers: z.array(content(100)).min(1).max(20),
  }),
]);
const packageSchema = z
  .strictObject({
    schemaVersion: z.literal(1, {
      error: "Versi skema tidak didukung. Gunakan 1.",
    }),
    externalId: id,
    title: content(200),
    description: z.string().trim().max(4000).default(""),
    type: packageType,
    date: z.iso.date(),
    estimatedMinutes: z.number().int().min(1).max(360),
    passages: z
      .array(
        z.strictObject({
          id,
          title: content(200).optional(),
          content: content(32000),
        }),
      )
      .max(40)
      .default([]),
    questions: z.array(question).min(1).max(100),
  })
  .superRefine((value, ctx) => {
    function issue(path, message) {
      ctx.addIssue({ code: "custom", path, message });
    }
    const passageIds = new Set();
    value.passages.forEach((item, index) => {
      if (passageIds.has(item.id))
        issue(["passages", index, "id"], "ID bacaan berulang.");
      passageIds.add(item.id);
    });
    const questionIds = new Set();
    value.questions.forEach((q, index) => {
      const path = ["questions", index];
      if (questionIds.has(q.externalId))
        issue([...path, "externalId"], "ID soal berulang.");
      questionIds.add(q.externalId);
      if (q.passageId && !passageIds.has(q.passageId))
        issue([...path, "passageId"], "ID bacaan tidak ditemukan.");
      if (q.options) {
        const ids = new Set(q.options.map((o) => o.id));
        if (ids.size !== q.options.length)
          issue([...path, "options"], "ID pilihan harus unik.");
        if (
          new Set(q.options.map((o) => normalizeShort(o.text))).size !==
          q.options.length
        )
          issue([...path, "options"], "Teks pilihan harus berbeda.");
        const keys = Array.isArray(q.correctAnswer)
          ? q.correctAnswer
          : [q.correctAnswer];
        if (
          new Set(keys).size !== keys.length ||
          keys.some((key) => !ids.has(key))
        )
          issue(
            [...path, "correctAnswer"],
            "Kunci harus memakai ID pilihan yang ada, tanpa pengulangan.",
          );
      } else {
        const normalize =
          q.type === "numeric" ? normalizeNumeric : normalizeShort;
        const values = q.acceptedAnswers.map(normalize);
        if (values.some((x) => !x) || new Set(values).size !== values.length)
          issue(
            [...path, "acceptedAnswers"],
            "Gunakan jawaban valid yang berbeda setelah normalisasi.",
          );
      }
    });
  });

export const normalizeShort = (value) =>
  value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
export function normalizeNumeric(value) {
  const match = /^([+-]?)(\d+)(?:[.,](\d+))?$/.exec(value.trim());
  if (!match) return null;
  const whole = match[2].replace(/^0+(?=\d)/, "");
  const fraction = (match[3] || "").replace(/0+$/, "");
  const sign = match[1] === "-" && (whole !== "0" || fraction) ? "-" : "";
  return sign + whole + (fraction ? "." + fraction : "");
}

export function validateImport(value) {
  const queue = [[value, 0]];
  let count = 0;
  while (queue.length) {
    const [item, depth] = queue.pop();
    if (depth > 8 || ++count > 15000)
      return {
        issues: [
          {
            path: "$",
            message: "Struktur JSON terlalu dalam atau terlalu besar.",
          },
        ],
      };
    if (item && typeof item === "object")
      for (const child of Object.values(item)) queue.push([child, depth + 1]);
  }
  const parsed = packageSchema.safeParse(value);
  if (!parsed.success)
    return {
      issues: parsed.error.issues.slice(0, 100).map((issue) => ({
        path: issue.path.reduce(
          (path, part) =>
            path +
            (typeof part === "number" ? "[" + part + "]" : "." + String(part)),
          "$",
        ),
        message: issue.message,
      })),
    };
  const { data } = parsed;
  const hash = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  return { data, hash };
}

export function grade(kind, key, answer) {
  if (answer === null) return null;
  if (kind === "single_choice") return key === answer;
  if (kind === "multiple_choice")
    return (
      key.length === answer.length &&
      key.every((value) => answer.includes(value))
    );
  const normalize = kind === "numeric" ? normalizeNumeric : normalizeShort;
  const value = normalize(answer);
  return value !== null && key.some((item) => normalize(item) === value);
}
