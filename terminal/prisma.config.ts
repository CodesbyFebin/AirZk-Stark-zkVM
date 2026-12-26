// Prisma 7 moved the datasource URL out of schema.prisma into this file.
// The runtime client gets its connection from the driver adapter in
// src/lib/server/db.ts; this is what the CLI uses for migrate and db push.
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // generate runs in CI before DATABASE_URL is set; fall back to the local path.
  datasource: { url: process.env.DATABASE_URL ?? "file:./prisma/airzk.db" },
});
