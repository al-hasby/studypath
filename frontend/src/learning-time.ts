export const todayWib = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
export const addDays = (date: string, count: number) =>
  new Date(Date.parse(date + "T00:00:00Z") + count * 86400000)
    .toISOString()
    .slice(0, 10);
export const monday = (date: string) =>
  addDays(date, -(new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7);
export const elapsedAt = (
  elapsed: number,
  received: number,
  now: number,
  running: boolean,
) => elapsed + (running ? Math.max(0, now - received) : 0);
