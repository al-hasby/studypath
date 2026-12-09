import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { openDatabase } from "../backend/src/db.js";
import { createAccount } from "../backend/src/auth.js";
import { createApp } from "../backend/src/app.js";
import { example } from "../backend/src/practice-example.js";
const require = createRequire(import.meta.url);
const { chromium } = require(
  process.env.PLAYWRIGHT_MODULE_PATH || "playwright",
);
const base = "http://127.0.0.1:5176";
const db = openDatabase(":memory:");
const password = randomBytes(24).toString("hex");
await createAccount(db, "qa-practice", password);
let time = Date.parse("2026-12-09T12:30:00Z");
const app = await createApp(db, { origin: base, now: () => time });
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
let browser;
try {
  await mkdir(".local", { recursive: true });
  browser = await chromium.launch({ timeout: 30000 });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (dialog) => dialog.accept());
  let loseAnswer = false;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url:
        "http://127.0.0.1:" + server.address().port + url.pathname + url.search,
    });
    if (
      loseAnswer &&
      route.request().method() === "PUT" &&
      /\/questions\/\d+$/.test(url.pathname)
    ) {
      loseAnswer = false;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Respons QA tertunda." }),
      });
    } else await route.fulfill({ response });
  });
  await page.goto(base + "/latihan/impor");
  if (page.url().includes("/login") === false)
    await page.waitForURL("**/login");
  await page.getByLabel("Nama pengguna", { exact: true }).fill("qa-practice");
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.getByRole("heading", { name: "Beranda", exact: true }).waitFor();
  await page.goto(base + "/latihan/impor");
  const template = page.waitForEvent("download");
  await page.getByRole("link", { name: "Unduh contoh JSON" }).click();
  assert.match((await template).suggestedFilename(), /\.json$/);
  const input = page.getByLabel("Atau tempel JSON");
  await input.fill(JSON.stringify({ ...example, schemaVersion: 9 }));
  await page.getByRole("button", { name: "Validasi paket" }).click();
  await page.getByText("$.schemaVersion", { exact: true }).waitFor();
  const sample = structuredClone(example);
  sample.questions[0].prompt +=
    '\n\n<img src=x onerror="globalThis.practiceXss=1">\n\n<script>globalThis.practiceXss=2</script>\n\n$\\href{javascript:alert(1)}{contoh}$';
  await page.getByLabel("Berkas JSON").setInputFiles({
    name: "practice.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(sample)),
  });
  await page.getByRole("button", { name: "Validasi paket" }).click();
  await page.getByText("PRATINJAU VALIDASI", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Simpan paket", exact: true }).click();
  await page.getByRole("link", { name: "Buka pustaka", exact: true }).click();
  await page.getByRole("button", { name: "Rincian paket" }).click();
  await page.getByText("Hubungkan tugas belajar (0)").click();
  await page.getByLabel("Tanggal tugas").fill("2026-12-09");
  await page.getByRole("button", { name: "Tampilkan tugas" }).click();
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Simpan tautan" }).click();
  await page
    .getByText("Tautan tugas tersimpan untuk percobaan berikutnya.")
    .waitFor();
  await page.getByRole("button", { name: "Mulai percobaan" }).click();
  await page.getByRole("table").waitFor();
  assert.equal(
    await page
      .locator(
        ".practice-question img,.practice-question script,.practice-question a",
      )
      .count(),
    0,
  );
  assert.equal(await page.evaluate(() => globalThis.practiceXss), undefined);
  assert.ok(
    (await page.locator(".practice-option input").first().boundingBox())
      .width <= 22,
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.screenshot({
    path: ".local/phase03-practice-desktop.png",
    fullPage: true,
  });
  loseAnswer = true;
  await page.getByRole("radio", { name: "B. Tuesday" }).check();
  await page.getByText("Jawaban tersimpan.", { exact: true }).waitFor();
  await page.reload();
  await page.getByRole("radio", { name: "B. Tuesday" }).waitFor();
  assert.equal(
    await page.getByRole("radio", { name: "B. Tuesday" }).isChecked(),
    true,
  );
  await page.getByRole("button", { name: "Tandai ragu" }).click();
  await page.getByRole("button", { name: "Periksa dan kunci" }).click();
  await page
    .getByText("Tuesday had 18 visits, compared with 12 on Monday.")
    .waitFor();
  assert.equal(
    await page.getByRole("radio", { name: "B. Tuesday" }).isDisabled(),
    true,
  );
  await page.getByRole("button", { name: "Jeda", exact: true }).click();
  await page.getByRole("button", { name: "Lanjutkan", exact: true }).click();
  await page.getByRole("button", { name: "Berikutnya" }).click();
  await page.getByText("Pilih semua bilangan genap.").waitFor();
  assert.ok((await page.locator(".katex").count()) > 0);
  await page.getByRole("checkbox", { name: /A\./ }).check();
  await page.getByRole("checkbox", { name: /C\./ }).check();
  await page.getByRole("button", { name: "Berikutnya" }).click();
  await page.getByLabel("Isi jawaban").fill("1,5");
  await page.getByRole("button", { name: "Berikutnya" }).click();
  await page.getByLabel("Isi jawaban").fill("aktivitas");
  time += 90000;
  await page.getByRole("button", { name: "Kumpulkan", exact: true }).click();
  await page.getByText("100.0%", { exact: true }).waitFor();
  await page
    .getByRole("checkbox", { name: /Kalimat inti|Logika dasar/ })
    .check();
  await page.getByRole("checkbox", { name: "Catat durasi latihan" }).check();
  await page.getByRole("button", { name: "Simpan kegiatan" }).click();
  await page.getByText("Durasi sudah dicatat di Sesi Belajar.").waitFor();
  await page.getByLabel("Filter pembahasan").selectOption("flagged");
  assert.equal(await page.locator("details.practice-package").count(), 1);
  await page.goto(base);
  await page
    .getByText("1 percobaan selesai · 4/4 jawaban benar", { exact: true })
    .waitFor();
  await page.goto(base + "/latihan");
  await page.getByRole("button", { name: "Rincian paket" }).click();
  await page.getByLabel("Mode").selectOption("exam");
  await page.getByLabel("Batas waktu (menit)", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Mulai percobaan" }).click();
  await page.getByRole("table").waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Periksa dan kunci" }).count(),
    0,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Tampilkan daftar soal" }).click();
  await page.getByRole("button", { name: "Soal 3, kosong" }).click();
  await page.getByLabel("Isi jawaban").waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.screenshot({
    path: ".local/phase03-practice-mobile.png",
    fullPage: true,
  });
  time += 61000;
  await page.reload();
  await page.getByText("0.0%", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.goto(base + "/latihan");
  await page.getByRole("button", { name: "Rincian paket" }).click();
  await page.getByRole("button", { name: "Arsipkan paket" }).click();
  await page.getByText(/Belum ada paket yang cocok/).waitFor();
  await page.getByLabel("Status paket").selectOption("archived");
  await page.getByRole("button", { name: "Cari paket" }).click();
  await page.getByRole("button", { name: "Rincian paket" }).click();
  await page.getByText("Riwayat percobaan", { exact: true }).click();
  await page.getByRole("link", { name: /Waktu habis · Ujian/ }).waitFor();
  assert.equal(
    db.prepare("SELECT count(*) n FROM practice_answers").get().n,
    4,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS desktop and mobile: upload/paste, preview errors, safe content, autosave retry, refresh, learning lock, exam expiry, results, task and duration integration, archive and history.",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  db.close();
}
