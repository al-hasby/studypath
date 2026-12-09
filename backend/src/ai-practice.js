import { randomUUID } from "node:crypto";
import { z } from "zod";
import { jakartaDate } from "./db.js";
import { example } from "./practice-example.js";
import {
  difficulty,
  subjects,
  packageType,
  validateImport,
} from "./practice-import.js";

const input = z.strictObject({
  subject: subjects,
  topic: z.string().trim().min(1).max(160),
  difficulty,
  type: packageType,
  count: z.number().int().min(1).max(10),
});
const maxBytes = 256 * 1024;
function getConfig(env) {
  if (
    !env.STUDYPATH_AI_ENDPOINT ||
    !env.STUDYPATH_AI_MODEL ||
    !env.STUDYPATH_AI_API_KEY
  )
    return null;
  try {
    const endpoint = new URL(env.STUDYPATH_AI_ENDPOINT);
    const local =
      env.NODE_ENV !== "production" &&
      ["127.0.0.1", "[::1]", "localhost"].includes(endpoint.hostname);
    if (
      endpoint.protocol !== "https:" &&
      !(local && endpoint.protocol === "http:")
    )
      return null;
    if (
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    )
      return null;
    return {
      endpoint,
      model: env.STUDYPATH_AI_MODEL,
      key: env.STUDYPATH_AI_API_KEY,
    };
  } catch {
    return null;
  }
}
async function boundedJson(response) {
  if (
    !response.body ||
    Number(response.headers.get("content-length")) > maxBytes
  ) {
    await response.body?.cancel();
    throw new Error("Response too large or empty");
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let text = "",
    count = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > maxBytes) throw new Error("Response too large");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
  }
}
export function mountAiPractice(app, now, env = process.env, fetcher = fetch) {
  const config = getConfig(env);
  let running = false;
  let lastStarted = -Infinity;
  app.get("/api/practice/generate", (_req, res) =>
    res.json({ available: !!config }),
  );
  app.post("/api/practice/generate", async (req, res) => {
    const v = input.parse(req.body);
    if (!config)
      return res
        .status(503)
        .json({ error: "Generator belum dikonfigurasi di server." });
    if (running || now() - lastStarted < 5000)
      return res
        .status(429)
        .json({
          error:
            "Tunggu permintaan sebelumnya atau coba lagi dalam beberapa detik.",
        });
    lastStarted = now();
    running = true;
    try {
      const date = jakartaDate(new Date(now()));
      const response = await fetcher(config.endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(45000),
        headers: {
          Authorization: "Bearer " + config.key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: config.model,
          stream: false,
          max_tokens: 6500,
          messages: [
            {
              role: "system",
              content:
                "Buat soal UTBK orisinal yang sesuai dengan topik pelajar. Keluarkan satu objek JSON tanpa pagar Markdown. Gunakan contoh struktur berikut, dengan field yang sesuai jenis soal. Kunci harus menunjuk opsi valid atau memakai acceptedAnswers berbentuk array string. Gunakan bahasa Indonesia, kecuali bacaan dan soal LBE dapat berbahasa Inggris. Jangan beri tanda jawaban pada soal. " +
                JSON.stringify(example),
            },
            {
              role: "user",
              content: JSON.stringify({
                ...v,
                date,
                requirements:
                  "Jumlah, subtes, tingkat kesulitan, dan tipe paket harus sesuai. Gunakan penjelasan yang bisa diperiksa.",
              }),
            },
          ],
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("Provider request failed");
      }
      const payload = await boundedJson(response);
      const content = payload.choices?.[0]?.message?.content;
      if (typeof content !== "string") throw new Error("Missing content");
      const raw = JSON.parse(
        content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""),
      );
      const checked = validateImport(raw);
      if (
        !checked.data ||
        checked.data.questions.length !== v.count ||
        checked.data.type !== v.type ||
        checked.data.questions.some(
          (q) => q.subject !== v.subject || q.difficulty !== v.difficulty,
        )
      ) {
        return res
          .status(422)
          .json({
            error:
              "Paket dari penyedia tidak sesuai dengan format atau permintaan. Coba lagi dengan topik yang lebih spesifik.",
            issues: checked.issues,
          });
      }
      res.json({
        package: { ...checked.data, externalId: "ai-" + randomUUID(), date },
      });
    } catch {
      res
        .status(502)
        .json({
          error:
            "Generator tidak menghasilkan paket yang dapat dibaca. Periksa konfigurasi server atau coba kembali.",
        });
    } finally {
      running = false;
    }
  });
}
