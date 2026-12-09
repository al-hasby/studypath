import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { openDatabase } from "../backend/src/db.js";
import { createAccount } from "../backend/src/auth.js";
import { createApp } from "../backend/src/app.js";

const require = createRequire(import.meta.url);
const { chromium } = require(
  process.env.PLAYWRIGHT_MODULE_PATH || "playwright",
);
const base = "http://127.0.0.1:5176";
await mkdir(".local", { recursive: true });
const db = openDatabase(":memory:");
const password = randomBytes(24).toString("hex");
await createAccount(db, "qa-student", password);
let time = Date.parse("2026-12-09T12:30:00Z");
const app = await createApp(db, { origin: base, now: () => time });
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true, timeout: 30000 });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const errors = [];
  let loseManualResponse = false;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: `http://127.0.0.1:${server.address().port}${url.pathname}${url.search}`,
    });
    if (loseManualResponse && url.pathname === "/api/study-sessions/manual") {
      loseManualResponse = false;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: "Gangguan jaringan QA. Coba simpan kembali.",
        }),
      });
    } else await route.fulfill({ response });
  });
  await page.goto(base);
  await page.getByLabel("Nama pengguna", { exact: true }).fill("qa-student");
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page
    .getByRole("heading", { name: "Selamat belajar, qa-student." })
    .waitFor();
  await page.screenshot({
    path: ".local/phase02-dashboard-desktop.png",
    fullPage: true,
  });
  await page.goto(base + "/rencana?date=2026-12-09");
  await page.getByRole("button", { name: "Tambah tugas", exact: true }).click();
  await page.getByLabel("Topik", { exact: true }).fill("QA pecahan");
  await page.getByLabel("Subtes", { exact: true }).selectOption("PK");
  await page.getByRole("button", { name: "Simpan tugas", exact: true }).click();
  await page.getByText("QA pecahan", { exact: true }).waitFor();
  let row = page.locator(".task-row").filter({ hasText: "QA pecahan" });
  await row.getByRole("button", { name: "Edit / jadwalkan" }).click();
  await page.getByLabel("Topik", { exact: true }).fill("QA pecahan revisi");
  await page.getByLabel("Durasi rencana (menit)", { exact: true }).fill("40");
  await page.getByRole("button", { name: "Simpan tugas", exact: true }).click();
  await page.getByText("QA pecahan revisi", { exact: true }).waitFor();
  row = page.locator(".task-row").filter({ hasText: "QA pecahan revisi" });
  await row.getByRole("checkbox").click();
  await row.locator("input:checked").waitFor();
  await row.getByRole("link", { name: "Belajar", exact: true }).click();
  await page
    .getByRole("button", { name: "Mulai belajar", exact: true })
    .click();
  await page.getByRole("button", { name: "Jeda", exact: true }).waitFor();
  time += 120000;
  await page.reload();
  await page.getByRole("timer").waitFor();
  assert.match(await page.getByRole("timer").textContent(), /00:02:/);
  await page.getByRole("button", { name: "Jeda", exact: true }).click();
  await page.getByRole("button", { name: "Lanjutkan", exact: true }).waitFor();
  time += 300000;
  await page.reload();
  await page.getByRole("button", { name: "Lanjutkan", exact: true }).waitFor();
  assert.equal(await page.getByRole("timer").textContent(), "00:02:00");
  await page.getByRole("button", { name: "Lanjutkan", exact: true }).click();
  await page.getByRole("button", { name: "Jeda", exact: true }).waitFor();
  time += 60000;
  await page
    .getByLabel("Catatan sesi (disimpan saat jeda, lanjut, atau selesai)")
    .fill("Catatan QA");
  await page
    .getByRole("button", { name: "Selesai dan simpan", exact: true })
    .click();
  await page.getByText("3 menit", { exact: true }).waitFor();
  assert.equal(
    db
      .prepare(
        "SELECT duration_minutes FROM study_sessions WHERE status='finished'",
      )
      .get().duration_minutes,
    3,
  );
  console.log(
    "PASS: authentication, task create/edit/complete, timer refresh/pause/resume/finish.",
  );

  await page.getByRole("button", { name: "Entri manual", exact: true }).click();
  await page.getByLabel("Topik", { exact: true }).fill("QA manual");
  await page
    .getByLabel("Waktu mulai (WIB)", { exact: true })
    .fill("2026-12-09T08:00");
  await page
    .getByLabel("Durasi belajar aktif (menit)", { exact: true })
    .fill("20");
  loseManualResponse = true;
  await page
    .getByRole("button", { name: "Simpan sesi manual", exact: true })
    .click();
  await page
    .getByText("Gangguan jaringan QA. Coba simpan kembali.", { exact: true })
    .waitFor();
  assert.equal(
    await page.getByLabel("Topik", { exact: true }).inputValue(),
    "QA manual",
  );
  await page
    .getByRole("button", { name: "Simpan sesi manual", exact: true })
    .click();
  await page.locator(".history-row").filter({ hasText: "QA manual" }).waitFor();
  assert.equal(
    db
      .prepare("SELECT count(*) n FROM study_sessions WHERE title='QA manual'")
      .get().n,
    1,
  );
  await page.getByRole("button", { name: "Timer", exact: true }).click();
  await page.getByLabel("Topik", { exact: true }).fill("QA buang");
  await page
    .getByRole("button", { name: "Mulai belajar", exact: true })
    .click();
  await page.getByRole("button", { name: "Buang sesi", exact: true }).waitFor();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Buang sesi", exact: true }).click();
  assert.equal(
    db
      .prepare("SELECT count(*) n FROM study_sessions WHERE status='running'")
      .get().n,
    1,
  );
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Buang sesi", exact: true }).click();
  await page
    .getByRole("button", { name: "Mulai belajar", exact: true })
    .waitFor();
  assert.equal(
    db
      .prepare("SELECT count(*) n FROM study_sessions WHERE status='running'")
      .get().n,
    0,
  );
  await page.goto(base + "/");
  await page.locator(".learning .facts section strong").first().waitFor();
  assert.equal(
    (
      await page
        .locator(".learning .facts section strong")
        .first()
        .textContent()
    ).trim(),
    "23 menit",
  );
  console.log(
    "PASS: lost response retry preserves one manual session, discard confirmation, database-backed dashboard.",
  );

  await page.goto(base + "/rencana?date=2026-12-09");
  row = page.locator(".task-row").filter({ hasText: "QA pecahan revisi" });
  await row.getByRole("checkbox").click();
  await row.locator("input:not(:checked)").waitFor();
  await row.getByRole("button", { name: "Edit / jadwalkan" }).click();
  await page
    .locator(".form-panel")
    .getByLabel("Tanggal", { exact: true })
    .fill("2026-12-10");
  await page.getByRole("button", { name: "Simpan tugas", exact: true }).click();
  await page.getByText("Perubahan tersimpan.", { exact: true }).waitFor();
  await page.goto(base + "/rencana?date=2026-12-10");
  row = page.locator(".task-row").filter({ hasText: "QA pecahan revisi" });
  await row.getByRole("button", { name: "Edit / jadwalkan" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Hapus tugas", exact: true }).click();
  await page.getByText("Perubahan tersimpan.", { exact: true }).waitFor();
  assert.equal(
    db
      .prepare(
        "SELECT deleted FROM learning_tasks WHERE title='QA pecahan revisi'",
      )
      .get().deleted,
    1,
  );
  await page.getByRole("button", { name: "Minggu berikutnya" }).click();
  await page.getByRole("button", { name: "Minggu sebelumnya" }).click();
  await page.getByRole("button", { name: "Hari ini", exact: true }).click();
  await page.goto(base + "/roadmap");
  await page
    .getByRole("heading", { name: "Januari 2027", exact: true })
    .waitFor();
  await page.locator("summary").first().click();
  await page.screenshot({ path: ".local/phase02-roadmap.png", fullPage: true });
  console.log(
    "PASS: incomplete/reschedule/delete tasks, date navigation and roadmap.",
  );

  for (const path of [
    "",
    "rencana?date=2026-12-09",
    "sesi",
    "roadmap",
    "pengaturan",
  ]) {
    await page.goto(base + "/" + path);
    await page.locator(".learning").waitFor();
    for (const width of [360, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        `Overflow ${path} ${width}`,
      );
    }
  }
  await page.goto(base + "/");
  await page.locator(".learning").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: ".local/phase02-dashboard-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Menu", exact: true }).first().click();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#mobile-menu").isVisible(), false);
  await page.getByRole("button", { name: "Menu", exact: true }).first().click();
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  await page.getByLabel("Sasaran harian (menit)", { exact: true }).fill("110");
  await page
    .getByRole("button", { name: "Simpan preferensi", exact: true })
    .click();
  await page.getByText("Perubahan tersimpan.", { exact: true }).waitFor();
  assert.equal(
    db.prepare("SELECT daily_minutes FROM user_settings").get().daily_minutes,
    110,
  );
  await page.getByRole("button", { name: "Menu", exact: true }).first().click();
  await page.getByRole("button", { name: "Keluar", exact: true }).click();
  await page.getByLabel("Nama pengguna", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: five responsive pages at 360/390/768/1024/1440, mobile menu/Escape, settings, logout; no page errors.",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  db.close();
}
