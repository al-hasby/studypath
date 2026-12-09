import { useCallback, useEffect, useRef, useState } from "react";
import { Flag } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ApiError } from "./http";
import { PracticeContent } from "./practice-content";
import {
  type Answer,
  type Attempt,
  type Question,
  type Task,
  errorMessage,
  isOpen,
  practiceGet,
  practiceWrite,
  statusLabel,
  timeLabel,
} from "./practice-api";

type NavQuestion = {
  id: number;
  position: number;
  answered: number;
  flagged: number;
  locked: number;
};
type Run = Attempt & {
  questions: NavQuestion[];
  currentQuestionId: number | null;
};
type Group = {
  label: string;
  correct: number;
  incorrect: number;
  unanswered: number;
  total: number;
};
type Results = Attempt & {
  questions: Question[];
  subjects: Group[];
  topics: Group[];
  tasks: Task[];
  sessionId: number | null;
};
const displayAnswer = (question: Question, answer: Answer) => {
  if (answer === null) return "Kosong";
  if (Array.isArray(answer)) return answer.join(", ");
  const option = question.options.find((option) => option.id === answer);
  return option ? option.id + ". " + option.text : answer;
};

export function PracticeRun({ csrf }: { csrf: string }) {
  const { attemptId } = useParams();
  return (
    <RunView key={attemptId} path={"/attempts/" + attemptId} csrf={csrf} />
  );
}
function RunView({ csrf, path }: { csrf: string; path: string }) {
  const navigate = useNavigate();
  const [run, setRun] = useState<Run | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [draft, setDraft] = useState<Answer>(null);
  const [flagged, setFlagged] = useState(false);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const [loadKey, setLoadKey] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  const [received, setReceived] = useState(() => Date.now());
  const [navOpen, setNavOpen] = useState(false);
  const pending = useRef<Promise<Question | null> | null>(null);
  const expired = useRef(false);
  const timeOffset = Math.max(0, clock - received);
  const left =
    run?.deadlineMs == null
      ? null
      : Math.max(0, run.deadlineMs - run.serverNow - timeOffset);
  const dirty =
    !!question &&
    (JSON.stringify(question.answer) !== JSON.stringify(draft) ||
      question.flagged !== flagged);

  useEffect(() => {
    const controller = new AbortController();
    practiceGet<Run>(path, controller.signal)
      .then((data) => {
        if (!isOpen(data)) {
          navigate("/latihan/hasil/" + data.id, { replace: true });
          return;
        }
        setRun(data);
        setReceived(Date.now());
        setClock(Date.now());
        setCurrent(
          (previous) =>
            previous ?? data.currentQuestionId ?? data.questions[0]?.id ?? null,
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(errorMessage(error));
      });
    return () => controller.abort();
  }, [path, loadKey, navigate]);
  useEffect(() => {
    if (!current) return;
    const controller = new AbortController();
    setQuestion(null);
    setSaveError("");
    setSaved("");
    practiceGet<Question>(path + "/questions/" + current, controller.signal)
      .then((item) => {
        setQuestion(item);
        setDraft(item.answer);
        setFlagged(item.flagged);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(errorMessage(error));
      });
    return () => controller.abort();
  }, [path, current, loadKey]);
  useEffect(() => {
    if (run?.status !== "running") return;
    const interval = window.setInterval(() => setClock(Date.now()), 500);
    return () => window.clearInterval(interval);
  }, [run?.status]);
  useEffect(() => {
    if (run?.status !== "running" || !current) return;
    function focus() {
      const questionId =
        document.visibilityState === "visible" ? current : null;
      void practiceWrite(csrf, path + "/focus", { questionId }, "PUT").catch(
        () => {},
      );
    }
    focus();
    const interval = window.setInterval(focus, 15000);
    document.addEventListener("visibilitychange", focus);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [run?.status, current, path, csrf]);
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const apply = useCallback((item: Question, submittedDraft?: Answer) => {
    setQuestion(item);
    setDraft((current) =>
      submittedDraft === undefined ||
      JSON.stringify(current) === JSON.stringify(submittedDraft)
        ? item.answer
        : current,
    );
    setFlagged(item.flagged);
    setRun((previous) =>
      previous
        ? {
            ...previous,
            questions: previous.questions.map((nav) =>
              nav.id === item.id
                ? {
                    ...nav,
                    answered: Number(item.answer !== null),
                    flagged: Number(item.flagged),
                    locked: Number(item.locked),
                  }
                : nav,
            ),
          }
        : null,
    );
  }, []);
  const save = useCallback(async () => {
    if (pending.current) return pending.current;
    if (!question || !dirty) return question;
    setSaving(true);
    setSaveError("");
    setSaved("");
    const body = {
      revision: question.revision,
      ...(!question.locked ? { answer: draft } : {}),
      flagged,
    };
    const endpoint = path + "/questions/" + question.id;
    const write = () => practiceWrite<Question>(csrf, endpoint, body, "PUT");
    const work = (async () => {
      try {
        const item = await write().catch((error) => {
          if (error instanceof ApiError && error.status < 500) throw error;
          return write();
        });
        apply(item, draft);
        setSaved("Jawaban tersimpan.");
        return item;
      } catch (error) {
        setSaveError(errorMessage(error));
        return null;
      } finally {
        setSaving(false);
        pending.current = null;
      }
    })();
    pending.current = work;
    return work;
  }, [question, dirty, draft, flagged, path, csrf, apply]);
  useEffect(() => {
    if (!dirty || saving || saveError || busy) return;
    const timer = window.setTimeout(() => void save(), 300);
    return () => window.clearTimeout(timer);
  }, [dirty, saving, saveError, busy, save]);
  useEffect(() => {
    if (left !== 0 || !run || expired.current) return;
    expired.current = true;
    practiceGet<Run>(path)
      .then((data) => {
        if (!isOpen(data))
          navigate("/latihan/hasil/" + data.id, { replace: true });
        else {
          expired.current = false;
          setReceived(Date.now());
          setRun(data);
        }
      })
      .catch((error) => {
        setError(errorMessage(error));
        expired.current = false;
      });
  }, [left, path, run, navigate]);

  async function go(id: number) {
    if (id === current || busy || saving) return;
    if (dirty && !(await save())) return;
    setNavOpen(false);
    setCurrent(id);
  }
  async function act(action: "pause" | "resume" | "submit" | "check") {
    if (!run) return;
    if (
      action === "submit" &&
      !window.confirm("Kumpulkan percobaan? Jawaban akan dikunci.")
    )
      return;
    if (
      action === "check" &&
      !window.confirm("Periksa soal ini? Jawaban akan dikunci.")
    )
      return;
    setBusy(true);
    setError("");
    try {
      const item = dirty ? await save() : question;
      if (dirty && !item) return;
      if (action === "check" && item) {
        apply(
          await practiceWrite<Question>(
            csrf,
            path + "/questions/" + item.id + "/check",
            { revision: item.revision },
          ),
        );
      } else if (action !== "check") {
        const next = await practiceWrite<Attempt>(csrf, path + "/" + action);
        if (!isOpen(next))
          navigate("/latihan/hasil/" + next.id, { replace: true });
        else {
          setRun({ ...run, ...next });
          setReceived(Date.now());
          setClock(Date.now());
        }
      }
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  const change = (value: Answer) => {
    setDraft(value);
    setSaveError("");
  };
  const navIndex =
    run?.questions.findIndex((item) => item.id === current) ?? -1;
  const disabled = busy || saving || run?.status !== "running" || left === 0;
  return (
    <div className="learning practice">
      <Link to="/latihan">Kembali ke pustaka</Link>
      {error && (
        <div role="alert" className="error">
          {error}{" "}
          <button
            onClick={() => {
              setError("");
              setLoadKey((n) => n + 1);
            }}
          >
            Muat ulang
          </button>
        </div>
      )}
      {!run && !error && <p role="status">Memuat percobaan…</p>}
      {run && (
        <>
          <div className="daily-intro">
            <div>
              <p className="eyebrow">
                {run.mode === "exam" ? "MODE UJIAN" : "MODE BELAJAR"} · VERSI{" "}
                {run.version}
              </p>
              <h2>{run.title}</h2>
              <p>{statusLabel[run.status]}</p>
            </div>
            <div className="practice-clock">
              <span>{left === null ? "Waktu aktif" : "Sisa waktu"}</span>
              <strong role="timer">
                {timeLabel(
                  left ??
                    run.elapsedMs + (run.status === "running" ? timeOffset : 0),
                )}
              </strong>
            </div>
          </div>
          <div className="toolbar">
            {run.mode === "learning" && (
              <button
                disabled={busy || saving}
                onClick={() =>
                  void act(run.status === "paused" ? "resume" : "pause")
                }
              >
                {run.status === "paused" ? "Lanjutkan" : "Jeda"}
              </button>
            )}
            <button
              className="primary"
              disabled={busy || saving || left === 0}
              onClick={() => void act("submit")}
            >
              Kumpulkan
            </button>
          </div>
          {run.status === "paused" ? (
            <p role="status">
              Percobaan dijeda. Lanjutkan untuk menjawab soal.
            </p>
          ) : (
            <>
              <div className="practice-workspace">
                <div className="practice-main">
                  {question ? (
                    <article
                      className={
                        question.passage
                          ? "practice-question practice-split"
                          : "practice-question"
                      }
                    >
                      {question.passage && (
                        <aside className="practice-passage" aria-label="Bacaan">
                          <h3>{question.passage.title || "Bacaan"}</h3>
                          <PracticeContent text={question.passage.content} />
                        </aside>
                      )}
                      <div>
                        <p className="eyebrow">
                          SOAL {question.position} DARI {run.questions.length} ·{" "}
                          {question.subject}
                        </p>
                        <h3>{question.topic}</h3>
                        <PracticeContent text={question.prompt} />
                        <fieldset
                          disabled={busy || left === 0 || question.locked}
                        >
                          <legend>
                            Jawaban{" "}
                            {question.type === "multiple_choice"
                              ? "(pilih semua yang sesuai)"
                              : ""}
                          </legend>
                          {question.options.map((option) => {
                            const multiple =
                              question.type === "multiple_choice";
                            const values = Array.isArray(draft) ? draft : [];
                            return (
                              <label
                                className="practice-option"
                                key={option.id}
                              >
                                <input
                                  disabled={saving}
                                  type={multiple ? "checkbox" : "radio"}
                                  name={"question-" + question.id}
                                  checked={
                                    multiple
                                      ? values.includes(option.id)
                                      : draft === option.id
                                  }
                                  onChange={(e) =>
                                    change(
                                      multiple
                                        ? e.target.checked
                                          ? [...values, option.id].sort()
                                          : values.filter(
                                              (id) => id !== option.id,
                                            )
                                        : option.id,
                                    )
                                  }
                                />
                                <div>
                                  <strong>{option.id}.</strong>{" "}
                                  <PracticeContent text={option.text} />
                                </div>
                              </label>
                            );
                          })}
                          {!question.options.length && (
                            <input
                              aria-label="Isi jawaban"
                              type="text"
                              inputMode={
                                question.type === "numeric" ? "decimal" : "text"
                              }
                              maxLength={200}
                              disabled={busy || question.locked || left === 0}
                              value={typeof draft === "string" ? draft : ""}
                              onChange={(e) => change(e.target.value || null)}
                            />
                          )}
                          {draft !== null && (
                            <button onClick={() => change(null)}>
                              Hapus jawaban
                            </button>
                          )}
                        </fieldset>
                        <div className="toolbar">
                          <button
                            aria-pressed={flagged}
                            disabled={disabled}
                            onClick={() => {
                              setFlagged(!flagged);
                              setSaveError("");
                            }}
                          >
                            <Flag size={16} aria-hidden="true" />
                            {flagged ? "Hapus tanda ragu" : "Tandai ragu"}
                          </button>
                          {run.mode === "learning" && !question.locked && (
                            <button
                              disabled={
                                disabled ||
                                draft === null ||
                                draft === "" ||
                                (Array.isArray(draft) && !draft.length)
                              }
                              onClick={() => void act("check")}
                            >
                              Periksa dan kunci
                            </button>
                          )}
                        </div>
                        {saveError ? (
                          <p role="alert" className="error">
                            {saveError}{" "}
                            <button
                              disabled={saving || left === 0}
                              onClick={() => void save()}
                            >
                              Simpan ulang
                            </button>
                          </p>
                        ) : (
                          <p role="status" className="caption">
                            {saving ? "Menyimpan…" : saved}
                          </p>
                        )}
                        {question.locked && <Review question={question} />}
                      </div>
                    </article>
                  ) : (
                    !error && <p role="status">Memuat soal…</p>
                  )}
                  <div className="toolbar practice-step">
                    <button
                      disabled={navIndex <= 0 || busy || saving}
                      onClick={() => void go(run.questions[navIndex - 1].id)}
                    >
                      Sebelumnya
                    </button>
                    <button
                      disabled={
                        navIndex < 0 ||
                        navIndex >= run.questions.length - 1 ||
                        busy ||
                        saving
                      }
                      onClick={() => void go(run.questions[navIndex + 1].id)}
                    >
                      Berikutnya
                    </button>
                  </div>
                </div>
                <aside className="practice-nav">
                  <h3>Daftar soal</h3>
                  <button
                    className="practice-nav-toggle"
                    aria-expanded={navOpen}
                    onClick={() => setNavOpen(!navOpen)}
                  >
                    {navOpen ? "Tutup daftar soal" : "Tampilkan daftar soal"}
                  </button>
                  <div
                    className={navOpen ? "practice-grid open" : "practice-grid"}
                  >
                    {run.questions.map((item) => (
                      <button
                        key={item.id}
                        aria-current={item.id === current ? "step" : undefined}
                        aria-label={`Soal ${item.position}, ${item.answered ? "terjawab" : "kosong"}${item.flagged ? ", ragu" : ""}${item.locked ? ", dikunci" : ""}`}
                        disabled={busy || saving}
                        onClick={() => void go(item.id)}
                      >
                        {item.position}
                        {item.flagged ? (
                          <Flag size={13} aria-hidden="true" />
                        ) : null}
                        <small>
                          {item.locked
                            ? "Kunci"
                            : item.answered
                              ? "Isi"
                              : "Kosong"}
                        </small>
                      </button>
                    ))}
                  </div>
                </aside>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Review({ question }: { question: Question }) {
  return (
    <section className="practice-review">
      <h3>
        {question.isCorrect === null
          ? "Tidak dijawab"
          : question.isCorrect
            ? "Benar"
            : "Keliru"}
        {question.flagged ? " · Ditandai ragu" : ""}
      </h3>
      <p>Jawaban Anda</p>
      <PracticeContent text={displayAnswer(question, question.answer)} />
      <p>
        {question.type === "short_answer" || question.type === "numeric"
          ? "Jawaban yang diterima"
          : "Kunci jawaban"}
      </p>
      <PracticeContent
        text={displayAnswer(question, question.correctAnswer ?? null)}
      />
      <p>Pembahasan</p>
      <PracticeContent text={question.explanation ?? ""} />
    </section>
  );
}

export function PracticeResults({ csrf }: { csrf: string }) {
  const { attemptId } = useParams();
  return (
    <ResultsView csrf={csrf} key={attemptId} path={"/attempts/" + attemptId} />
  );
}
function ResultsView({ csrf, path }: { csrf: string; path: string }) {
  const [params] = useSearchParams();
  const selectedQuestion = Number(params.get("soal"));
  const [result, setResult] = useState<Results | null>(null);
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<number[]>([]);
  const [subject, setSubject] = useState("");
  const [record, setRecord] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const [examMinutes, setExamMinutes] = useState(30);
  const [retryKey] = useState(() => crypto.randomUUID());
  const navigate = useNavigate();
  useEffect(() => {
    const controller = new AbortController();
    practiceGet<Results>(path + "/results", controller.signal)
      .then((data) => {
        setResult(data);
        setSubject(data.subjects[0]?.label || "");
        setExamMinutes(
          data.deadlineMs === null
            ? 30
            : Math.max(
                1,
                Math.round(
                  (data.deadlineMs - Date.parse(data.startedAt)) / 60000,
                ),
              ),
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(errorMessage(error));
      });
    return () => controller.abort();
  }, [path, reload]);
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
  const visible =
    result?.questions.filter(
      (q) =>
        filter === "all" ||
        (filter === "flagged" && q.flagged) ||
        (filter === "correct" && q.isCorrect === true) ||
        (filter === "incorrect" && q.isCorrect === false) ||
        (filter === "unanswered" && q.isCorrect === null),
    ) ?? [];
  return (
    <div className="learning practice">
      <Link to="/latihan">Kembali ke pustaka</Link>
      {error && (
        <p role="alert" className="error">
          {error}{" "}
          {!result && (
            <button
              onClick={() => {
                setError("");
                setReload((n) => n + 1);
              }}
            >
              Coba lagi
            </button>
          )}
        </p>
      )}
      {!result && !error && <p role="status">Memuat hasil…</p>}
      {result && (
        <>
          <div className="daily-intro">
            <div>
              <p className="eyebrow">HASIL LATIHAN · VERSI {result.version}</p>
              <h2>{result.title}</h2>
              <p>
                {statusLabel[result.status]} · {timeLabel(result.elapsedMs)}{" "}
                waktu aktif
              </p>
            </div>
          </div>
          <div className="facts">
            {[
              ["Benar", result.correct],
              ["Keliru", result.incorrect],
              ["Kosong", result.unanswered],
              ["Akurasi latihan", result.accuracy?.toFixed(1) + "%"],
            ].map(([label, value]) => (
              <section key={label}>
                <p>{label}</p>
                <strong>{value}</strong>
              </section>
            ))}
          </div>
          <div className="practice-breakdown">
            {[
              ["Per subtes", result.subjects],
              ["Per topik", result.topics],
            ].map(([label, groups]) => (
              <section key={label as string}>
                <h3>{label as string}</h3>
                <ul>
                  {(groups as Group[]).map((g) => (
                    <li key={g.label}>
                      <strong>{g.label}</strong> · {g.correct}/{g.total} benar ·{" "}
                      {g.incorrect} keliru · {g.unanswered} kosong
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <section className="form-panel">
            <h3>Catat kegiatan belajar</h3>
            {result.tasks.map((task) => (
              <label className="check-label" key={task.id}>
                <input
                  type="checkbox"
                  disabled={!!task.completed || busy}
                  checked={!!task.completed || selected.includes(task.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, task.id]
                        : selected.filter((id) => id !== task.id),
                    )
                  }
                />
                {task.title} · {task.date}
                {task.completed ? " · Selesai" : ""}
              </label>
            ))}
            {result.sessionId ? (
              <p>Durasi sudah dicatat di Sesi Belajar.</p>
            ) : (
              <label className="check-label">
                <input
                  type="checkbox"
                  disabled={!result.elapsedMs || busy}
                  checked={record}
                  onChange={(e) => setRecord(e.target.checked)}
                />
                Catat durasi latihan
              </label>
            )}
            {record && !result.sessionId && (
              <label>
                Subtes untuk catatan durasi
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                >
                  {result.subjects.map((g) => (
                    <option key={g.label}>{g.label}</option>
                  ))}
                </select>
              </label>
            )}
            <button
              disabled={busy || (!selected.length && !record)}
              onClick={() =>
                void action(async () => {
                  const updated = await practiceWrite<{
                    sessionId: number | null;
                    tasks: Task[];
                  }>(csrf, path + "/integrate", {
                    completeTaskIds: selected,
                    recordDuration: record,
                    subject,
                  });
                  setResult({ ...result, ...updated });
                  setSelected([]);
                  setRecord(false);
                  setMessage("Kegiatan belajar tersimpan.");
                })
              }
            >
              Simpan kegiatan
            </button>
            {message && <p role="status">{message}</p>}
          </section>
          {result.packageState === "active" && (
            <form
              className="toolbar"
              onSubmit={(e) => {
                e.preventDefault();
                void action(async () => {
                  const attempt = await practiceWrite<Attempt>(
                    csrf,
                    "/packages/" + result.packageId + "/attempts",
                    {
                      mode: result.mode,
                      requestKey: retryKey,
                      ...(result.mode === "exam"
                        ? { minutes: examMinutes }
                        : {}),
                    },
                  );
                  navigate("/latihan/percobaan/" + attempt.id);
                });
              }}
            >
              {result.mode === "exam" && (
                <label>
                  Batas waktu ulang (menit)
                  <input
                    required
                    type="number"
                    min={1}
                    max={360}
                    value={examMinutes || ""}
                    onChange={(e) => setExamMinutes(Number(e.target.value))}
                  />
                </label>
              )}
              <button className="primary" disabled={busy}>
                Ulangi latihan
              </button>
            </form>
          )}
          <section>
            <label>
              Filter pembahasan
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">Semua soal</option>
                <option value="incorrect">Keliru</option>
                <option value="unanswered">Kosong</option>
                <option value="correct">Benar</option>
                <option value="flagged">Ditandai ragu</option>
              </select>
            </label>
            {visible.length ? (
              visible.map((q) => (
                <details
                  className="practice-package"
                  key={q.id}
                  open={q.id === selectedQuestion ? true : undefined}
                >
                  <summary>
                    Soal {q.position} · {q.subject} · {q.topic} ·{" "}
                    {q.isCorrect === null
                      ? "Kosong"
                      : q.isCorrect
                        ? "Benar"
                        : "Keliru"}
                    {q.flagged ? " · Ragu" : ""}
                  </summary>
                  {q.passage && <PracticeContent text={q.passage.content} />}
                  <PracticeContent text={q.prompt} />
                  {q.options.length > 0 && (
                    <ul>
                      {q.options.map((option) => (
                        <li key={option.id}>
                          <strong>{option.id}.</strong>{" "}
                          <PracticeContent text={option.text} />
                        </li>
                      ))}
                    </ul>
                  )}
                  <Review question={q} />
                  {q.isCorrect !== true && (
                    <Link
                      to={"/error-log?percobaan=" + result.id + "&soal=" + q.id}
                    >
                      Catat kesalahan
                    </Link>
                  )}
                </details>
              ))
            ) : (
              <p className="empty-copy">
                Tidak ada soal yang cocok dengan filter.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
