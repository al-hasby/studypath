import { api } from "./http";

export type Answer = string | string[] | null;
export type Attempt = {
  id: number;
  packageId: number;
  title: string;
  version: number;
  mode: "learning" | "exam";
  status: "running" | "paused" | "submitted" | "expired";
  startedAt: string;
  completedAt: string | null;
  elapsedMs: number;
  deadlineMs: number | null;
  serverNow: number;
  accuracy: number | null;
  correct: number | null;
  incorrect: number | null;
  unanswered: number | null;
  packageState: string;
};
export type Task = {
  id: number;
  date: string;
  title: string;
  completed: number;
};
export type Question = {
  id: number;
  position: number;
  subject: string;
  topic: string;
  difficulty: string;
  type: "single_choice" | "multiple_choice" | "numeric" | "short_answer";
  prompt: string;
  options: { id: string; text: string }[];
  passage: { id: string; title?: string; content: string } | null;
  answer: Answer;
  flagged: boolean;
  locked: boolean;
  revision: number;
  activeMs: number;
  correctAnswer?: Answer;
  explanation?: string;
  isCorrect?: boolean | null;
};
export const statusLabel: Record<Attempt["status"], string> = {
  running: "Sedang dikerjakan",
  paused: "Dijeda",
  submitted: "Selesai",
  expired: "Waktu habis",
};
export const isOpen = (item: Attempt) =>
  item.status === "running" || item.status === "paused";
export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Permintaan gagal.";
export const timeLabel = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
};
export const practiceGet = <T>(path: string, signal?: AbortSignal) =>
  api<T>("/practice" + path, { signal });
export const practiceWrite = <T>(
  csrf: string,
  path: string,
  body: unknown = {},
  method = "POST",
) =>
  api<T>("/practice" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    body: JSON.stringify(body),
  });
