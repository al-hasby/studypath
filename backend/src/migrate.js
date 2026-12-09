import { openDatabase } from "./db.js";
const db = openDatabase();
console.log("Database migrations complete.");
db.close();
