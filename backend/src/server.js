import { openDatabase } from "./db.js";
import { createApp } from "./app.js";
const db = openDatabase();
const app = await createApp(db);
const server = app.listen(
  Number(process.env.PORT || 3001),
  process.env.HOST || "127.0.0.1",
  () => console.log("StudyPath API listening"),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(() => {
      db.close();
      process.exit(0);
    }),
  );
