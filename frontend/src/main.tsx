import React, { createContext, useContext, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  NavLink,
  Outlet,
  useLocation,
} from "react-router";
import {
  BookOpen,
  House,
  CalendarDays,
  Timer,
  ListChecks,
  ClipboardList,
  BookX,
  Repeat2,
  ChartNoAxesCombined,
  NotebookPen,
  Settings,
  LogOut,
  Menu,
  ArrowRight,
} from "lucide-react";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "./styles.css";
import "./practice.css";
import { api } from "./http";
import { LearningPage } from "./learning";
import { PracticeImport, PracticeLibrary } from "./practice-library";
import {
  AnalyticsPage,
  ErrorsPage,
  NotesPage,
  ReviewsPage,
  TryoutPage,
} from "./study-tools";
const PracticeRun = React.lazy(() =>
  import("./practice-run").then((module) => ({ default: module.PracticeRun })),
);
const PracticeResults = React.lazy(() =>
  import("./practice-run").then((module) => ({
    default: module.PracticeResults,
  })),
);

type Session = { user: { username: string }; csrfToken: string };
const Auth = createContext<{
  session: Session | null;
  setSession: (session: Session | null) => void;
}>({ session: null, setSession: () => {} });
const navigation = [
  ["", "Beranda", House],
  ["rencana", "Rencana Belajar", CalendarDays],
  ["sesi", "Sesi Belajar", Timer],
  ["roadmap", "Peta Belajar", BookOpen],
  ["latihan", "Latihan Soal", ListChecks],
  ["tryout", "Tryout", ClipboardList],
  ["error-log", "Catatan Kesalahan", BookX],
  ["review", "Tinjauan Ulang", Repeat2],
  ["analitik", "Analitik", ChartNoAxesCombined],
  ["catatan", "Catatan", NotebookPen],
  ["pengaturan", "Pengaturan", Settings],
] as const;
function State({
  message,
  error = false,
  retry,
}: {
  message: string;
  error?: boolean;
  retry?: () => void;
}) {
  return (
    <div className="state" role={error ? "alert" : "status"}>
      <BookOpen size={28} aria-hidden="true" />
      <p>{message}</p>
      {retry && <button onClick={retry}>Coba lagi</button>}
    </div>
  );
}
function Login() {
  const { session, setSession } = useContext(Auth);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (session) return <Navigate to="/" replace />;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      setSession(
        await api<Session>("/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            username: form.get("username"),
            password: form.get("password"),
          }),
        }),
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : "Tidak dapat masuk.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <section className="login-intro">
        <a className="brand" href="/">
          <BookOpen aria-hidden="true" /> StudyPath
        </a>
        <p className="eyebrow">RUANG BELAJAR PRIBADI · SNBT 2027</p>
        <h1>
          Belajar terarah.
          <br />
          Satu hari setiap kali.
        </h1>
        <p>
          Menuju S1 Statistika
          <br />
          Universitas Padjadjaran.
        </p>
        <span className="edition">01 / Fondasi belajar</span>
      </section>
      <section className="login-form">
        <p className="eyebrow">SELAMAT DATANG KEMBALI</p>
        <h2>Masuk ke ruang belajar</h2>
        <p>Gunakan akun pribadi yang telah disiapkan.</p>
        <form onSubmit={submit}>
          <label htmlFor="username">Nama pengguna</label>
          <input
            id="username"
            name="username"
            autoComplete="username"
            required
            minLength={3}
            maxLength={64}
          />
          <label htmlFor="password">Kata sandi</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={128}
          />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? "Memeriksa akun…" : "Masuk"}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </form>
        <small>Akun tunggal. Pendaftaran publik tidak tersedia.</small>
      </section>
    </main>
  );
}
function Shell() {
  const { session, setSession } = useContext(Auth);
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setMenu(false);
  }, [location.pathname]);
  useEffect(() => {
    if (!menu) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);
  if (!session) return <Navigate to="/login" replace />;
  const title =
    navigation.find(
      ([path]) =>
        `/${path}` === location.pathname ||
        (path && location.pathname.startsWith(`/${path}/`)),
    )?.[1] || "Halaman tidak ditemukan";
  async function logout() {
    setBusy(true);
    try {
      await api("/auth/logout", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": session!.csrfToken,
        },
        body: "{}",
      });
      setSession(null);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app">
      <a className="skip" href="#content">
        Lewati navigasi
      </a>
      <aside id="mobile-menu" className={menu ? "sidebar open" : "sidebar"}>
        <NavLink to="/" className="brand">
          <BookOpen aria-hidden="true" /> StudyPath
        </NavLink>
        <p className="eyebrow">SNBT 2027</p>
        <nav aria-label="Navigasi utama">
          {navigation.map(([path, label, Icon]) => (
            <NavLink
              end
              to={`/${path}`}
              key={path}
              onClick={() => setMenu(false)}
            >
              <Icon size={19} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <strong>Statistika UNPAD</strong>
          <small>Langkah kecil, arah yang jelas.</small>
          <button onClick={logout} disabled={busy}>
            <LogOut size={17} aria-hidden="true" />
            {busy ? "Keluar…" : "Keluar"}
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span>Ruang belajar / {title}</span>
          <span className="account">{session.user.username}</span>
          <button
            className="menu-toggle"
            aria-expanded={menu}
            aria-controls="mobile-menu"
            onClick={() => setMenu(!menu)}
          >
            <Menu size={18} /> Menu
          </button>
        </header>
        <main id="content" tabIndex={-1}>
          <div className="page-heading">
            <p className="eyebrow">STUDYPATH / 2027</p>
            <h1>{title}</h1>
          </div>
          <React.Suspense fallback={<p role="status">Memuat halaman…</p>}>
            <Outlet />
          </React.Suspense>
        </main>
      </div>
      <nav className="bottom-nav" aria-label="Navigasi seluler">
        {[...navigation.slice(0, 3), navigation[4]].map(
          ([path, label, Icon]) => (
            <NavLink end to={`/${path}`} key={path}>
              <Icon size={20} aria-hidden="true" />
              <span>
                {label === "Rencana Belajar"
                  ? "Rencana"
                  : label === "Sesi Belajar"
                    ? "Sesi"
                    : label === "Latihan Soal"
                      ? "Latihan"
                      : label}
              </span>
            </NavLink>
          ),
        )}
        <button aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Menu size={20} />
          <span>Menu</span>
        </button>
      </nav>
    </div>
  );
}
function EmptyPage() {
  const path = useLocation().pathname;
  const title = navigation.find(([slug]) => `/${slug}` === path)?.[1];
  return (
    <section className="panel empty">
      <BookOpen size={32} aria-hidden="true" />
      <h2>
        {title
          ? `Belum ada data ${title.toLowerCase()}`
          : "Halaman tidak ditemukan"}
      </h2>
      <p>
        {title
          ? "Ruang ini telah disiapkan. Pencatatan dan pengelolaan tersedia pada fase berikutnya."
          : "Kembali ke beranda untuk melanjutkan."}
      </p>
      <NavLink to="/">Kembali ke Beranda</NavLink>
    </section>
  );
}
function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch("/api/auth/session", { credentials: "same-origin" })
      .then(async (response) => {
        if (response.status === 401) return null;
        if (!response.ok) throw new Error("Server tidak dapat dihubungi.");
        return response.json() as Promise<Session>;
      })
      .then((session) => {
        if (active) {
          setSession(session);
          setError("");
        }
      })
      .catch(() => {
        if (active)
          setError(
            "Tidak dapat menghubungi server. Periksa koneksi lalu coba lagi.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  if (loading) return <State message="Memeriksa sesi…" />;
  if (error)
    return (
      <State message={error} error retry={() => setAttempt(attempt + 1)} />
    );
  return (
    <Auth.Provider value={{ session, setSession }}>
      <Routes>
        <Route path="login" element={<Login />} />
        <Route element={<Shell />}>
          <Route
            index
            element={
              <LearningPage
                page="dashboard"
                csrf={session?.csrfToken || ""}
                username={session?.user.username || ""}
              />
            }
          />
          <Route
            path="pengaturan"
            element={
              <LearningPage page="settings" csrf={session?.csrfToken || ""} />
            }
          />
          <Route
            path="rencana"
            element={
              <LearningPage page="planner" csrf={session?.csrfToken || ""} />
            }
          />
          <Route
            path="sesi"
            element={
              <LearningPage page="session" csrf={session?.csrfToken || ""} />
            }
          />
          <Route
            path="roadmap"
            element={
              <LearningPage page="roadmap" csrf={session?.csrfToken || ""} />
            }
          />
          <Route
            path="latihan"
            element={<PracticeLibrary csrf={session?.csrfToken || ""} />}
          />
          <Route
            path="latihan/impor"
            element={<PracticeImport csrf={session?.csrfToken || ""} />}
          />
          <Route
            path="latihan/percobaan/:attemptId"
            element={<PracticeRun csrf={session?.csrfToken || ""} />}
          />
          <Route
            path="latihan/hasil/:attemptId"
            element={<PracticeResults csrf={session?.csrfToken || ""} />}
          />
          <Route
            path="tryout"
            element={<TryoutPage csrf={session?.csrfToken || ""} />}
          />
          <Route
            path="error-log"
            element={<ErrorsPage csrf={session?.csrfToken || ""} />}
          />
          <Route
            path="review"
            element={<ReviewsPage csrf={session?.csrfToken || ""} />}
          />
          <Route path="analitik" element={<AnalyticsPage />} />
          <Route
            path="catatan"
            element={<NotesPage csrf={session?.csrfToken || ""} />}
          />
          <Route path="*" element={<EmptyPage />} />
        </Route>
      </Routes>
    </Auth.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
