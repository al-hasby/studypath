import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "./http";
import { todayWib } from "./learning-time";
import { errorMessage } from "./practice-api";
import "./study-tools.css";

const subjects = ["PU", "PPU", "PBM", "PK", "LBI", "LBE", "PM"] as const;
const categories = {
  E01: "Konsep belum dipahami",
  E02: "Salah memahami soal",
  E03: "Strategi atau metode keliru",
  E04: "Kesalahan hitung",
  E05: "Kurang teliti",
  E06: "Waktu tidak cukup",
  E07: "Menebak atau kurang bukti",
} as const;
const number = (value: number) =>
  new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(value);
const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(date + "T00:00:00+07:00"));
const score = (value: number | null | undefined) =>
  value == null ? "—" : number(value);
type Page<T> = { items: T[]; next: number | null };
type Tryout = {
  id: number;
  title: string;
  date: string;
  overallScore: number | null;
  scores: Partial<Record<(typeof subjects)[number], number>>;
};
type Note = { id: number; subject: string | null; title: string; body: string };
type Mistake = {
  id: number;
  subject: string;
  description: string;
  category: keyof typeof categories | null;
  attemptId: number | null;
  questionId: number | null;
  topic: string | null;
  due: string | null;
  resolved_at: string | null;
};
type ReviewItem = {
  id: number;
  errorId: number | null;
  due: string;
  step: number;
  interval: number;
  subject: string | null;
  description: string | null;
  topic: string | null;
  category: keyof typeof categories | null;
  attemptId: number | null;
  questionId: number | null;
};
type Analytics = {
  from: string;
  to: string;
  study: { date: string; minutes: number }[];
  minutes: number;
  practice: {
    attempts: number;
    correct: number;
    incorrect: number;
    unanswered: number;
  };
  performance: {
    subject: string;
    total: number;
    correct: number;
    incorrect: number;
    unanswered: number;
  }[];
  tryouts: Tryout[];
  target: {
    target_score: number;
    baseline_score: number;
    baseline_date: string;
  };
};

function useResource<T>(path: string) {
  const [state, setState] = useState<{
    data: T | null;
    error: string;
    loading: boolean;
  }>({ data: null, error: "", loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ data: null, error: "", loading: true });
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted)
          setState({ data, error: "", loading: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({ data: null, error: errorMessage(error), loading: false });
      });
    return () => controller.abort();
  }, [path, revision]);
  return { ...state, reload: () => setRevision((n) => n + 1) };
}
function useWrite(csrf: string, reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function write(
    path: string,
    method: string,
    payload: unknown,
    after?: () => void,
    message = "Perubahan tersimpan.",
  ) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(path, {
        method,
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify(payload),
      });
      after?.();
      setMessage(message);
      reload();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, error, write };
}
function Feedback({
  loading,
  error,
  message,
  reload,
}: {
  loading?: boolean;
  error?: string;
  message?: string;
  reload?: () => void;
}) {
  return (
    <>
      {loading && <p role="status">Memuat data…</p>}
      {error && (
        <div role="alert" className="error">
          {error} {reload && <button onClick={reload}>Coba lagi</button>}
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </>
  );
}
function SubjectInput({
  value = "",
  label = "Subtes",
  required = false,
  onChange,
}: {
  value?: string | null;
  label?: string;
  required?: boolean;
  onChange?: (value: string) => void;
}) {
  return (
    <label>
      {label}
      <select
        name="subject"
        aria-label={label}
        required={required}
        {...(onChange
          ? {
              value: value ?? "",
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                onChange(e.target.value),
            }
          : { defaultValue: value ?? "" })}
      >
        <option value="">
          {required ? "Pilih subtes" : "Umum / semua subtes"}
        </option>
        {subjects.map((subject) => (
          <option key={subject}>{subject}</option>
        ))}
      </select>
    </label>
  );
}
function Pagination({
  before,
  next,
  change,
}: {
  before: number | null;
  next?: number | null;
  change: (value: number | null) => void;
}) {
  return before || next ? (
    <div className="toolbar">
      {before && <button onClick={() => change(null)}>Halaman awal</button>}
      {next && <button onClick={() => change(next)}>Lebih lama</button>}
    </div>
  ) : null;
}
function DataTable({
  labels,
  children,
  label,
}: {
  labels: readonly string[];
  children: ReactNode;
  label: string;
}) {
  return (
    <div className="study-table" role="region" aria-label={label} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {labels.map((item) => (
              <th scope="col" key={item}>
                {item}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
function TryoutTrend({ items }: { items: Tryout[] }) {
  const [series, setSeries] = useState<"overall" | (typeof subjects)[number]>(
    "overall",
  );
  const points = [...items]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
    .flatMap((item) => {
      const value =
        series === "overall" ? item.overallScore : item.scores[series];
      return value == null ? [] : [{ ...item, value }];
    })
    .slice(-30);
  return (
    <section className="study-section">
      <h2>Tren skor tryout</h2>
      <label>
        Seri skor
        <select
          value={series}
          onChange={(e) => setSeries(e.target.value as typeof series)}
        >
          <option value="overall">Skor keseluruhan</option>
          {subjects.map((subject) => (
            <option key={subject}>{subject}</option>
          ))}
        </select>
      </label>
      {points.length ? (
        <ol className="study-trend">
          {points.map((item, i) => (
            <li key={item.id}>
              <span>
                {dateLabel(item.date)} · {item.title}
              </span>
              <meter
                min={0}
                max={1000}
                value={item.value}
                aria-label={item.title}
              />
              <strong>{score(item.value)}</strong>
              {i > 0 && (
                <small>
                  {item.value >= points[i - 1].value ? "+" : ""}
                  {number(item.value - points[i - 1].value)} dari sebelumnya
                </small>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty-copy">Belum ada skor untuk seri ini.</p>
      )}
    </section>
  );
}
export function TryoutPage({ csrf }: { csrf: string }) {
  const [editing, setEditing] = useState<Tryout | null | undefined>();
  const [before, setBefore] = useState<number | null>(null);
  const resource = useResource<Page<Tryout>>(
    "/tryouts" + (before ? "?before=" + before : ""),
  );
  const action = useWrite(csrf, resource.reload);
  const items = resource.data?.items ?? [];
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      overall = f.get("overall");
    const payload = {
      title: f.get("title"),
      date: f.get("date"),
      overallScore: overall === "" ? null : Number(overall),
      scores: Object.fromEntries(subjects.map((s) => [s, Number(f.get(s))])),
    };
    void action.write(
      "/tryouts" + (editing ? "/" + editing.id : ""),
      editing ? "PUT" : "POST",
      payload,
      () => {
        setEditing(undefined);
        setBefore(null);
      },
    );
  }
  return (
    <div className="learning study-tools">
      <p>Catat hasil tryout dari penyelenggara, termasuk setiap skor subtes.</p>
      <div className="toolbar">
        <button className="primary" onClick={() => setEditing(null)}>
          Tambah tryout
        </button>
      </div>
      <Feedback {...action} />
      <Feedback {...resource} />
      {editing !== undefined && (
        <form className="form-panel" key={editing?.id ?? "new"} onSubmit={save}>
          <h2>{editing ? "Edit tryout" : "Tryout baru"}</h2>
          <div className="form-grid">
            <label>
              Nama tryout
              <input
                required
                name="title"
                maxLength={200}
                defaultValue={editing?.title}
              />
            </label>
            <label>
              Tanggal tryout
              <input
                required
                type="date"
                name="date"
                max={todayWib()}
                defaultValue={editing?.date ?? todayWib()}
              />
            </label>
            <label>
              Skor keseluruhan dari penyelenggara (opsional)
              <input
                name="overall"
                type="number"
                min={0}
                max={1000}
                step="any"
                defaultValue={editing?.overallScore ?? ""}
              />
            </label>
          </div>
          <fieldset>
            <legend>Tujuh skor subtes</legend>
            <div className="form-grid">
              {subjects.map((s) => (
                <label key={s}>
                  {s}
                  <input
                    required
                    type="number"
                    name={s}
                    min={0}
                    max={1000}
                    step="any"
                    defaultValue={editing?.scores[s]}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="toolbar">
            <button className="primary" disabled={action.busy}>
              Simpan tryout
            </button>
            <button
              type="button"
              disabled={action.busy}
              onClick={() => setEditing(undefined)}
            >
              Batal
            </button>
          </div>
        </form>
      )}
      <TryoutTrend items={items} />
      <section className="study-section">
        <h2>Riwayat tryout</h2>
        {!!items.length && <p className="caption study-table-hint">Geser tabel untuk melihat semua skor.</p>}
        {!resource.loading && !items.length && (
          <p className="empty-copy">Belum ada hasil tryout.</p>
        )}
        {!!items.length && (
          <DataTable
            labels={["Tryout", "Keseluruhan", ...subjects, "Tindakan"]}
            label="Riwayat skor tryout"
          >
            {[...items]
              .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
              .map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    {item.title}
                    <br />
                    <small>{dateLabel(item.date)}</small>
                  </th>
                  <td>{score(item.overallScore)}</td>
                  {subjects.map((s) => (
                    <td key={s}>{score(item.scores[s])}</td>
                  ))}
                  <td>
                    <div className="toolbar">
                      <button
                        disabled={action.busy}
                        onClick={() => setEditing(item)}
                      >
                        Edit
                      </button>
                      <button
                        disabled={action.busy}
                        onClick={() => {
                          if (window.confirm("Hapus hasil tryout ini?"))
                            void action.write(
                              "/tryouts/" + item.id,
                              "DELETE",
                              {},
                              () => {
                                if (editing?.id === item.id)
                                  setEditing(undefined);
                              },
                            );
                        }}
                      >
                        Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
          </DataTable>
        )}
        <Pagination
          before={before}
          next={resource.data?.next}
          change={setBefore}
        />
      </section>
    </div>
  );
}

export function NotesPage({ csrf }: { csrf: string }) {
  const [subject, setSubject] = useState("");
  const [q, setQ] = useState("");
  const [before, setBefore] = useState<number | null>(null);
  const [editing, setEditing] = useState<Note | null | undefined>();
  const query = new URLSearchParams({
    q,
    ...(subject ? { subject } : {}),
    ...(before ? { before: String(before) } : {}),
  });
  const resource = useResource<Page<Note>>("/notes?" + query);
  const action = useWrite(csrf, resource.reload);
  return (
    <div className="learning study-tools">
      <div className="toolbar">
        <label>
          Cari catatan
          <input
            value={q}
            maxLength={200}
            onChange={(e) => {
              setQ(e.target.value);
              setBefore(null);
            }}
          />
        </label>
        <SubjectInput
          value={subject}
          onChange={(value) => {
            setSubject(value);
            setBefore(null);
          }}
        />
        <button className="primary" onClick={() => setEditing(null)}>
          Catatan baru
        </button>
      </div>
      <Feedback {...action} />
      <Feedback {...resource} />
      {editing !== undefined && (
        <form
          className="form-panel"
          key={editing?.id ?? "new"}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void action.write(
              "/notes" + (editing ? "/" + editing.id : ""),
              editing ? "PUT" : "POST",
              {
                title: f.get("title"),
                body: f.get("body"),
                subject: f.get("subject") || null,
              },
              () => setEditing(undefined),
            );
          }}
        >
          <h2>{editing ? "Edit catatan" : "Catatan baru"}</h2>
          <label>
            Judul catatan
            <input
              name="title"
              required
              maxLength={200}
              defaultValue={editing?.title}
            />
          </label>
          <SubjectInput value={editing?.subject} />
          <label>
            Isi catatan
            <textarea
              name="body"
              rows={6}
              maxLength={8000}
              defaultValue={editing?.body}
            />
          </label>
          <div className="toolbar">
            <button className="primary" disabled={action.busy}>
              Simpan catatan
            </button>
            <button
              type="button"
              disabled={action.busy}
              onClick={() => setEditing(undefined)}
            >
              Batal
            </button>
          </div>
        </form>
      )}
      {resource.data?.items.map((item) => (
        <article className="study-section" key={item.id}>
          <h2>{item.title}</h2>
          <p className="caption">{item.subject ?? "Umum"}</p>
          <p className="study-text">{item.body}</p>
          <div className="toolbar">
            <button disabled={action.busy} onClick={() => setEditing(item)}>
              Edit
            </button>
            <button
              disabled={action.busy}
              onClick={() => {
                if (window.confirm("Hapus catatan ini?"))
                  void action.write("/notes/" + item.id, "DELETE", {}, () => {
                    if (editing?.id === item.id) setEditing(undefined);
                  });
              }}
            >
              Hapus
            </button>
          </div>
        </article>
      ))}
      {resource.data?.items.length === 0 && (
        <p className="empty-copy">Belum ada catatan yang cocok.</p>
      )}
      <Pagination
        before={before}
        next={resource.data?.next}
        change={setBefore}
      />
    </div>
  );
}

function SourceLink({
  attemptId,
  questionId,
}: {
  attemptId: number | null;
  questionId: number | null;
}) {
  return attemptId && questionId ? (
    <Link to={"/latihan/hasil/" + attemptId + "?soal=" + questionId}>
      Lihat soal dan pembahasan
    </Link>
  ) : null;
}
export function ErrorsPage({ csrf }: { csrf: string }) {
  const [params, setParams] = useSearchParams();
  const attemptId = Number(params.get("percobaan")),
    questionId = Number(params.get("soal"));
  const source =
    Number.isSafeInteger(attemptId) &&
    attemptId > 0 &&
    Number.isSafeInteger(questionId) &&
    questionId > 0
      ? { attemptId, questionId }
      : null;
  const [editing, setEditing] = useState<Mistake | null | undefined>(
    source ? null : undefined,
  );
  const [before, setBefore] = useState<number | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("");
  const resource = useResource<Page<Mistake>>(
    "/errors" + (before ? "?before=" + before : ""),
  );
  const action = useWrite(csrf, resource.reload);
  function close() {
    setEditing(undefined);
    if (source) setParams({});
  }
  const captured = source && !editing;
  const items =
    resource.data?.items.filter(
      (item) => !categoryFilter || item.category === categoryFilter,
    ) ?? [];
  return (
    <div className="learning study-tools">
      <div className="toolbar">
        <button
          className="primary"
          onClick={() => {
            setParams({});
            setEditing(null);
          }}
        >
          Catat kesalahan manual
        </button>
        <Link to="/review">Buka tinjauan ulang</Link>
      </div>
      <Feedback {...action} />
      <Feedback {...resource} />
      {editing !== undefined && (
        <form
          className="form-panel"
          key={editing?.id ?? (captured ? "linked" : "new")}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void action.write(
              "/errors" + (editing ? "/" + editing.id : ""),
              editing ? "PUT" : "POST",
              {
                category: f.get("category"),
                description: f.get("description"),
                ...(captured
                  ? { source }
                  : f.get("subject")
                    ? { subject: f.get("subject") }
                    : {}),
              },
              close,
            );
          }}
        >
          <h2>
            {editing
              ? "Edit kesalahan"
              : captured
                ? "Catat kesalahan dari latihan"
                : "Kesalahan baru"}
          </h2>
          {captured ? (
            <p>
              <SourceLink {...source} />
            </p>
          ) : editing?.questionId ? (
            <p>Subtes {editing.subject}</p>
          ) : (
            <SubjectInput required value={editing?.subject} />
          )}
          <label>
            Kategori kesalahan
            <select
              required
              name="category"
              aria-label="Kategori kesalahan"
              defaultValue={editing?.category ?? ""}
            >
              <option value="">Pilih kategori</option>
              {Object.entries(categories).map(([code, label]) => (
                <option key={code} value={code}>
                  {code} · {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Apa yang perlu diperbaiki?
            <textarea
              name="description"
              required
              rows={4}
              maxLength={8000}
              defaultValue={editing?.description}
            />
          </label>
          <div className="toolbar">
            <button className="primary" disabled={action.busy}>
              Simpan kesalahan
            </button>
            <button type="button" disabled={action.busy} onClick={close}>
              Batal
            </button>
          </div>
        </form>
      )}
      <label>
        Filter kategori
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="">Semua kategori</option>
          {Object.entries(categories).map(([code, label]) => (
            <option key={code} value={code}>
              {code} · {label}
            </option>
          ))}
        </select>
      </label>
      {items.map((item) => (
        <article className="study-section" key={item.id}>
          <h2>
            {item.subject}
            {item.topic ? " · " + item.topic : ""}
          </h2>
          <p>
            {item.category
              ? item.category + " · " + categories[item.category]
              : "Tanpa kategori"}
            {item.resolved_at
              ? " · Tinjauan selesai"
              : item.due
                ? " · Tinjauan " + dateLabel(item.due)
                : ""}
          </p>
          <p className="study-text">{item.description}</p>
          <SourceLink {...item} />
          <div className="toolbar">
            <button disabled={action.busy} onClick={() => setEditing(item)}>
              Edit
            </button>
            <button
              disabled={action.busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Hapus catatan kesalahan dan jadwal tinjauannya?",
                  )
                )
                  void action.write("/errors/" + item.id, "DELETE", {}, () => {
                    if (editing?.id === item.id) close();
                  });
              }}
            >
              Hapus
            </button>
          </div>
        </article>
      ))}
      {resource.data && !items.length && (
        <p className="empty-copy">Belum ada kesalahan yang cocok.</p>
      )}
      <Pagination
        before={before}
        next={resource.data?.next}
        change={setBefore}
      />
    </div>
  );
}

export function ReviewsPage({ csrf }: { csrf: string }) {
  const [show, setShow] = useState("due");
  const resource = useResource<{ items: ReviewItem[] }>(
    "/reviews?show=" + show,
  );
  const action = useWrite(csrf, resource.reload);
  return (
    <div className="learning study-tools">
      <p>
        Ulangi konsep pada jeda 1, 3, 7, 14, dan 30 hari. Jeda berikutnya
        dimulai setelah tinjauan ini selesai.
      </p>
      <label>
        Jadwal
        <select
          aria-label="Jadwal"
          value={show}
          onChange={(e) => setShow(e.target.value)}
        >
          <option value="due">Jatuh tempo</option>
          <option value="upcoming">Akan datang</option>
          <option value="done">Selesai</option>
        </select>
      </label>
      <Feedback {...action} />
      <Feedback {...resource} />
      {resource.data?.items.map((item) => (
        <article className="study-section" key={item.id}>
          <h2>
            {item.subject ?? "Tinjauan"}
            {item.topic ? " · " + item.topic : ""}
          </h2>
          <p>
            Jeda {item.interval} hari · {dateLabel(item.due)} · putaran{" "}
            {item.step + 1}/5
          </p>
          <p className="study-text">{item.description}</p>
          <SourceLink {...item} />
          {show === "due" && (
            <div className="toolbar">
              <button
                disabled={action.busy}
                onClick={() =>
                  void action.write(
                    "/reviews/" + item.id + "/complete",
                    "POST",
                    { step: item.step },
                    undefined,
                    item.step === 4
                      ? "Rangkaian tinjauan selesai."
                      : "Tinjauan selesai. Jadwal berikutnya disimpan.",
                  )
                }
              >
                Selesaikan tinjauan
              </button>
            </div>
          )}
        </article>
      ))}
      {resource.data?.items.length === 0 && (
        <p className="empty-copy">
          {show === "due"
            ? "Tidak ada tinjauan yang jatuh tempo."
            : "Belum ada tinjauan di jadwal ini."}{" "}
          <Link to="/error-log">Buka catatan kesalahan</Link>
        </p>
      )}
    </div>
  );
}

export function AnalyticsPage() {
  const [days, setDays] = useState("30");
  const resource = useResource<Analytics>("/analytics?days=" + days);
  const data = resource.data;
  const total = data
    ? data.practice.correct + data.practice.incorrect + data.practice.unanswered
    : 0;
  return (
    <div className="learning study-tools">
      <label>
        Rentang waktu
        <select value={days} onChange={(e) => setDays(e.target.value)}>
          {[7, 30, 90, 365].map((d) => (
            <option value={d} key={d}>
              {d} hari terakhir
            </option>
          ))}
        </select>
      </label>
      <Feedback {...resource} />
      {data && (
        <>
          <p>
            {dateLabel(data.from)} – {dateLabel(data.to)} WIB
          </p>
          <div className="facts">
            {[
              ["Durasi belajar", number(data.minutes) + " menit"],
              ["Latihan selesai", number(data.practice.attempts)],
              [
                "Akurasi latihan",
                total
                  ? number((100 * data.practice.correct) / total) + "%"
                  : "—",
              ],
            ].map(([label, value]) => (
              <section key={label}>
                <p>{label}</p>
                <strong>{value}</strong>
              </section>
            ))}
          </div>
          <section className="study-section">
            <h2>Durasi per hari</h2>
            {data.study.length ? (
              <DataTable
                labels={["Tanggal", "Menit aktif"]}
                label="Durasi belajar per hari"
              >
                {[...data.study].reverse().map((d) => (
                  <tr key={d.date}>
                    <th scope="row">{dateLabel(d.date)}</th>
                    <td>{number(d.minutes)}</td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <p className="empty-copy">
                Belum ada sesi belajar tersimpan pada rentang ini.
              </p>
            )}
          </section>
          <section className="study-section">
            <h2>Performa latihan per subtes</h2>
            {data.performance.length ? (
              <DataTable
                labels={["Subtes", "Benar", "Keliru", "Kosong", "Akurasi"]}
                label="Performa latihan per subtes"
              >
                {data.performance.map((s) => (
                  <tr key={s.subject}>
                    <th scope="row">{s.subject}</th>
                    <td>{s.correct}</td>
                    <td>{s.incorrect}</td>
                    <td>{s.unanswered}</td>
                    <td>{number((100 * s.correct) / s.total)}%</td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <p className="empty-copy">
                Belum ada percobaan selesai pada rentang ini.
              </p>
            )}
          </section>
          <p>
            Nilai awal {score(data.target.baseline_score)} pada{" "}
            {dateLabel(data.target.baseline_date)} · target pribadi{" "}
            {score(data.target.target_score)}
          </p>
          <TryoutTrend items={data.tryouts} />
        </>
      )}
    </div>
  );
}
