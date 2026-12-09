import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { NavLink, useSearchParams } from "react-router";
import { api } from "./http";
import { todayWib, addDays, monday, elapsedAt } from "./learning-time";

type Task = {
  id: number;
  date: string;
  subject_id: string | null;
  title: string;
  minutes: number;
  completed: number;
  actual_minutes?: number;
  week_id?: string;
  planning_basis?: string;
};
type StudySession = {
  id: number;
  subject_id: string;
  task_id: number | null;
  title: string;
  notes: string;
  started_at: string;
  duration_minutes: number | null;
  elapsed_ms: number;
  status: "running" | "paused" | "finished" | "discarded";
  classification: string;
  server_now: string;
};
type Foundation = {
  academicDate: string;
  settings: {
    target_program: string;
    target_year: number;
    target_score: number;
    baseline_score: number;
    baseline_date: string;
    daily_minutes: number;
    main_time: string;
    package_time: string;
  };
  subjects: { id: string; name: string; allocation: number }[];
};
type Dashboard = {
  date: string;
  tasks: Task[];
  planned_minutes: number;
  actual_minutes: number;
  completed: number;
  active: StudySession | null;
  days: { date: string; minutes: number }[];
  upcoming: Task[];
  reviews: { id: number; title: string | null; due_on: string }[];
};
type Roadmap = {
  weeks: {
    id: string;
    ends_on: string;
    theme: string;
    total: number;
    completed: number;
  }[];
  topics: Task[];
};
type Page = "dashboard" | "planner" | "session" | "roadmap" | "settings";
const subjects = ["PK", "PM", "PBM", "PU", "LBI", "LBE", "PPU"];
const dateLabel = (date: string, short = false) =>
  new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: short ? "short" : "long",
    day: "numeric",
    month: short ? "short" : "long",
    ...(!short ? { year: "numeric" as const } : {}),
  }).format(new Date(date + "T00:00:00+07:00"));
const minutes = (value: number) =>
  new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(value);
const sessionPeriod: Record<string, string> = {
  morning: "Pagi",
  afternoon: "Siang",
  evening: "Malam",
};

function ErrorMessage({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
function SubjectSelect({
  value,
  onChange,
  optional = false,
}: {
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
}) {
  return (
    <label>
      Subtes
      <select
        aria-label="Subtes"
        required={!optional}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {optional && <option value="">Lintas subtes / evaluasi</option>}
        {subjects.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </label>
  );
}

export function LearningPage({
  page,
  csrf,
  username = "",
}: {
  page: Page;
  csrf: string;
  username?: string;
}) {
  const [params, setParams] = useSearchParams();
  const selected = params.get("date");
  const date =
    selected &&
    /^\d{4}-\d{2}-\d{2}$/.test(selected) &&
    !Number.isNaN(Date.parse(selected))
      ? selected
      : todayWib();
  const [foundation, setFoundation] = useState<Foundation | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [practice, setPractice] = useState<{
    completed: number;
    correct: number;
    questions: number;
    unfinished: { id: number; title: string }[];
  } | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [planDays, setPlanDays] = useState<{ date: string; minutes: number }[]>(
    [],
  );
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [active, setActive] = useState<StudySession | null>(null);
  const [history, setHistory] = useState<StudySession[]>([]);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadedKey, setLoadedKey] = useState("");
  const [error, setError] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<Task | null | undefined>(undefined);
  const [message, setMessage] = useState("");
  const [clock, setClock] = useState({ elapsed: 0, received: Date.now() });
  const [tick, setTick] = useState(Date.now());
  const refresh = () => setVersion((v) => v + 1);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    async function load() {
      const [f, d, p, r, a, h, practiceSummary] = await Promise.all([
        api<Foundation>("/foundation"),
        page === "dashboard" ? api<Dashboard>("/dashboard") : null,
        page === "planner" || page === "session"
          ? api<{ tasks: Task[]; days: { date: string; minutes: number }[] }>(
              `/plans?from=${page === "planner" ? monday(date) : date}&to=${page === "planner" ? addDays(monday(date), 6) : date}`,
            )
          : null,
        page === "roadmap" ? api<Roadmap>("/roadmap") : null,
        page === "session"
          ? api<{ session: StudySession | null }>("/study-sessions/active")
          : null,
        page === "session"
          ? api<{ sessions: StudySession[] }>("/study-sessions")
          : null,
        page === "dashboard"
          ? api<typeof practice>("/practice/summary").catch(() => null)
          : null,
      ]);
      if (current) {
        setFoundation(f);
        setDashboard(d);
        setPractice(practiceSummary);
        setTasks(p?.tasks || []);
        setPlanDays(p?.days || []);
        setRoadmap(r);
        setActive(a?.session || null);
        setHistory(h?.sessions || []);
        setClock({
          elapsed: a?.session?.elapsed_ms || 0,
          received: Date.now(),
        });
        setLoadedKey(page + date);
      }
    }
    load()
      .catch((e) => {
        if (current) setError(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [page, date, version]);
  useEffect(() => {
    if (page !== "session" || active?.status !== "running") return;
    const id = window.setInterval(() => setTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [page, active?.status]);
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  async function write(path: string, body: unknown, method = "POST") {
    return api(path, {
      method,
      headers: { "content-type": "application/json", "x-csrf-token": csrf },
      body: JSON.stringify(body),
    });
  }
  async function mutate(
    action: () => Promise<unknown>,
    success = "Perubahan tersimpan.",
  ) {
    setBusy(true);
    setMutationError("");
    setMessage("");
    try {
      await action();
      setMessage(success);
      refresh();
      return true;
    } catch (e) {
      setMutationError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (error)
    return (
      <div className="state" role="alert">
        <p>{error}</p>
        <button onClick={refresh}>Coba lagi</button>
      </div>
    );
  if (!foundation || loadedKey !== page + date)
    return (
      <div className="state" role="status">
        Memuat rencana belajar…
      </div>
    );
  const settings = foundation.settings;
  const taskRows = (items: Task[], editable = false) => (
    <div className="task-list">
      {items.length === 0 ? (
        <p className="empty-copy">
          Belum ada tugas. Tambahkan rencana sesuai kebutuhan belajar Anda.
        </p>
      ) : (
        items.map((t) => (
          <article className="task-row" key={t.id}>
            <label className="completion">
              <input
                type="checkbox"
                checked={!!t.completed}
                disabled={busy}
                aria-label={`Tandai ${t.title} ${t.completed ? "belum selesai" : "selesai"}`}
                onChange={() =>
                  void mutate(() =>
                    write(
                      `/tasks/${t.id}`,
                      { completed: !t.completed },
                      "PATCH",
                    ),
                  )
                }
              />
            </label>
            <div className="task-copy">
              <strong className={t.completed ? "completed" : ""}>
                {t.title}
              </strong>
              <p>
                {t.subject_id || "Lintas subtes"} · {t.minutes} menit rencana
                {t.actual_minutes !== undefined
                  ? ` · ${minutes(t.actual_minutes)} menit aktual`
                  : ""}
              </p>
              <small>
                {t.planning_basis === "theme"
                  ? "Rencana turunan tema mingguan"
                  : t.planning_basis === "detailed"
                    ? "Topik harian terperinci"
                    : "Rencana pribadi"}
              </small>
            </div>
            <div className="row-actions">
              <NavLink to={`/sesi?date=${t.date}&task=${t.id}`}>
                Belajar
              </NavLink>
              {editable && (
                <button disabled={busy} onClick={() => setEditor(t)}>
                  Edit / jadwalkan
                </button>
              )}
            </div>
          </article>
        ))
      )}
    </div>
  );
  const target = (
    <section className="academic-target">
      <p className="eyebrow">TUJUAN AKADEMIK</p>
      <h2>{settings.target_program}</h2>
      <p>
        UTBK SNBT {settings.target_year} · Target pribadi{" "}
        <strong>{settings.target_score}</strong>
      </p>
      <p>
        Nilai awal historis {settings.baseline_score} ·{" "}
        {dateLabel(settings.baseline_date)}. Tanggal resmi ujian belum
        ditetapkan di aplikasi.
      </p>
    </section>
  );
  const priority = (
    <section className="panel">
      <h2>Prioritas subtes</h2>
      <p className="caption">
        Bobot prioritas belajar, terpisah dari alokasi menit jadwal.
      </p>
      {foundation.subjects.map((s) => (
        <div className="subject" key={s.id}>
          <div>
            <strong>{s.id}</strong>
            <span>{s.allocation}%</span>
          </div>
          <p>{s.name}</p>
          <progress
            max={100}
            value={s.allocation}
            aria-label={`Prioritas ${s.name}`}
          />
        </div>
      ))}
    </section>
  );
  return (
    <div className="learning" aria-busy={loading}>
      <ErrorMessage error={mutationError} />
      {mutationError && (
        <button
          onClick={() => {
            setMutationError("");
            refresh();
          }}
        >
          Muat ulang data untuk mencoba lagi
        </button>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      {page === "dashboard" && dashboard && (
        <>
          <section className="daily-intro">
            <div>
              <p>{dateLabel(dashboard.date)} · WIB</p>
              <h2>Selamat belajar, {username}.</h2>
              <p>
                Sesi utama {settings.main_time} WIB. Ambil jeda kapan pun
                diperlukan.
              </p>
            </div>
            <NavLink className="primary action-link" to="/sesi">
              {dashboard.active ? "Lanjutkan sesi" : "Mulai belajar"}
            </NavLink>
          </section>
          <div className="facts">
            <section>
              <p>Belajar hari ini</p>
              <strong>
                {minutes(dashboard.actual_minutes)}
                <small> menit</small>
              </strong>
              <span>Durasi dari sesi yang telah disimpan.</span>
            </section>
            <section>
              <p>Rencana hari ini</p>
              <strong>
                {dashboard.planned_minutes}
                <small> menit</small>
              </strong>
              <span>
                Sasaran harian pribadi {settings.daily_minutes} menit.
              </span>
            </section>
            <section>
              <p>Tugas selesai</p>
              <strong>
                {dashboard.completed}
                <small> / {dashboard.tasks.length} tugas</small>
              </strong>
              <span>Berdasarkan tugas yang Anda tandai selesai.</span>
            </section>
          </div>
          <section className="daily-plan">
            <div className="section-title">
              <h2>Rencana hari ini</h2>
              <NavLink to={`/rencana?date=${dashboard.date}`}>
                Atur rencana
              </NavLink>
            </div>
            {taskRows(dashboard.tasks)}
          </section>
          <section className="daily-plan">
            <div className="section-title">
              <h2>Latihan soal</h2>
              <NavLink to="/latihan">Buka pustaka</NavLink>
            </div>
            {practice ? (
              <>
                <p>
                  {practice.completed} percobaan selesai
                  {practice.questions
                    ? ` · ${practice.correct}/${practice.questions} jawaban benar`
                    : ""}
                </p>
                {practice.unfinished.map((item) => (
                  <p key={item.id}>
                    <NavLink to={`/latihan/percobaan/${item.id}`}>
                      Lanjutkan {item.title}
                    </NavLink>
                  </p>
                ))}
              </>
            ) : (
              <p>Ringkasan latihan belum tersedia.</p>
            )}
          </section>
          <section className="weekly-activity">
            <h2>Aktivitas minggu ini</h2>
            {dashboard.days.every((d) => d.minutes === 0) && (
              <p className="empty-copy">
                Belum ada sesi selesai minggu ini. Riwayat terisi setelah sesi
                disimpan.
              </p>
            )}
            <div className="activity-days">
              {dashboard.days.map((d) => (
                <div key={d.date}>
                  <span>{dateLabel(d.date, true)}</span>
                  <strong>{minutes(d.minutes)} menit</strong>
                </div>
              ))}
            </div>
          </section>
          <div className="two-column">
            <section className="panel">
              <h2>Topik berikutnya</h2>
              {dashboard.upcoming.length ? (
                dashboard.upcoming.map((t) => (
                  <p className="upcoming" key={t.id}>
                    <NavLink to={`/rencana?date=${t.date}`}>{t.title}</NavLink>
                    <small>
                      {dateLabel(t.date, true)} · {t.subject_id || "Evaluasi"}
                    </small>
                  </p>
                ))
              ) : (
                <p className="empty-copy">Belum ada rencana mendatang.</p>
              )}
              <h2>Tinjauan jatuh tempo</h2>
              <NavLink to="/review">Buka tinjauan ulang</NavLink>
              {dashboard.reviews.length ? (
                dashboard.reviews.map((r) => (
                  <p key={r.id}>
                    {r.title || "Tinjauan catatan kesalahan"} · {r.due_on}
                  </p>
                ))
              ) : (
                <p className="empty-copy">
                  Tidak ada tinjauan yang jatuh tempo.
                </p>
              )}
            </section>
            {priority}
          </div>
          {target}
        </>
      )}
      {page === "planner" && (
        <>
          <div className="toolbar">
            <button onClick={() => setParams({ date: addDays(date, -7) })}>
              Minggu sebelumnya
            </button>
            <button onClick={() => setParams({ date: todayWib() })}>
              Hari ini
            </button>
            <button onClick={() => setParams({ date: addDays(date, 7) })}>
              Minggu berikutnya
            </button>
            <label>
              Tanggal
              <input
                type="date"
                value={date}
                onChange={(e) => {
                  if (e.target.value) setParams({ date: e.target.value });
                }}
              />
            </label>
          </div>
          <div className="week-calendar" aria-label="Kalender mingguan">
            {Array.from({ length: 7 }, (_, i) => addDays(monday(date), i)).map(
              (day) => {
                const items = tasks.filter((t) => t.date === day);
                return (
                  <button
                    key={day}
                    className={day === date ? "selected" : ""}
                    aria-pressed={day === date}
                    onClick={() => setParams({ date: day })}
                  >
                    <span>{dateLabel(day, true)}</span>
                    <strong>
                      {items.reduce((n, t) => n + t.minutes, 0)} menit
                    </strong>
                    <small>
                      {items.filter((t) => t.completed).length}/{items.length}{" "}
                      selesai
                    </small>
                  </button>
                );
              },
            )}
          </div>
          <p className="caption">
            Total minggu ini:{" "}
            {tasks.reduce((total, task) => total + task.minutes, 0)} menit
            rencana ·{" "}
            {minutes(planDays.reduce((total, day) => total + day.minutes, 0))}{" "}
            menit aktual tersimpan. Jadwal dasar satu minggu penuh: 735 menit.
          </p>
          <section className="daily-plan">
            <div className="section-title">
              <h2>{dateLabel(date)}</h2>
              <button className="primary" onClick={() => setEditor(null)}>
                Tambah tugas
              </button>
            </div>
            <p className="caption">
              {tasks
                .filter((t) => t.date === date)
                .reduce((n, t) => n + t.minutes, 0)}{" "}
              menit rencana ·{" "}
              {minutes(planDays.find((day) => day.date === date)?.minutes || 0)}{" "}
              menit aktual tersimpan, termasuk sesi mandiri. Tugas terlewat
              tetap pada tanggalnya sampai Anda menjadwalkan ulang.
            </p>
            {taskRows(
              tasks.filter((t) => t.date === date),
              true,
            )}
          </section>
          {editor !== undefined && (
            <TaskEditor
              key={editor?.id || "new"}
              task={editor}
              date={date}
              busy={busy}
              close={() => setEditor(undefined)}
              save={async (body) => {
                const ok = await mutate(() =>
                  write(
                    editor ? `/tasks/${editor.id}` : "/tasks",
                    body,
                    editor ? "PATCH" : "POST",
                  ),
                );
                if (ok) setEditor(undefined);
              }}
              remove={
                editor
                  ? async () => {
                      if (
                        window.confirm(
                          "Hapus tugas ini dari rencana? Riwayat sesi tetap disimpan.",
                        )
                      ) {
                        const ok = await mutate(() =>
                          write(`/tasks/${editor.id}`, {}, "DELETE"),
                        );
                        if (ok) setEditor(undefined);
                      }
                    }
                  : undefined
              }
            />
          )}
        </>
      )}
      {page === "roadmap" && roadmap && (
        <>
          <p className="empty-copy">
            Desember 2026–April 2027. Tema mingguan merupakan arah belajar;
            rincian harian dapat Anda edit. Kemajuan dihitung dari tugas
            selesai.
          </p>
          {Array.from(new Set(roadmap.weeks.map((w) => w.id.slice(0, 7)))).map(
            (month) => (
              <section className="roadmap-month" key={month}>
                <h2>
                  {new Intl.DateTimeFormat("id-ID", {
                    month: "long",
                    year: "numeric",
                    timeZone: "Asia/Jakarta",
                  }).format(new Date(month + "-01T00:00:00+07:00"))}
                </h2>
                {roadmap.weeks
                  .filter((w) => w.id.startsWith(month))
                  .map((w) => (
                    <details
                      key={w.id}
                      open={date >= w.id && date <= w.ends_on}
                    >
                      <summary>
                        {dateLabel(w.id, true)} – {dateLabel(w.ends_on, true)} ·{" "}
                        {w.theme}
                        <span>
                          {w.completed}/{w.total} tugas selesai
                        </span>
                      </summary>
                      <p className="caption">Tema mingguan: {w.theme}</p>
                      <progress
                        max={w.total || 1}
                        value={w.completed}
                        aria-label={`Kemajuan ${w.theme}`}
                      />
                      {roadmap.topics
                        .filter((t) => t.week_id === w.id)
                        .map((t) => (
                          <div className="roadmap-topic" key={t.id}>
                            <span>
                              {t.completed ? "Selesai" : "Belum selesai"} ·{" "}
                              {t.subject_id || "Lintas subtes"}
                              {` · ${t.minutes} menit`}
                            </span>
                            <NavLink to={`/rencana?date=${t.date}`}>
                              {dateLabel(t.date, true)} · {t.title}
                              <small>
                                {t.planning_basis === "theme"
                                  ? " · Turunan tema mingguan"
                                  : t.planning_basis === "detailed"
                                    ? " · Topik harian rinci"
                                    : " · Rencana pribadi"}
                              </small>
                            </NavLink>
                          </div>
                        ))}
                    </details>
                  ))}
              </section>
            ),
          )}
        </>
      )}
      {page === "session" && (
        <>
          {active ? (
            <ActiveSession
              session={active}
              elapsed={elapsedAt(
                clock.elapsed,
                clock.received,
                tick,
                active.status === "running",
              )}
              busy={busy}
              action={async (action, notes, complete_task) => {
                if (
                  action === "discard" &&
                  !window.confirm(
                    "Buang sesi ini? Waktu sesi tidak akan dihitung sebagai aktivitas belajar.",
                  )
                )
                  return;
                await mutate(
                  () =>
                    write(`/study-sessions/${active.id}/${action}`, {
                      notes,
                      complete_task,
                    }),
                  action === "finish"
                    ? "Sesi belajar tersimpan."
                    : action === "discard"
                      ? "Sesi dibuang."
                      : "Status sesi tersimpan.",
                );
              }}
            />
          ) : (
            <SessionForm
              tasks={tasks}
              selectedTask={params.get("task")}
              busy={busy}
              save={async (body, manual) =>
                mutate(
                  () =>
                    write(
                      manual ? "/study-sessions/manual" : "/study-sessions",
                      body,
                    ),
                  manual ? "Sesi manual tersimpan." : "Sesi dimulai.",
                )
              }
            />
          )}
          <section className="session-history">
            <h2>Riwayat sesi</h2>
            <p className="caption">
              Maksimal 200 sesi terbaru. Durasi mencakup waktu aktif; jeda
              dikecualikan.
            </p>
            {history.length ? (
              history.map((s) => (
                <article className="history-row" key={s.id}>
                  <div>
                    <strong>{s.title || s.subject_id}</strong>
                    <p>
                      {dateLabel(
                        new Intl.DateTimeFormat("en-CA", {
                          timeZone: "Asia/Jakarta",
                          year: "numeric",
                          month: "2-digit",
                          day: "2-digit",
                        }).format(new Date(s.started_at)),
                        true,
                      )}{" "}
                      · {s.subject_id} · {sessionPeriod[s.classification]}
                    </p>
                    {s.notes && <p className="session-notes">{s.notes}</p>}
                  </div>
                  <strong>{minutes(s.duration_minutes || 0)} menit</strong>
                </article>
              ))
            ) : (
              <p className="empty-copy">
                Belum ada sesi tersimpan. Anda juga dapat mencatat belajar di
                luar website melalui entri manual.
              </p>
            )}
          </section>
        </>
      )}
      {page === "settings" && (
        <>
          {target}
          <Preferences
            settings={settings}
            busy={busy}
            save={async (body) => {
              await mutate(() => write("/settings", body, "PATCH"));
            }}
          />
          {priority}
        </>
      )}
    </div>
  );
}

function TaskEditor({
  task,
  date,
  busy,
  save,
  close,
  remove,
}: {
  task: Task | null;
  date: string;
  busy: boolean;
  save: (body: unknown) => Promise<void>;
  close: () => void;
  remove?: () => Promise<void>;
}) {
  const [subject, setSubject] = useState(task?.subject_id || "");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void save({
      date: f.get("date"),
      subject_id: subject || null,
      title: f.get("title"),
      minutes: Number(f.get("minutes")),
    });
  }
  return (
    <section
      className="form-panel"
      aria-label={task ? "Edit tugas" : "Tambah tugas"}
    >
      <h2>{task ? "Edit atau jadwalkan ulang tugas" : "Tambah tugas"}</h2>
      <form onSubmit={submit}>
        <label>
          Topik
          <input
            name="title"
            defaultValue={task?.title}
            required
            maxLength={200}
          />
        </label>
        <div className="form-grid">
          <SubjectSelect value={subject} onChange={setSubject} optional />
          <label>
            Tanggal
            <input
              name="date"
              type="date"
              defaultValue={task?.date || date}
              required
            />
          </label>
          <label>
            Durasi rencana (menit)
            <input
              name="minutes"
              type="number"
              min={1}
              max={1440}
              defaultValue={task?.minutes || 30}
              required
            />
          </label>
        </div>
        <div className="toolbar">
          <button className="primary" disabled={busy}>
            Simpan tugas
          </button>
          <button type="button" disabled={busy} onClick={close}>
            Batal
          </button>
          {remove && (
            <button type="button" disabled={busy} onClick={() => void remove()}>
              Hapus tugas
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
function Preferences({
  settings,
  busy,
  save,
}: {
  settings: Foundation["settings"];
  busy: boolean;
  save: (body: unknown) => Promise<void>;
}) {
  return (
    <section className="form-panel">
      <h2>Preferensi belajar</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void save({
            daily_minutes: Number(f.get("daily_minutes")),
            main_time: f.get("main_time"),
            package_time: f.get("package_time"),
            target_program: f.get("target_program"),
            target_year: Number(f.get("target_year")),
            target_score: Number(f.get("target_score")),
          });
        }}
      >
        <div className="form-grid">
          <label>
            Program dan kampus tujuan
            <input
              name="target_program"
              maxLength={200}
              defaultValue={settings.target_program}
              required
            />
          </label>
          <label>
            Tahun UTBK
            <input
              name="target_year"
              type="number"
              min={2027}
              max={2100}
              defaultValue={settings.target_year}
              required
            />
          </label>
          <label>
            Skor target pribadi
            <input
              name="target_score"
              type="number"
              min={0}
              max={1000}
              defaultValue={settings.target_score}
              required
            />
          </label>
          <label>
            Sasaran harian (menit)
            <input
              type="number"
              name="daily_minutes"
              defaultValue={settings.daily_minutes}
              min={1}
              max={1440}
              required
            />
          </label>
          <label>
            Waktu rencana paket (WIB)
            <input
              name="package_time"
              type="time"
              defaultValue={settings.package_time}
              required
            />
          </label>
          <label>
            Sesi utama (WIB)
            <input
              type="time"
              name="main_time"
              defaultValue={settings.main_time}
              required
            />
          </label>
        </div>
        <p className="caption">
          Sesi pagi dan siang opsional. Mengubah sasaran tidak mengubah durasi
          tugas yang sudah direncanakan.
        </p>
        <button className="primary" disabled={busy}>
          Simpan preferensi
        </button>
      </form>
    </section>
  );
}
function ActiveSession({
  session,
  elapsed,
  busy,
  action,
}: {
  session: StudySession;
  elapsed: number;
  busy: boolean;
  action: (action: string, notes: string, complete: boolean) => Promise<void>;
}) {
  const [notes, setNotes] = useState(session.notes);
  const [complete, setComplete] = useState(false);
  const seconds = Math.floor(elapsed / 1000);
  return (
    <section className="active-session">
      <p className="eyebrow">
        {session.status === "paused" ? "SESI DIJEDA" : "SESI BERJALAN"} ·{" "}
        {sessionPeriod[session.classification]}
      </p>
      <h2>
        {session.subject_id} · {session.title}
      </h2>
      <div className="timer" role="timer" aria-label="Waktu belajar aktif">
        {String(Math.floor(seconds / 3600)).padStart(2, "0")}:
        {String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:
        {String(seconds % 60).padStart(2, "0")}
      </div>
      <p>
        Jeda sesuai kebutuhan. Waktu jeda tidak dihitung sebagai durasi belajar.
      </p>
      <label>
        Catatan sesi (disimpan saat jeda, lanjut, atau selesai)
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={4000}
        />
      </label>
      {session.task_id && (
        <label className="check-label">
          <input
            type="checkbox"
            checked={complete}
            onChange={(e) => setComplete(e.target.checked)}
          />
          Tandai tugas terkait selesai setelah sesi disimpan
        </label>
      )}
      <div className="toolbar">
        <button
          disabled={busy}
          onClick={() =>
            void action(
              session.status === "running" ? "pause" : "resume",
              notes,
              false,
            )
          }
        >
          {session.status === "running" ? "Jeda" : "Lanjutkan"}
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={() => void action("finish", notes, complete)}
        >
          Selesai dan simpan
        </button>
        <button
          disabled={busy}
          onClick={() => void action("discard", notes, false)}
        >
          Buang sesi
        </button>
      </div>
    </section>
  );
}
function SessionForm({
  tasks,
  selectedTask,
  busy,
  save,
}: {
  tasks: Task[];
  selectedTask: string | null;
  busy: boolean;
  save: (body: unknown, manual: boolean) => Promise<boolean>;
}) {
  const initial = tasks.find((t) => String(t.id) === selectedTask);
  const [taskId, setTaskId] = useState(initial ? String(initial.id) : "");
  const [subject, setSubject] = useState(initial?.subject_id || "PK");
  const [title, setTitle] = useState(initial?.title || "");
  const [manual, setManual] = useState(false);
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    const started = manual
      ? new Date(String(f.get("started_at")) + ":00+07:00")
      : null;
    if (started && Number.isNaN(started.valueOf())) {
      setError("Waktu mulai tidak valid.");
      return;
    }
    const body = {
      subject_id: subject,
      title,
      task_id: taskId ? Number(taskId) : null,
      notes: String(f.get("notes") || ""),
      request_key: requestKey,
      ...(manual
        ? {
            started_at: started!.toISOString(),
            minutes: Number(f.get("minutes")),
            complete_task: complete,
          }
        : {}),
    };
    const ok = await save(body, manual);
    if (ok) {
      setRequestKey(crypto.randomUUID());
      setTitle("");
    }
  }
  return (
    <section className="form-panel">
      <h2>{manual ? "Catat sesi di luar website" : "Mulai sesi belajar"}</h2>
      <div className="toolbar">
        <button
          aria-pressed={!manual}
          disabled={busy}
          onClick={() => setManual(false)}
        >
          Timer
        </button>
        <button
          aria-pressed={manual}
          disabled={busy}
          onClick={() => setManual(true)}
        >
          Entri manual
        </button>
      </div>
      <form onSubmit={(e) => void submit(e)}>
        <label>
          Tugas terencana
          <select
            aria-label="Tugas terencana"
            value={taskId}
            onChange={(e) => {
              setTaskId(e.target.value);
              const t = tasks.find((t) => String(t.id) === e.target.value);
              if (t) {
                setSubject(t.subject_id || "PK");
                setTitle(t.title);
              }
            }}
          >
            <option value="">Sesi mandiri</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.subject_id || "Lintas subtes"} · {t.title}
              </option>
            ))}
          </select>
        </label>
        <div className="form-grid">
          <SubjectSelect value={subject} onChange={setSubject} />
          <label>
            Topik
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
            />
          </label>
        </div>
        {manual && (
          <div className="form-grid">
            <label>
              Waktu mulai (WIB)
              <input name="started_at" type="datetime-local" required />
            </label>
            <label>
              Durasi belajar aktif (menit)
              <input name="minutes" type="number" min={1} max={1440} required />
            </label>
          </div>
        )}
        <label>
          Catatan opsional
          <textarea name="notes" maxLength={4000} />
        </label>
        {manual && taskId && (
          <label className="check-label">
            <input
              type="checkbox"
              checked={complete}
              onChange={(e) => setComplete(e.target.checked)}
            />
            Tandai tugas terkait selesai
          </label>
        )}
        <ErrorMessage error={error} />
        <p className="caption">
          Pagi, siang, atau malam ditentukan dari waktu mulai WIB. Tidak ada
          penilaian penguasaan otomatis.
        </p>
        <button className="primary" disabled={busy}>
          {busy
            ? "Menyimpan…"
            : manual
              ? "Simpan sesi manual"
              : "Mulai belajar"}
        </button>
      </form>
    </section>
  );
}
