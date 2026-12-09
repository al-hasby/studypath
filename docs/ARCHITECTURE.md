# Architecture

Browser → same-origin `/api` proxy (Vite locally, Vercel production) → existing HTTPS tunnel → one Express process → local SQLite file. React/Vite is a static SPA with React Router, Context for authentication and native hooks. Tailwind is available; CSS defines the editorial shell. Native accessible controls avoid a component-library dependency. Lucide supplies icons; Plus Jakarta Sans is locally bundled. No SSR, Docker, Redis, ORM or background workers.

Backend JavaScript ESM uses Node 22.23.5 `node:sqlite`, Express and Zod. Database operations are short synchronous statements on one connection, a practical fit for one user on 1 GB RAM. WAL, foreign keys, 5-second busy timeout and a 4 MiB page-cache limit are configured on connection. Migration 1 runs transactionally and is recorded in `schema_migrations`. Future migrations must append versions, never rewrite an applied version.

Passwords use asynchronous scrypt with a fresh 128-bit salt and 64-byte derived key, compared with timingSafeEqual. Session tokens are 256 random bits; only SHA-256 token hashes enter SQLite. Session lifetime is absolute, default seven days (configurable 1–30). Logout deletes the server record. Cookies are HttpOnly, SameSite=Lax, path `/api`, Secure in production. Expired sessions are rejected and purged during login. The frontend keeps CSRF tokens in memory; reload restores them from the authenticated session endpoint. No localStorage credentials.

All API writes require an exact Origin and JSON content type. Authenticated writes additionally require `X-CSRF-Token`. Login is origin-protected and limited to five attempts per 15 minutes per socket IP, with bounded in-memory tracking. Do not enable `trust proxy` without reviewing the tunnel trust boundary. No permissive CORS. Requests have a 16 KiB JSON limit and responses use no-store. Unknown API paths return JSON errors, never the SPA.

All timestamps are UTC ISO 8601 strings; academic date-only values and weekly schedules use Asia/Jakarta. Baseline 526 on 2026-09-02 is stored as an initial setting, not a fabricated tryout row. Target 700 is internal and carries no claim about admission. Settings and seeded weekly plans are read-only in Phase 01. Scheduled package time is configuration only; no automatic delivery runs.

The supplied systemd service caps V8 heap at 192 MiB and process memory at 320 MiB. Production hardware, tunnel forwarding and Vercel cookie behavior require environment verification after deployment. No cloud resources are provisioned by this phase.

## Phase 02 additions

`learning-schema.js` appends migrations 2 and 3. `curriculum.js` defines the 735-minute recurring schedule, detailed December topics and broader January–April themes. `learning.js` mounts learning endpoints after the existing authentication and CSRF middleware. `seed.js` provides optional explicit idempotent generation; startup applies schema changes and the first authenticated learning request generates missing plans. No background scheduler, new framework or runtime dependency is introduced.

Frontend `http.ts` retains the same-origin fetch convention. `learning.tsx` supplies dashboard, weekly planner, roadmap, session and preference views through existing React Router routes and native hooks. Each successful mutation reloads that view's database-backed data; navigating to another view loads a fresh summary. Returning to a visible browser tab refreshes server state. Errors retain editable form contents for retry, with disabled submissions during requests. Authentication still uses the existing Context and in-memory CSRF token.

The existing Plus Jakarta Sans, royal blue, Lucide navigation and light neutral surfaces remain the design foundation. Task lists replace the profile-heavy dashboard. Priority percentages come from subjects and are labeled separately from scheduled minutes. No synthetic charts, mastery scores, exam date or historical sessions are displayed. Typography and horizontal rules establish hierarchy, with compact spacing and no added animation.

## Timer state machine

Start creates running; pause changes running to paused; resume changes paused to running; finish changes either active state to finished; discard changes either active state to discarded. Only one running/paused row per user is allowed by a partial unique index as well as API validation. Multi-step transitions and optional task completion are transactions. Finished/discarded states are terminal. Idempotent repeated transitions never create duplicate completion or duration.

The server owns timestamps. Pausing or ending a running session commits `[running_since, now]` to study_segments and adds its milliseconds to elapsed_ms. Resume starts a new interval. Browser rendering derives from the last server elapsed value plus elapsed wall time, using an interval only to repaint. Refresh/reopen restores the active row; browser closure does not pause a running session. Pause explicitly for flexible breaks. Session notes are saved with pause/resume/finish actions; unsaved note edits are not durable across refresh.

Start and manual-entry requests carry a UUID request_key so a retry after a lost response returns the original row. Finishing is idempotent by session id. No automatic retry of arbitrary task creation occurs. Network errors are visible; there is no offline queue. Classification uses start-time WIB hours: morning before 11:00, afternoon before 18:00, evening thereafter. Duration never marks a topic mastered.

Daily and weekly totals sum only finished session segments, clipped and split at Jakarta midnight. Discarded and active sessions are excluded until finished. Manual entry writes a finished session and interval with validated duration and nonfuture end. Legacy duration-only sessions remain readable and contribute on their start date. Task actual duration follows its association even when a task is rescheduled; calendar totals follow the actual study date.

## Scope and limits

History returns the latest 200 finished sessions, while duration queries span at most one year. Current academic seed ends April 30, 2027; later dates allow manual tasks. Weekly themes are editable through their derived daily plans; no inferred mastery or automatic missed-task movement exists. Review items are read for the dashboard only. Practice engine, tryout result tracker, AI, automatic package delivery and review scheduling remain deferred. Pi resource limits and production tunnel/cookie behavior still require deployment-specific verification.

## Phase 03 practice

The authenticated practice endpoints run after the existing session, Origin and CSRF checks. Import preview and commit use a dedicated bounded JSON parser after authentication. Zod validates fixed versioned shapes and answer keys. A transaction inserts relations, questions and metadata under a canonical hash. Existing datasets remain immutable and each attempt keeps its specific set ID and an ordered list of question IDs.

Learning mode locks individual answers on request. Exam mode uses the original absolute server deadline. API access finalizes overdue runs on demand, so no background worker is needed. Finalization grades inside a transaction and assigns immutable results. The backend projects question fields explicitly before returning them. Draft revisions prevent late requests from replacing a newer answer. Confirmed matches replay safely.

The React client uses the existing same-origin fetch helper and loads KaTeX only on attempt and results routes. Imported text renders as React text and a limited Markdown subset. KaTeX runs with trust disabled and bounded macro expansion. Practice is usable offline from AI services. The backend and browser still need a connection to save and resume attempts.

Duration integration copies the actual active intervals into existing study segments, including gaps during learning pauses. Cross-subtest duration is filed under one selected subtest. The dashboard aggregates saved practice results and unfinished attempts from SQLite.

## Study tools and production

The authenticated study tools reuse SQLite's original tryout, note, error and review tables, with additive migration 5 for error provenance and review progress. Tryout score writes and review advancement are transactional. The optional AI endpoint calls a server-configured Chat Completions URL through native fetch with a response size cap, deadline and redirects disabled. Drafts use the Phase 03 package validator and require explicit import. No new runtime dependency or background job was introduced.

Vercel serves the SPA and proxies API routes to the existing HTTPS tunnel. The Pi runner stages each release beside the persistent SQLite directory and uses systemd with a dedicated service user. The deployment backs up SQLite before migration and health-checks the replacement process. See [deployment](DEPLOYMENT.md).
