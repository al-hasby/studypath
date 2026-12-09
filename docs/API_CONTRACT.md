# API contract

## Phase 03 practice

All paths below are under `/api/practice`. Authentication applies to reads and writes. Writes require the same Origin, CSRF token and JSON content type as Phase 02. Import preview and commit accept 768 KiB uncompressed JSON. Other writes retain 16 KiB. Validation errors include `{error,issues:[{path,message}]}` when the package itself fails validation. See [the import specification](PRACTICE_IMPORT_SPEC.md) for the versioned payload.

| Method and path | Request and response |
| --- | --- |
| GET /template | Download the example JSON attachment |
| POST /import/preview | `{package}` returns hash, new/duplicate/conflict status, version and safe package summary |
| POST /import/commit | `{package,expectedHash,replaceVersion?}`; existing hash returns 200, inserted version returns 201, unresolved or stale preview returns 409 |
| GET /packages | Optional `q,subject,difficulty,type,date,completion,state,before`; 30 metadata rows and next cursor. Completion values are completed/unfinished/new. State defaults to active and also supports archived/deleted. |
| GET /packages/:id | Latest metadata, subjects, topics, count, estimate, active ID and linked task IDs |
| PATCH /packages/:id | `{state,confirm:true}`; active/archived/deleted, existing attempts remain available |
| PUT /packages/:id/tasks | `{taskIds:[number]}`; replace links for future attempts, maximum 30 owned non-deleted tasks |
| GET /packages/:id/history | `?before=<id>` optional, returns attempt summaries and next cursor |
| POST /packages/:id/attempts | `{mode,requestKey,minutes?}`; learning/exam, UUID retry key, exam limit 1–360 with package default. Returns existing unfinished attempt or creates a new one. |
| GET /attempts/active | Up to 30 unfinished attempt summaries |
| GET /attempts/:id | Attempt summary, server clock, deadline, current question ID and question navigator |
| GET /attempts/:id/questions/:question | Question content, passage, response and state |
| PUT /attempts/:id/questions/:question | `{revision,answer?,flagged?}` sends an option ID, option ID array, short text, or null. Returns updated question. Same-state replay succeeds, stale divergent write returns 409. |
| PUT /attempts/:id/focus | `{questionId:number|null}`; checkpoint visible focus or stop tracking on hide |
| POST /attempts/:id/questions/:question/check | `{revision}`; learning only, locks a saved answer and reveals its grading |
| POST /attempts/:id/pause, /resume | `{}`; learning only |
| POST /attempts/:id/submit | `{}`; grade and finalize once or return existing final state |
| GET /attempts/:id/results | Final attempt, question reviews, subject/topic breakdown, eligible linked tasks and recorded session ID |
| POST /attempts/:id/integrate | `{completeTaskIds,recordDuration,subject?}`; saved session ID and updated tasks. Subject must be in the package, default is first code alphabetically. |
| GET /summary | Aggregate completed count, correct count, question count and up to five unfinished attempts |

Attempt summaries expose timestamps, version, state, elapsed milliseconds, and final counts only after finalization. An ungraded question response omits grading keys, accepted values and explanations. The checked learning question and final review use `correctAnswer`, `isCorrect` and `explanation`. Access is scoped to the authenticated owner, and a question must belong to the requested attempt. Package deletion hides the package from the default library and preserves history.

Base `/api`. JSON responses except logout. Errors: `{ "error": "Indonesian message" }`. Cookies are sent through the same-origin proxy. All responses have Cache-Control: no-store. There is no registration endpoint.

| Method/path       | Authentication                         | Result                                                                           |
| ----------------- | -------------------------------------- | -------------------------------------------------------------------------------- |
| GET /health       | Public                                 | 200 `{status:"ok"}`                                                              |
| POST /auth/login  | Exact Origin + JSON                    | Body `{username,password}`; 200 `{user:{username},csrfToken}` and session cookie |
| GET /auth/session | Session cookie                         | 200 `{user:{username},csrfToken}`                                                |
| POST /auth/logout | Session + Origin + JSON + X-CSRF-Token | Body `{}`; 204, clears cookie and deletes session                                |
| GET /foundation   | Session cookie                         | 200 `{settings,subjects,schedule,academicDate}`                                  |

`settings` contains user_id, target_program, target_year, target_score, daily_minutes, main_time, package_time, timezone, baseline_score, baseline_date, updated_at. `subjects`: array of `{id,name,allocation}`. `schedule`: array of `{weekday,subject_id,title}`. `academicDate`: current Asia/Jakarta YYYY-MM-DD.

Statuses: 400 invalid JSON/credentials shape, 401 invalid credentials or absent/expired session, 403 invalid Origin or CSRF, 404 unknown endpoint, 413 oversized JSON, 415 wrong write content type, 429 login rate limit (Retry-After seconds), 500 generic server failure. Username 3–64 characters; setup restricts it to ASCII letters, digits, underscore, dot, hyphen. Password setup requires 12–128 characters; login accepts 1–128 to return a generic authentication failure. Requests must include `Origin` matching APP_ORIGIN for every write. Rate limiting applies to login, including malformed attempts. Authentication returns no password or session token in JSON.

## Phase 02 learning endpoints

Every endpoint below requires the existing session cookie. Every mutation also requires the existing exact Origin, JSON content type and `X-CSRF-Token`. All error responses retain `{error:string}`. Zod failures return 400, missing owned resources 404, and active-session or invalid lifecycle conflicts 409. Subjects are PK, PM, PBM, PU, LBI, LBE and PPU. Titles are trimmed, 1–200 characters; notes at most 4000 characters.

| Method/path                                  | Request                                                   | Response                                                                                                                                         |
| -------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET /dashboard                               | None                                                      | `{date,tasks,planned_minutes,actual_minutes,completed,days,upcoming,reviews,active,weekly_schedule}`; date and current Monday–Sunday week in WIB |
| GET /plans?from=YYYY-MM-DD&to=YYYY-MM-DD     | Defaults to today; inclusive, at most 31 days apart       | `{from,to,tasks,days}`; daily or weekly plans, saved duration per calendar day                                                                   |
| GET /roadmap                                 | None                                                      | `{weeks,topics}`; weeks include `id,ends_on,theme,total,completed`; topics are linked learning tasks                                             |
| POST /tasks                                  | `{date,subject_id,title,minutes,completed?}`              | 201 task; subject nullable for cross-subject evaluation; integer minutes 1–1440                                                                  |
| PATCH /tasks/:id                             | Partial task fields; `completed` boolean                  | 200 task; moving `date` explicitly reschedules; no automatic catch-up                                                                            |
| DELETE /tasks/:id                            | `{}`                                                      | 204; soft deletion preserves session history and seed tombstone                                                                                  |
| PATCH /settings                              | `{daily_minutes,main_time}`                               | 200 submitted preferences; integer 1–1440, 24-hour HH:mm WIB                                                                                     |
| GET /study-sessions/active                   | None                                                      | `{session:null                                                                                                                                   | session}`; includes calculated `elapsed_ms`and`server_now` |
| GET /study-sessions                          | None                                                      | `{sessions}`; latest 200 finished sessions ordered by start                                                                                      |
| POST /study-sessions                         | `{subject_id,title,task_id?,notes?,request_key}`          | 201 `{session}`; UUID request key; one running or paused session per user                                                                        |
| POST /study-sessions/manual                  | Session fields plus `{started_at,minutes,complete_task?}` | 201 `{session}`; ISO timestamp with offset, integer 1–1440 minutes, end must not be in future                                                    |
| POST /study-sessions/:id/pause               | `{notes?}`                                                | `{session}`; commits active timestamp segment                                                                                                    |
| POST /study-sessions/:id/resume              | `{notes?}`                                                | `{session}`; starts a new timestamp segment                                                                                                      |
| POST /study-sessions/:id/finish              | `{notes?,complete_task?}`                                 | `{session}`; saves duration and optionally completes the owned associated task in the same transaction                                           |
| POST /study-sessions/:id/discard             | `{notes?}`                                                | `{session}`; retains discarded audit row, excluded from activity totals                                                                          |
| GET /durations?from=YYYY-MM-DD&to=YYYY-MM-DD | Defaults current Monday–Sunday; at most 366 days apart    | `{days:[{date,minutes}]}`; sparse daily totals; sum for weekly total                                                                             |

Task shape: `{id,user_id,date,subject_id,title,minutes,completed,week_id,seed_key,deleted,updated_at,planning_basis}`; plan/dashboard tasks also contain `actual_minutes` accumulated from finished sessions associated with that task, even if studied on another date. `planning_basis` is `detailed`, `theme` or `manual`; title/subject edits mark it manual. Task completion is independent of duration and never implies mastery.

Session fields include legacy `topic_id,started_at,ended_at,duration_minutes` and new `task_id,title,notes,status,elapsed_ms,running_since,classification,request_key`. Session topics are free-text titles; Phase 01 `curriculum_topics` is retained for future practice/review relationships. Duration is fractional minutes from exact milliseconds, not rounded up. `elapsed_ms` in a live response includes the currently running segment; in SQLite it records committed segments.

Repeated start/manual requests with the same UUID return the existing session. Repeated finish returns the finished record without adding time or applying completion again. Repeated pause/resume in the same target state and repeated discard are harmless. Reusing a UUID means retrying the original operation; use a fresh key for a new session. Subjects must match the associated task when that task has a subject. All ownership is checked server-side. The application must confirm discard before calling its endpoint.

Daily actual duration includes finished sessions only. Active segments are split at Asia/Jakarta midnights, including sessions that span multiple days; pauses are excluded. Legacy sessions without segments contribute their recorded duration on their start date. No historical mastery, activity, practice or tryout records are generated. The dashboard review list reads existing overdue `review_items`; no review scheduling engine is added.

## Remaining study tools

All endpoints use the existing authentication. Mutations use Origin and CSRF checks.

| Path | Behavior |
| --- | --- |
| GET /tryouts | Up to 200 records with real subtest scores and optional overall score. Use before=<id> for older entries. |
| POST /tryouts, PUT /tryouts/:id | Save title, date, scores keyed by all seven subject codes, and optional overallScore. Scores are 0–1000. Dates use WIB. |
| DELETE /tryouts/:id | Delete the owned tryout and its subtest rows. |
| GET /notes | Search by q or subject and page with before=<id>. |
| POST /notes, PUT /notes/:id, DELETE /notes/:id | CRUD for title, plain-text body, and a subject code or null. |
| GET /errors | Mistakes and review dates. Cursor before=<id>. |
| POST /errors | category E01–E07, description, and subject for manual records or source containing attemptId and questionId for finished practice. |
| PUT /errors/:id, DELETE /errors/:id | Edit or delete a mistake. Deletion removes its reviews. |
| GET /reviews | show=due (default), upcoming, or done. Up to 100 results per list. |
| POST /reviews/:id/complete | Body contains the displayed step (0–4). Repeated completion of the same step is harmless. |
| GET /analytics | days=1–366, default 30. Saved study minutes, practice totals, subject accuracy, tryout rows and target. |
| PATCH /settings | Partial update of target_program, target_year, target_score, daily_minutes, main_time and package_time. |
| GET /practice/generate | Server capability flag available. |
| POST /practice/generate | subject, topic, difficulty, type and count (1–10). Returns a validated practice draft for the existing preview/commit flow. |

Raw accuracy uses all questions in finished attempts as the denominator. Tryout overall scores are supplied by the user. The optional generator is configured only through the backend environment. It validates the response and never persists drafts automatically.
