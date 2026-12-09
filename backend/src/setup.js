import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { openDatabase } from "./db.js";
import { createAccount } from "./auth.js";

async function secret(prompt) {
  if (!stdin.isTTY) throw new Error("Run setup in an interactive terminal.");
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let value = "";
    const cleanup = () => {
      stdin.off("data", input);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };
    const input = (chunk) => {
      for (const char of chunk) {
        if (char === "\u0003") {
          cleanup();
          reject(new Error("Cancelled"));
          return;
        }
        if (char === "\r" || char === "\n") {
          cleanup();
          resolve(value);
          return;
        }
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    stdin.on("data", input);
  });
}
const db = openDatabase();
try {
  if (db.prepare("SELECT 1 FROM users").get())
    throw new Error("Initial account already exists.");
  const rl = createInterface({ input: stdin, output: stdout });
  const username = await rl.question("Username: ");
  rl.close();
  const password = await secret("Password (12–128 characters, hidden): ");
  const confirmation = await secret("Confirm password: ");
  if (password !== confirmation) throw new Error("Passwords do not match.");
  await createAccount(db, username, password);
  console.log("Initial account created.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
