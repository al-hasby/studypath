# StudyPath

Personal UTBK learning workspace. Plan study, record sessions, work through UTBK practice packages, track tryout scores, and review mistakes on a spaced schedule. StudyPath supports imported practice packages and optional AI drafts.

## Upgrade an existing Phase 01 installation

Keep the existing backend `.env` and SQLite database. Do not run account setup again. Back up SQLite using its online backup API, or stop the backend before copying the database. In `backend`, run `pnpm migrate`, optionally `pnpm seed`, then restart `pnpm dev` (or the service). Start the frontend normally. Migrations are also applied on backend startup; curriculum plans are generated on the first authenticated learning request. Seeding never replaces edits, rescheduled tasks, completed statuses or deleted tasks.

All calendar dates use Asia/Jakarta. The default weekly plan is 735 minutes; subject priority percentages are separate preferences. The historical baseline remains 526 on September 2, 2026, and the target is 700. No official examination date or historical learning activity is created.

## Local development (Windows PowerShell)

Install Node.js **22.23.5** and pnpm. Run these in separate terminals:

```powershell
cd backend
pnpm install --frozen-lockfile
Copy-Item .env.example .env
pnpm migrate
pnpm setup
pnpm dev
```

Setup asks for a username and a hidden password of 12–128 characters. It refuses a second account. Never put passwords in command arguments or committed files.

```powershell
cd frontend
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:5173 (use this exact origin). Vite forwards `/api` to `127.0.0.1:3003`. Optional frontend `.env` can override `API_PROXY_TARGET`. Keep backend `APP_ORIGIN` matched to the browser origin. No frontend secrets or CORS configuration are needed.

## Checks

In backend: `pnpm test`, `pnpm lint`, `pnpm build`. In frontend: `pnpm test` (TypeScript plus Node tests for calendar/timer calculations), `pnpm lint`, `pnpm build`. Backend tests use isolated in-memory databases and real HTTP requests; no account data is modified. Windows sandboxed esbuild may require permission to execute outside the sandbox.

Optional browser regression: start the frontend with `pnpm dev --port 5176`. From the repository root, run `node scripts/phase02-browser-qa.mjs` with Playwright and its Chromium browser available. If Playwright is installed outside this repository, set `PLAYWRIGHT_MODULE_PATH` to its module directory. This optional tool uses a random QA password, in-memory SQLite and intercepted API requests; it never accesses the development account. It checks the full learning flow, lost-response retry, discard confirmation, task rescheduling and responsive layouts. Screenshots go to ignored `.local/`. Browser launch may require execution approval on restricted Windows environments.

## Using Phase 02

Open Beranda for today's plan, then use Rencana Belajar to add, edit, complete, reschedule or delete tasks. Missed tasks remain on their dates. Peta Belajar groups the curriculum by month and week, with links to related daily plans. Detailed topics and plans derived from broader themes carry distinct labels.

Sesi Belajar supports a planned task or an independent topic. Start, pause, resume and save; a reload restores the backend session. Pause whenever needed: breaks are excluded. Finishing can optionally complete the associated task. Discard requires confirmation. Entri manual records study outside the website, with its start time entered in WIB. Classification is morning before 11:00, afternoon before 18:00, otherwise evening.

Only saved, finished sessions contribute to dashboard totals. Timer time continues while the browser is closed unless paused first. Network errors leave the form available for retry; session start/manual requests use an idempotency key, and finishing a session can safely be retried. Unsaved notes must be saved with a timer action before refreshing. History shows the latest 200 finished sessions; the duration API supports up to one year per query. Pengaturan edits the personal daily goal and main session time without rewriting existing plans.

Practice generation, tryout tracking, automatic remediation/review scheduling, automatic packages and AI integration remain outside Phase 02. Sunday tryout/evaluation entries are planning tasks only.

## Tryout, review and analytics

Enter all seven tryout subtest scores. Enter an overall score only when the organizer provides one. Choose an individual subtest or the overall score to compare attempts. Open a wrong or blank practice question after submission and choose **Catat kesalahan**, or add a manual entry under **Catatan Kesalahan**. The categories cover concept gaps, understanding the question, strategy, calculation, attention, time and guessing. Each mistake starts a review after one day, followed by 3, 7, 14 and 30 days from each completion in WIB.

**Analitik** shows saved study minutes, finished practice accuracy, subtest results and recorded tryout trends. **Catatan** supports subject labels and search. **Pengaturan** edits the target program, exam year, target score, daily goal and preferred WIB times. Migration 5 is applied on backend startup or by `pnpm migrate`. Keep the existing account and database.

The optional AI generator appears in **Impor paket** after configuring the three `STUDYPATH_AI_*` values in the backend environment. Review and validate the JSON draft before committing it. Upload and paste work independently of the generator.

## Production

The [deployment runbook](docs/DEPLOYMENT.md) covers migration to isolated PM2 fork mode (one instance), Vercel and SSH/SCP to the Raspberry Pi on port 22, Node.js 22.23.5, localhost port 3003, the private environment, SQLite backups and the existing Cloudflare Tunnel. `scripts/deploy.ps1` prepares `frontend/vercel.json` from the public HTTPS origins and deploys only StudyPath when explicitly requested. Review the migration before executing it on production.

See [architecture](docs/ARCHITECTURE.md), [schema](docs/DATABASE_SCHEMA.md), [API](docs/API_CONTRACT.md), and [progress](docs/DEVELOPMENT_PROGRESS.md).

## Using Phase 03

Run `pnpm migrate` in the backend and start the existing app. Sign in, go to **Latihan Soal → Impor paket**, paste or upload a package, validate it, then save it. The download link supplies a complete example. External tools can generate compatible packages from the [import specification](docs/PRACTICE_IMPORT_SPEC.md).

Open a package's details to start in Belajar or Ujian mode and optionally link planner tasks. Refresh after an answer shows it saved, then finish and check the results. A completed attempt can mark linked tasks complete and record active practice time once. The dashboard shows saved practice counts and unfinished attempts.

For browser regression, run `pnpm dev --port 5176` in the frontend, then `node scripts/phase03-browser-qa.mjs` from the repository root with Playwright Chromium available. `PLAYWRIGHT_MODULE_PATH` can point to an existing external Playwright module. The test uses an isolated in-memory account.
