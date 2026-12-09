# Database schema

Current version: **5**. Versions 2 and 3 append learning management structures. Version 4 adds practice metadata and version 5 adds error and review metadata. Migrations execute transactionally and are recorded separately.

All IDs are integer primary keys except subject codes. Required fields are NOT NULL; foreign keys are enabled. Date-time text uses UTC ISO 8601; academic dates use YYYY-MM-DD in Asia/Jakarta. New write APIs must validate date formats and cross-record consistency with Zod before inserting; later-phase CRUD does not exist yet.

| Table             | Purpose and relationships                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| users             | Exactly one row, id CHECK = 1; unique username; salted password hash; created_at                                         |
| sessions          | User FK with cascade; unique token_hash; CSRF token; absolute expires_at and created_at; expiry index                    |
| user_settings     | User PK/FK; target program/year/score, daily minutes, main/package time, timezone, baseline score/date, updated_at       |
| subjects          | Code PK, unique name, allocation constrained 0–100; seven seeded rows total 100%                                         |
| curriculum_topics | Subject FK; optional parent topic FK; nonempty title; created_at                                                         |
| study_plans       | User FK, weekday 0–6 (Sunday 0), optional subject FK for Sunday evaluation, title, optional positive minutes, created_at |
| study_sessions    | User/subject FKs, optional topic FK; started_at, optional ended_at and nonnegative duration; end cannot precede start    |
| practice_sets     | Subject FK, title, created_at                                                                                            |
| questions         | Practice set FK cascade, optional topic FK, prompt, answer, explanation, created_at                                      |
| practice_attempts | User and practice set FKs, started_at, completed_at                                                                      |
| practice_answers  | Attempt FK cascade, question FK, answer, boolean is_correct, created_at; unique attempt/question                         |
| tryouts           | User FK, title, taken_on, optional overall_score constrained 0–1000, created_at                                          |
| tryout_scores     | Tryout FK cascade, subject FK, score 0–1000; unique tryout/subject                                                       |
| error_logs        | User/subject FKs, optional question FK, description, resolved_at, created_at                                             |
| review_items      | User FK, optional topic/error FKs, due_on, completed_at, created_at; user/due index                                      |
| notes             | User FK, optional subject FK, title/body, created_at/updated_at                                                          |
| schema_migrations | Applied version PK and applied_at                                                                                        |

Additional indexes cover topic subject, study plan user, study session user, question set, attempt user, error user and note user. Unique constraints create their own indexes. Add workload-specific indexes alongside future query implementations. No invented curriculum, session, completion, mastery, practice, tryout, review or note data is seeded. Account creation transaction inserts the initial settings and weekly plan; migration seeds only subjects.

## Version 2: learning management

| Table/change             | Fields and behavior                                                                                                                                                                                                                                 |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| curriculum_weeks         | `id` Monday YYYY-MM-DD PK; `ends_on`; broad `theme`. A week crossing a month appears under its start month. Final week may extend to May 2, but task generation stops April 30.                                                                     |
| learning_tasks           | Integer `id`; user FK; WIB `date`; nullable subject FK; title; minutes 1–1440; completed 0/1 default 0; nullable curriculum week FK; nullable seed_key; deleted default 0; updated_at. Unique `(user_id,seed_key)`. Index `(user_id,date,deleted)`. |
| study_sessions additions | Nullable task FK; title/notes; status running/paused/finished/discarded; nonnegative elapsed_ms; running_since; classification morning/afternoon/evening; nullable request_key. Legacy columns remain unchanged.                                    |
| study_segments           | Integer id; session FK; UTC started_at and ended_at for each committed uninterrupted active interval; session index. Only intervals belonging to finished sessions contribute to aggregates.                                                        |
| Session indexes          | Unique user while status running/paused; unique `(user_id,request_key)` for non-null keys; `(user_id,status,started_at)` for history.                                                                                                               |

Version 2 defaults old session rows to finished without changing their original start/end/duration fields. Legacy duration remains available without invented segments. SQLite integer affinity permits fractional duration_minutes; new sessions store exact elapsed_ms and duration_minutes = elapsed_ms / 60000.

## Version 3: plan provenance

Adds `learning_tasks.planning_basis TEXT NOT NULL DEFAULT 'manual'`. New seeded plans distinguish detailed daily topics from plans derived from broad weekly themes. Existing version 2 plans retain their contents and default to manual provenance rather than guessing whether they were edited. Editing a task title or subject sets manual provenance.

## Seed and preservation

`seedCurriculum` runs in a transaction, separately from schema migration. `pnpm seed` invokes it for existing accounts; the learning API invokes it once per account per process. It creates 306 dated tasks from December 9, 2026 through April 30, 2027 in an empty account. Every full scheduled week totals 735 minutes (105 Monday–Friday, 120 Saturday, 90 Sunday). Verbal-subject slots continue during mathematical blocks. Sunday contains separate 60-minute mini tryout and 30-minute evaluation tasks, without question or result generation.

Stable keys `YYYY-MM-DD:slot` and INSERT OR IGNORE preserve edits, completion, rescheduling and deleted rows. Deletion is soft specifically to prevent deleted seeded plans from being resurrected. Seed does not modify Phase 01 study_plans, settings, account credentials, activity or results. Partial boundary weeks contain only dates inside the curriculum range. Manually added tasks have no seed key or curriculum week; roadmap progress counts non-deleted linked tasks and explicit completion only.

## Version 4 practice data

Existing `practice_sets`, `questions`, `practice_attempts` and `practice_answers` retain their schemas. Version 4 reuses their IDs and adds companion tables. Existing legacy records remain intact. Legacy sets without an imported version lack the metadata and grading rules needed by the Phase 03 library.

| Table | Purpose |
| --- | --- |
| practice_packages | Owner, unique external ID per user and active/archived/deleted lifecycle |
| practice_versions | Immutable version per legacy set, canonical package hash, metadata and shared passages. Unique package/version and package/hash. |
| practice_question_details | One row per question with external ID, display order, subject, topic, difficulty, type, options, passage ID and optional estimate |
| practice_runs | Attempt mode, status, server deadline, active duration, current focus and final totals. Unique start request key and one unfinished attempt per package. |
| practice_responses | Ordered attempt/question reference, draft answer, flag, lock, revision and estimated per-question active time |
| practice_intervals | Committed active time spans. Practice pauses produce gaps. |
| practice_task_links / practice_attempt_tasks | Editable package/task links and their snapshot at start |
| practice_duration_records | Unique attempt-to-study-session link for idempotent duration recording |

Imported question keys are JSON in `questions.answer`. Final grading writes answered rows to `practice_answers` and preserves unanswered states in `practice_responses`. Previous versions and their question IDs survive archival and deletion. Those IDs and attempt IDs provide stable references for future review work.

## Version 5

Version 5 keeps the original tryout, score, notes, error and review tables. The new error_log_details table adds a category and optional practice attempt reference while error_logs retains its question reference. The review_schedule table stores the current index into the 1, 3, 7, 14, 30 day schedule. All review dates use Jakarta calendar days. The final completion stamps review_items.completed_at and the associated error's resolved_at. Existing rows require no backfill.

Tryouts use the existing one-to-many subject scores and nullable overall score. Study and practice analytics aggregate existing finalized session and attempt records. AI configuration lives exclusively in the backend environment.
