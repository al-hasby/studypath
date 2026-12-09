import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ApiError, api } from "./http";
import {
  type Attempt,
  type Task,
  errorMessage,
  practiceGet,
  practiceWrite,
  statusLabel,
  isOpen,
} from "./practice-api";
import { todayWib } from "./learning-time";

const kinds = {
  daily: "Harian",
  topic: "Topik",
  mixed: "Campuran",
  mini_tryout: "Mini tryout",
};
const levels = { easy: "Mudah", medium: "Sedang", hard: "Sulit" };
const subjects = ["PU", "PPU", "PBM", "PK", "LBI", "LBE", "PM"];
type Package = {
  id: number;
  title: string;
  description: string;
  date: string;
  state: string;
  version: number;
  type: keyof typeof kinds;
  estimatedMinutes: number;
  count: number;
  subjects: string[];
  topics: string[];
  activeId: number | null;
  completed: boolean;
  taskIds: number[];
};
type Preview = {
  hash: string;
  status: "new" | "duplicate" | "conflict";
  title: string;
  count: number;
  version: number | null;
  subjects: string[];
  date: string;
  estimatedMinutes: number;
  passages: number;
  type: keyof typeof kinds;
};
const initialFilters = {
  q: "",
  subject: "",
  difficulty: "",
  date: "",
  completion: "",
  type: "",
  state: "active",
};

export function PracticeLibrary({ csrf }: { csrf: string }) {
  const [filters, setFilters] = useState(initialFilters);
  const [query, setQuery] = useState("");
  const [packages, setPackages] = useState<Package[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const navigate = useNavigate();
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    practiceGet<{ packages: Package[]; next: number | null }>(
      "/packages?" + query,
      controller.signal,
    )
      .then((data) => {
        setPackages(data.packages);
        setNext(data.next);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, refresh]);
  function find(event: FormEvent) {
    event.preventDefault();
    setQuery(
      new URLSearchParams(
        Object.entries(filters).filter(([, value]) => value),
      ).toString(),
    );
    setSelected(null);
  }
  return (
    <div className="learning practice">
      <div className="daily-intro">
        <div>
          <h2>Pustaka paket</h2>
          <p>Latihan UTBK dari paket JSON yang Anda impor.</p>
        </div>
        <Link className="primary action-link" to="/latihan/impor">
          Impor paket
        </Link>
      </div>
      <form className="practice-filters" onSubmit={find}>
        <label>
          Judul atau topik
          <input
            value={filters.q}
            maxLength={200}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          />
        </label>
        <label>
          Subtes
          <select
            value={filters.subject}
            onChange={(e) =>
              setFilters({ ...filters, subject: e.target.value })
            }
          >
            <option value="">Semua subtes</option>
            {subjects.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Tipe
          <select
            value={filters.type}
            onChange={(e) => setFilters({ ...filters, type: e.target.value })}
          >
            <option value="">Semua tipe</option>
            {Object.entries(kinds).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Kesulitan
          <select
            value={filters.difficulty}
            onChange={(e) =>
              setFilters({ ...filters, difficulty: e.target.value })
            }
          >
            <option value="">Semua tingkat</option>
            {Object.entries(levels).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tanggal paket
          <input
            type="date"
            value={filters.date}
            onChange={(e) => setFilters({ ...filters, date: e.target.value })}
          />
        </label>
        <label>
          Pengerjaan
          <select
            value={filters.completion}
            onChange={(e) =>
              setFilters({ ...filters, completion: e.target.value })
            }
          >
            <option value="">Semua status</option>
            <option value="new">Belum dimulai</option>
            <option value="unfinished">Belum selesai</option>
            <option value="completed">Pernah selesai</option>
          </select>
        </label>
        <label>
          Status paket
          <select
            value={filters.state}
            onChange={(e) => setFilters({ ...filters, state: e.target.value })}
          >
            <option value="active">Aktif</option>
            <option value="archived">Diarsipkan</option>
            <option value="deleted">Dihapus</option>
          </select>
        </label>
        <button disabled={loading}>Cari paket</button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}{" "}
          <button onClick={() => setRefresh((n) => n + 1)}>Coba lagi</button>
        </p>
      )}
      {loading ? (
        <p role="status">Memuat paket…</p>
      ) : !packages.length && !error ? (
        <p className="empty-copy">
          Belum ada paket yang cocok. Ubah filter atau impor paket pertama.
        </p>
      ) : null}
      {!loading &&
        !error &&
        packages.map((pkg) => (
          <section className="practice-package" key={pkg.id}>
            <div className="section-title">
              <div>
                <p className="eyebrow">
                  {kinds[pkg.type]} · {pkg.subjects.join(" / ")}
                </p>
                <h2>{pkg.title}</h2>
              </div>
              <button
                aria-expanded={selected === pkg.id}
                onClick={() => setSelected(selected === pkg.id ? null : pkg.id)}
              >
                {selected === pkg.id ? "Tutup rincian" : "Rincian paket"}
              </button>
            </div>
            <p>{pkg.description}</p>
            <p className="caption">
              {pkg.date} · {pkg.count} soal · sekitar {pkg.estimatedMinutes}{" "}
              menit · versi {pkg.version}
              {pkg.completed ? " · Pernah selesai" : ""}
            </p>
            <p className="caption">{pkg.topics.join(" · ")}</p>
            {pkg.activeId && (
              <Link to={"/latihan/percobaan/" + pkg.activeId}>
                Lanjutkan percobaan
              </Link>
            )}
            {selected === pkg.id && (
              <PackageDetail
                key={pkg.id}
                pkg={pkg}
                csrf={csrf}
                changed={() => setRefresh((n) => n + 1)}
                start={(id) => navigate("/latihan/percobaan/" + id)}
              />
            )}
          </section>
        ))}
      {next && !loading && !error && (
        <button
          onClick={() => {
            const params = new URLSearchParams(query);
            params.set("before", String(next));
            setSelected(null);
            setQuery(params.toString());
          }}
        >
          Halaman berikutnya
        </button>
      )}
      {new URLSearchParams(query).has("before") && (
        <button
          onClick={() => {
            const params = new URLSearchParams(query);
            params.delete("before");
            setSelected(null);
            setQuery(params.toString());
          }}
        >
          Kembali ke halaman pertama
        </button>
      )}
    </div>
  );
}

function PackageDetail({
  pkg,
  csrf,
  changed,
  start,
}: {
  pkg: Package;
  csrf: string;
  changed: () => void;
  start: (id: number) => void;
}) {
  const [mode, setMode] = useState<Attempt["mode"]>("learning");
  const [limit, setLimit] = useState(pkg.estimatedMinutes);
  const [key] = useState(() => crypto.randomUUID());
  const [taskDate, setTaskDate] = useState(todayWib);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [linked, setLinked] = useState(pkg.taskIds);
  const [history, setHistory] = useState<Attempt[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [historyStatus, setHistoryStatus] = useState("Memuat riwayat…");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const loadHistory = useCallback(
    async (before?: number) => {
      try {
        const result = await practiceGet<{
          attempts: Attempt[];
          next: number | null;
        }>(
          "/packages/" +
            pkg.id +
            "/history" +
            (before ? "?before=" + before : ""),
        );
        setHistory((previous) =>
          before ? [...previous, ...result.attempts] : result.attempts,
        );
        setNext(result.next);
        setHistoryStatus(result.attempts.length ? "" : "Belum ada percobaan.");
      } catch (error) {
        setHistoryStatus(errorMessage(error));
      }
    },
    [pkg.id],
  );
  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);
  async function action(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  const endpoint = "/packages/" + pkg.id;
  return (
    <div className="practice-detail">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {pkg.state === "active" && !pkg.activeId && (
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            void action(async () => {
              const attempt = await practiceWrite<Attempt>(
                csrf,
                endpoint + "/attempts",
                {
                  mode,
                  requestKey: key,
                  ...(mode === "exam" ? { minutes: limit } : {}),
                },
              );
              start(attempt.id);
            });
          }}
        >
          <label>
            Mode
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as Attempt["mode"])}
            >
              <option value="learning">Belajar</option>
              <option value="exam">Ujian</option>
            </select>
          </label>
          {mode === "exam" && (
            <label>
              Batas waktu (menit)
              <input
                required
                type="number"
                min={1}
                max={360}
                value={limit || ""}
                onChange={(e) => setLimit(Number(e.target.value))}
              />
            </label>
          )}
          <button className="primary" disabled={busy}>
            Mulai percobaan
          </button>
        </form>
      )}
      {pkg.state !== "deleted" && (
        <details>
          <summary>Hubungkan tugas belajar ({linked.length})</summary>
          <div className="toolbar">
            <label>
              Tanggal tugas
              <input
                type="date"
                value={taskDate}
                onChange={(e) => {
                  setTaskDate(e.target.value);
                  setTasks([]);
                }}
              />
            </label>
            <button
              disabled={busy || !taskDate}
              onClick={() =>
                void action(async () => {
                  const response = await api<{ tasks: Task[] }>(
                    "/plans?from=" + taskDate + "&to=" + taskDate,
                  );
                  setTasks(response.tasks);
                  if (!response.tasks.length)
                    setMessage("Tidak ada tugas pada tanggal ini.");
                })
              }
            >
              Tampilkan tugas
            </button>
          </div>
          {tasks.map((task) => (
            <label key={task.id} className="check-label">
              <input
                type="checkbox"
                checked={linked.includes(task.id)}
                onChange={(e) =>
                  setLinked(
                    e.target.checked
                      ? [...linked, task.id]
                      : linked.filter((id) => id !== task.id),
                  )
                }
              />
              {task.title}
            </label>
          ))}
          <div className="toolbar">
            <button
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  await practiceWrite(
                    csrf,
                    endpoint + "/tasks",
                    { taskIds: linked },
                    "PUT",
                  );
                  setMessage(
                    "Tautan tugas tersimpan untuk percobaan berikutnya.",
                  );
                })
              }
            >
              Simpan tautan
            </button>
            {linked.length > 0 && (
              <button disabled={busy} onClick={() => setLinked([])}>
                Kosongkan pilihan
              </button>
            )}
          </div>
        </details>
      )}
      <details>
        <summary>Riwayat percobaan</summary>
        {historyStatus && (
          <p role="status">
            {historyStatus}{" "}
            {historyStatus !== "Belum ada percobaan." && (
              <button onClick={() => void loadHistory()}>Muat riwayat</button>
            )}
          </p>
        )}
        <ul>
          {history.map((item) => (
            <li key={item.id}>
              <Link
                to={
                  "/latihan/" +
                  (isOpen(item) ? "percobaan/" : "hasil/") +
                  item.id
                }
              >
                {statusLabel[item.status]} ·{" "}
                {item.mode === "exam" ? "Ujian" : "Belajar"} · versi{" "}
                {item.version} ·{" "}
                {new Date(item.startedAt).toLocaleString("id-ID", {
                  timeZone: "Asia/Jakarta",
                })}{" "}
                WIB
                {item.accuracy !== null
                  ? " · " + item.accuracy.toFixed(1) + "%"
                  : ""}
              </Link>
            </li>
          ))}
        </ul>
        {next && (
          <button onClick={() => void loadHistory(next)}>
            Riwayat lebih lama
          </button>
        )}
      </details>
      {pkg.state !== "deleted" && (
        <div className="toolbar">
          {(pkg.state === "archived"
            ? ["active", "deleted"]
            : ["archived", "deleted"]
          ).map((state) => {
            const label =
              state === "archived"
                ? "Arsipkan paket"
                : state === "deleted"
                  ? "Hapus paket"
                  : "Aktifkan paket";
            return (
              <button
                key={state}
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      label + "? Riwayat percobaan tetap tersedia.",
                    )
                  )
                    void action(async () => {
                      await practiceWrite(
                        csrf,
                        endpoint,
                        { state, confirm: true },
                        "PATCH",
                      );
                      changed();
                    });
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PracticeImport({ csrf }: { csrf: string }) {
  const [source, setSource] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [replace, setReplace] = useState(false);
  const [generator, setGenerator] = useState<{ available: boolean } | null>(
    null,
  );
  useEffect(() => {
    const controller = new AbortController();
    practiceGet<{ available: boolean }>("/generate", controller.signal)
      .then(setGenerator)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  function update(value: string) {
    setSource(value);
    setPreview(null);
    setIssues([]);
    setError("");
    setMessage("");
    setReplace(false);
  }
  async function send(commit: boolean) {
    setBusy(true);
    setError("");
    setIssues([]);
    setMessage("");
    try {
      if (new TextEncoder().encode(source).length > 760 * 1024)
        throw new Error("Berkas terlalu besar. Batas impor sekitar 760 KiB.");
      let data: unknown;
      try {
        data = JSON.parse(source.replace(/^\uFEFF/, ""));
      } catch {
        throw new Error(
          "JSON tidak valid. Periksa tanda kutip, koma, dan kurung.",
        );
      }
      if (commit && preview) {
        const result = await practiceWrite<{
          version: number;
          duplicate: boolean;
        }>(csrf, "/import/commit", {
          package: data,
          expectedHash: preview.hash,
          ...(replace ? { replaceVersion: preview.version } : {}),
        });
        setMessage(
          result.duplicate
            ? "Versi ini sudah tersimpan."
            : "Paket versi " + result.version + " tersimpan.",
        );
        setPreview(null);
      } else {
        setPreview(null);
        setReplace(false);
        setPreview(
          await practiceWrite<Preview>(csrf, "/import/preview", {
            package: data,
          }),
        );
      }
    } catch (error) {
      setError(errorMessage(error));
      if (error instanceof ApiError) setIssues(error.issues);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="learning practice">
      <div className="toolbar">
        <Link to="/latihan">Kembali ke pustaka</Link>
        <a
          href="/api/practice/template"
          download="practice-package.example.json"
        >
          Unduh contoh JSON
        </a>
      </div>
      {generator?.available && (
        <details className="practice-package">
          <summary>Buat draf paket dengan AI</summary>
          <form
            className="form-panel"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                source.trim() &&
                !window.confirm("Ganti teks JSON di formulir dengan draf baru?")
              )
                return;
              const f = new FormData(e.currentTarget);
              setBusy(true);
              setError("");
              setIssues([]);
              setMessage("");
              try {
                const result = await practiceWrite<{ package: unknown }>(
                  csrf,
                  "/generate",
                  {
                    topic: f.get("topic"),
                    subject: f.get("subject"),
                    difficulty: f.get("difficulty"),
                    type: f.get("type"),
                    count: Number(f.get("count")),
                  },
                );
                update(JSON.stringify(result.package, null, 2));
                setMessage(
                  "Draf tersedia di kolom JSON. Periksa soal, kunci, dan pembahasan, lalu validasi untuk menyimpan.",
                );
              } catch (error) {
                setError(errorMessage(error));
                if (error instanceof ApiError) setIssues(error.issues);
              } finally {
                setBusy(false);
              }
            }}
          >
            <p>
              Topik, subtes, dan pilihan paket dikirim ke penyedia yang
              dikonfigurasi.
            </p>
            <label>
              Topik paket
              <input name="topic" required maxLength={160} />
            </label>
            <div className="form-grid">
              <label>
                Subtes generator
                <select name="subject">
                  {subjects.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Tingkat kesulitan
                <select name="difficulty" defaultValue="medium">
                  {Object.entries(levels).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Jenis paket
                <select name="type" defaultValue="topic">
                  {Object.entries(kinds).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Jumlah soal
                <input
                  name="count"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={3}
                  required
                />
              </label>
            </div>
            <button className="primary" disabled={busy}>
              {busy ? "Memproses…" : "Buat draf paket"}
            </button>
          </form>
        </details>
      )}
      <form
        className="form-panel"
        onSubmit={(e) => {
          e.preventDefault();
          void send(false);
        }}
      >
        <h2>Impor paket JSON</h2>
        <label>
          Berkas JSON
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 760 * 1024) {
                setPreview(null);
                setError("Berkas terlalu besar.");
                return;
              }
              setBusy(true);
              file
                .text()
                .then(update)
                .catch((err) => setError(errorMessage(err)))
                .finally(() => setBusy(false));
            }}
          />
        </label>
        <label>
          Atau tempel JSON
          <textarea
            rows={12}
            required
            value={source}
            disabled={busy}
            onChange={(e) => update(e.target.value)}
          />
        </label>
        <button className="primary" disabled={busy || !source.trim()}>
          Validasi paket
        </button>
      </form>
      {error && (
        <div role="alert" className="error">
          <p>{error}</p>
          <ul>
            {issues.map((issue, i) => (
              <li key={i}>
                <code>{issue.path}</code> {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {message && (
        <p role="status">
          {message} <Link to="/latihan">Buka pustaka</Link>
        </p>
      )}
      {preview && (
        <section className="practice-package">
          <p className="eyebrow">PRATINJAU VALIDASI</p>
          <h2>{preview.title}</h2>
          <p>
            {kinds[preview.type]} · {preview.count} soal ·{" "}
            {preview.subjects.join(" / ")} · {preview.passages} bacaan ·{" "}
            {preview.date} · {preview.estimatedMinutes} menit
          </p>
          {preview.status === "duplicate" ? (
            <p>
              Isi yang sama sudah tersimpan sebagai versi {preview.version}.
            </p>
          ) : (
            <>
              {preview.status === "conflict" && (
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={replace}
                    disabled={busy}
                    onChange={(e) => setReplace(e.target.checked)}
                  />
                  Simpan sebagai versi baru. Percobaan lama tetap memakai versi{" "}
                  {preview.version}.
                </label>
              )}
              <button
                className="primary"
                disabled={busy || (preview.status === "conflict" && !replace)}
                onClick={() => void send(true)}
              >
                Simpan paket
              </button>
            </>
          )}
        </section>
      )}
    </div>
  );
}
