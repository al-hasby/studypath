import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

const [, , expectedOrigin, action, destination] = process.argv;
const dataDir = "/opt/studypath/backend/data";
const path = process.env.DATABASE_PATH;
const port = Number(process.env.PORT || 3003);
const [nodeMajor, nodeMinor, nodePatch] = process.versions.node.split(".").map(Number);
if (
  nodeMajor !== 22 ||
  nodeMinor < 23 ||
  (nodeMinor === 23 && nodePatch < 5) ||
  process.env.NODE_ENV !== "production" ||
  process.env.COOKIE_SECURE !== "true" ||
  process.env.APP_ORIGIN !== expectedOrigin ||
  new URL(expectedOrigin).origin !== expectedOrigin ||
  !expectedOrigin.startsWith("https://") ||
  process.env.HOST !== "127.0.0.1" ||
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535 ||
  !path ||
  !isAbsolute(path) ||
  !resolve(path).startsWith(dataDir + sep) ||
  !(
    realpathSync(dirname(path)) === dataDir ||
    realpathSync(dirname(path)).startsWith(dataDir + sep)
  ) ||
  (existsSync(path) && !realpathSync(path).startsWith(dataDir + sep))
) {
  throw new Error(
    "Production configuration does not match the deployment settings.",
  );
}
if (action === "port") console.log(port);
else if (action === "backup") {
  if (!existsSync(path)) process.exit(0);
  if (!destination || existsSync(destination))
    throw new Error("Choose a new backup filename.");
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    // SQLite's backup API includes committed WAL content.
    await backup(db, destination);
  } finally {
    db.close();
  }
  const saved = new DatabaseSync(destination, { readOnly: true });
  try {
    if (saved.prepare("PRAGMA quick_check").get().quick_check !== "ok")
      throw new Error("Backup integrity check failed.");
  } finally {
    saved.close();
  }
}
