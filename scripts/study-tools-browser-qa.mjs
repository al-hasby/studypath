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
const base = "http://127.0.0.1:5176",
  db = openDatabase(":memory:");
const password = randomBytes(24).toString("hex");
await createAccount(db, "qa-finish", password);
let time = Date.now();
const dates = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const date = dates.format(new Date(time));
const sample = {
  ...example,
  type: "topic",
  questions: [{ ...example.questions[0], difficulty: "medium" }],
};
const app = await createApp(db, {
  origin: base,
  now: () => time,
  aiEnv: {
    STUDYPATH_AI_ENDPOINT: "https://provider.example/v1/chat/completions",
    STUDYPATH_AI_MODEL: "qa-model",
    STUDYPATH_AI_API_KEY: "qa-placeholder",
  },
  aiFetch: async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(sample) } }],
      }),
    ),
});
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const target = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  await mkdir(".local",{recursive:true});
  browser = await chromium.launch({ timeout: 30000 });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: target + url.pathname + url.search,
    });
    await route.fulfill({ response });
  });
  await page.goto(base);
  await page.getByLabel("Nama pengguna", { exact: true }).fill("qa-finish");
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.getByRole("heading", { name: "Beranda", exact: true }).waitFor();
  await page.goto(base + "/tryout");
  await page.getByRole("button", { name: "Tambah tryout" }).click();
  await page.getByLabel("Nama tryout").fill("Simulasi QA");
  await page.getByLabel("Tanggal tryout").fill(date);
  await page
    .getByLabel("Skor keseluruhan dari penyelenggara (opsional)")
    .fill("621");
  for (const [index, subject] of [
    "PU",
    "PPU",
    "PBM",
    "PK",
    "LBI",
    "LBE",
    "PM",
  ].entries())
    await page.getByLabel(subject, { exact: true }).fill(String(610 + index));
  await page.getByRole("button", { name: "Simpan tryout" }).click();
  await page.getByRole("table", { name: "" }).waitFor();
  const row = page.getByRole("row", { name: /Simulasi QA/ });
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("PK", { exact: true }).fill("655");
  await page.getByRole("button", { name: "Simpan tryout" }).click();
  await row.getByText("655", { exact: true }).waitFor();
  await page.getByLabel("Seri skor").selectOption("PK");
  assert.equal(await page.locator("meter").getAttribute("value"), "655");
  await page.goto(base + "/catatan");
  await page.getByRole("button", { name: "Catatan baru" }).click();
  await page.getByLabel("Judul catatan").fill("Aljabar QA");
  await page.getByLabel("Isi catatan").fill("Simpan <b>teks biasa</b>.");
  await page
    .locator("form")
    .getByLabel("Subtes", { exact: true })
    .selectOption("PK");
  await page.getByRole("button", { name: "Simpan catatan" }).click();
  await page.getByText("Simpan <b>teks biasa</b>.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Isi catatan").fill("Catatan yang diedit.");
  await page.getByRole("button", { name: "Simpan catatan" }).click();
  await page.getByLabel("Cari catatan").fill("diedit");
  await page.getByText("Catatan yang diedit.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Hapus", exact: true }).click();
  await page.getByText("Belum ada catatan yang cocok.").waitFor();
  await page.goto(base + "/pengaturan");
  await page.getByLabel("Program dan kampus tujuan").fill("Matematika QA");
  await page.getByLabel("Skor target pribadi").fill("735");
  await page.getByLabel("Waktu rencana paket (WIB)").fill("07:15");
  await page.getByRole("button", { name: "Simpan preferensi" }).click();
  await page.getByRole("heading", { name: "Matematika QA" }).waitFor();
  await page.goto(base + "/latihan/impor");
  await page.getByText("Buat draf paket dengan AI", { exact: true }).click();
  await page.getByLabel("Topik paket").fill("Library visits");
  await page.getByLabel("Subtes generator").selectOption("LBE");
  await page.getByLabel("Jumlah soal").fill("1");
  await page
    .getByRole("button", { name: "Buat draf paket", exact: true })
    .click();
  await page.getByText(/Draf tersedia di kolom JSON/).waitFor();
  await page.getByRole("button", { name: "Validasi paket" }).click();
  await page.getByRole("button", { name: "Simpan paket", exact: true }).click();
  await page.getByRole("link", { name: "Buka pustaka" }).click();
  await page.getByRole("button", { name: "Rincian paket" }).click();
  await page.getByRole("button", { name: "Mulai percobaan" }).click();
  await page.getByRole("radio", { name: "A. Monday" }).check();
  await page.getByText("Jawaban tersimpan.", { exact: true }).waitFor();
  time += 120000;
  await page.getByRole("button", { name: "Kumpulkan", exact: true }).click();
  await page.getByText("0.0%", { exact: true }).waitFor();
  await page.getByRole("checkbox", { name: "Catat durasi latihan" }).check();
  await page.getByRole("button", { name: "Simpan kegiatan" }).click();
  await page.getByText("Durasi sudah dicatat di Sesi Belajar.").waitFor();
  await page.locator("summary").filter({ hasText: "Soal 1" }).click();
  await page
    .getByRole("link", { name: "Catat kesalahan", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Catat kesalahan dari latihan" })
    .waitFor();
  await page
    .getByLabel("Kategori kesalahan", { exact: true })
    .selectOption("E02");
  await page
    .getByLabel("Apa yang perlu diperbaiki?")
    .fill("Baca pertanyaan sebelum memilih hari.");
  await page.getByRole("button", { name: "Simpan kesalahan" }).click();
  await page
    .getByText("Baca pertanyaan sebelum memilih hari.", { exact: true })
    .waitFor();
  await page
    .getByRole("link", { name: "Buka tinjauan ulang", exact: true })
    .click();
  await page.getByLabel("Jadwal", { exact: true }).selectOption("upcoming");
  await page.getByText(/Jeda 1 hari/).waitFor();
  time += 86400000;
  await page.getByLabel("Jadwal", { exact: true }).selectOption("due");
  await page.getByRole("button", { name: "Selesaikan tinjauan" }).click();
  await page
    .getByText("Tinjauan selesai. Jadwal berikutnya disimpan.")
    .waitFor();
  await page.getByLabel("Jadwal", { exact: true }).selectOption("upcoming");
  await page.getByText(/Jeda 3 hari/).waitFor();
  await page.goto(base + "/analitik");
  await page
    .getByRole("heading", { name: "Performa latihan per subtes" })
    .waitFor();
  await page.getByText("2 menit", { exact: true }).waitFor();
  await page.getByText(/target pribadi 735/).waitFor();
  await page.getByLabel("Seri skor").selectOption("PK");
  assert.equal(await page.locator("meter").getAttribute("value"), "655");
  for (const width of [1440, 390, 360]) {
    await page.setViewportSize({ width, height: 850 });
    for (const route of [
      "tryout",
      "error-log",
      "review",
      "analitik",
      "catatan",
      "pengaturan",
      "latihan/impor",
    ]) {
      await page.goto(base + "/" + route);
      await page.locator(".learning").waitFor();
      await page.getByText("Memuat data…",{exact:true}).waitFor({state:"hidden"});
      if (route==="tryout") await page.getByRole("row",{name:/Simulasi QA/}).waitFor();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        route + " at " + width,
      );
      if (route==="tryout" && width!==360) await page.screenshot({path:".local/study-tools-tryout-"+width+".png"});
    }
  }
  await page.goto(base + "/error-log");
  await page.getByRole("button", { name: "Catat kesalahan manual" }).click();
  await page.getByLabel("Subtes", { exact: true }).selectOption("PK");
  await page
    .getByLabel("Kategori kesalahan", { exact: true })
    .selectOption("E04");
  await page
    .getByLabel("Apa yang perlu diperbaiki?")
    .fill("Periksa ulang operasi pecahan.");
  await page.getByRole("button", { name: "Simpan kesalahan" }).click();
  await page
    .getByText("Periksa ulang operasi pecahan.", { exact: true })
    .waitFor();
  await page.goto(base + "/tryout");
  await page
    .getByRole("row", { name: /Simulasi QA/ })
    .getByRole("button", { name: "Hapus", exact: true })
    .click();
  await page.getByText("Belum ada hasil tryout.").waitFor();
  assert.deepEqual(errors, []);
  assert.equal(db.prepare("SELECT count(*) n FROM error_logs").get().n, 2);
  assert.equal(db.prepare("SELECT count(*) n FROM tryouts").get().n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM study_sessions").get().n, 1);
  console.log(
    "PASS desktop/mobile: tryout CRUD and trend, note CRUD, academic settings, AI draft and import, practice-linked and manual mistakes, review progression, real analytics, and no horizontal overflow or page errors.",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  db.close();
}
