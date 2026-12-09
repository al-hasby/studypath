# StudyPath practice package import

Generate a single UTF-8 JSON object with `schemaVersion: 1`. Use original questions and include correct answers and explanations for backend grading. Supply the object without Markdown fences or commentary when generating a file for import. A complete example is in [practice-package.example.json](examples/practice-package.example.json).

## Package fields

Only the fields listed here are allowed. Fields are required unless marked optional. All lengths are validated after trimming, except the request size limit, which is measured in bytes. IDs are case-sensitive and must match `^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$`.

| Field | Type and limits |
| --- | --- |
| schemaVersion | Number, exactly 1 |
| externalId | Stable package ID. Reuse it to publish a revision. |
| title | String, 1–200 characters |
| description | Optional string, 0–4,000 characters, defaults to empty |
| type | `daily`, `topic`, `mixed`, or `mini_tryout` |
| date | Valid Gregorian date in `YYYY-MM-DD`, interpreted as a Jakarta calendar date |
| estimatedMinutes | Integer, 1–360 |
| passages | Optional array of 0–40 objects, defaults to empty |
| questions | Array of 1–100 questions in display order |

Each passage has `id`, optional `title` (1–200 characters), and `content` (1–32,000 characters). Passage IDs must be unique in a package. Several questions may reference the same passage. Split large packages to stay below the 768 KiB JSON request limit, which includes the API envelope. The file/paste UI limits source JSON to 760 KiB. Maximum structural depth is 8 levels from the package object and maximum node count is 15,000.

## Question fields

| Field | Type and limits |
| --- | --- |
| externalId | Stable question ID, unique within the package |
| subject | `PU`, `PPU`, `PBM`, `PK`, `LBI`, `LBE`, or `PM` |
| topic | String, 1–160 characters |
| difficulty | `easy`, `medium`, or `hard` |
| type | One of the four types below |
| prompt | String, 1–16,000 characters |
| explanation | String, 1–16,000 characters |
| passageId | Optional ID of a passage in this package |
| estimatedSeconds | Optional integer, 1–3,600 |

- `single_choice` adds `options` and `correctAnswer`. Options are 2–8 objects with `id` and `text` of 1–3,000 characters. IDs and normalized option text must be unique. The key is one existing option ID, such as `"B"`.
- `multiple_choice` adds the same `options` structure and a `correctAnswer` array of 2–8 distinct existing option IDs. Grading requires exactly the same set. Order does not affect correctness and partial credit is unavailable.
- `numeric` adds `acceptedAnswers`, an array of 1–20 strings, each 1–100 characters. Use plain signed decimals with at least one digit before the separator and digits after it when present. Examples include `"42"`, `"-0.25"` and `"1,5"`. Leading zeros, leading plus, decimal comma, trailing fractional zeros and negative zero normalize to their equivalent decimal representation. Whitespace at either end is ignored. Thousands separators, exponents, units, fractions and tolerance are unsupported. Values must be unique after normalization.
- `short_answer` adds `acceptedAnswers`, an array of 1–20 nonempty strings, each at most 200 characters. Normalization is Unicode NFKC, trim, collapse internal whitespace to one space, and lowercase. Punctuation, spelling, accents and remaining word order are significant. Include every intended spelling variant explicitly. Duplicate normalized answers are rejected.

Choice questions exclude `acceptedAnswers`. Numeric and short answers exclude `options` and `correctAnswer`. An empty or cleared answer counts as unanswered. An entered numeric value outside the format counts as incorrect. Accuracy is correct divided by total, including unanswered questions.

## Text and math

Passages, prompts, explanations and option text support plain text, Markdown headings, strong/emphasis, inline code, flat ordered/unordered lists and pipe tables. Separate blocks with blank lines. Raw HTML and Markdown links/images are displayed as text. Use Indonesian or English. Keep answer hints out of passages, prompts, option text and topics. The app cannot infer whether imported prose gives away an answer.

Use `$...$` or `\\(...\\)` for inline math and `$$...$$` or `\\[...\\]` from the beginning of a line for display math. Inside a JSON string, double backslashes, for example `"$\\\\frac{3}{2}$"`. KaTeX uses local assets and its untrusted input mode. Unsupported expressions fall back to text. Avoid external resources and document-level LaTeX commands.

## Preview and conflict resolution

Choose a JSON file or paste its contents under Latihan Soal → Impor paket. Preview shows the package type, date, duration, question count, subtests and passage count. Errors identify fields such as `$.questions[2].correctAnswer`; indices start at zero.

The server hashes the validated package with SHA-256. JSON whitespace and object property order do not affect the hash. Arrays retain their order. The same external ID and canonical hash return the original version. New content for an existing external ID requires explicit approval to create a new version. The confirmation must name the currently previewed version, and a concurrent change requires a new preview. Existing attempts keep their original version. Deletion removes a package from the active library and retains its history, version data and duplicate detection. A confirmed new version can reopen a deleted package.

## Attempts and API

Learning goes from running to paused and back, or from either state to submitted. Checking locks and grades one saved answer and reveals that question's explanation. Exam runs until submission or the original server deadline. Expiration grades saved answers at the deadline on the next relevant request. Both completed states are terminal. The server grades results in a transaction. Review can mark linked tasks complete and log measured active intervals once per attempt.

See [API_CONTRACT.md](API_CONTRACT.md#phase-03-practice) for paths and write payloads. The app allows one unfinished attempt per package. A retry starts the latest active version after the prior attempt ends. Total duration includes browser closure while running and excludes explicit learning pauses. Per-question time estimates visible focus with 15-second heartbeats and a 30-second cap per observed interval. Import sizes, supported notation and answer normalization apply equally to every package type. Mini tryouts use the same raw practice accuracy as other package types.
