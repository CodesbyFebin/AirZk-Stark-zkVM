import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";

const url = process.env.DATABASE_URL;
const path = url?.startsWith("file:") ? url.slice(5) : "";
if (!isAbsolute(path) || /[?#]/.test(path)) {
  throw new Error("Set DATABASE_URL to file:/absolute/path/to/airzk.sqlite");
}
if (existsSync(path)) {
  console.log("Database already exists. Use Prisma migrations for schema updates.");
  process.exit(0);
}
mkdirSync(dirname(path), { recursive: true });
const db = new DatabaseSync(path);
try {
  db.exec("BEGIN IMMEDIATE");
  db.exec(readFileSync(new URL("../prisma/bootstrap.sql", import.meta.url), "utf8"));
  db.exec("COMMIT");
} finally {
  db.close();
}
console.log("AirZk SQLite database initialized");
