// AirZk — Prisma singleton + gasless treasury bootstrap
import { PrismaClient } from "@prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PAYMASTER, ENTRY_POINT, BUNDLER } from "./erc4337";

// Prisma 7 takes the connection through a driver adapter rather than the schema.
const adapter = new PrismaLibSql({ url: process.env.DATABASE_URL ?? "file:./prisma/airzk.db" });

const g = globalThis as any;
export const db: PrismaClient = g.__airzkPrisma ?? new PrismaClient({ adapter });
if (!g.__airzkPrisma) g.__airzkPrisma = db;

export async function ensureGaslessState() {
  let st = await db.gaslessState.findUnique({ where: { id: "primary" } });
  if (!st) {
    st = await db.gaslessState.create({
      data: {
        id: "primary",
        paymaster: PAYMASTER,
        entryPoint: ENTRY_POINT,
        bundler: BUNDLER,
        treasuryWei: "10000000000000000000", // 10 ETH demo treasury (wei, stored as decimal string)
        sponsoredWei: "0",
        gasSponsoredEvm: 0,
        opsCount: 0,
      },
    });
  }
  return st;
}

/** Recursively convert BigInt → string so JSON responses serialize. */
export function normal<T>(obj: T): T {
  if (typeof obj === "bigint") return String(obj) as any;
  if (obj instanceof Date) return obj.toISOString() as T;
  if (Array.isArray(obj)) return obj.map(normal) as any;
  if (obj && typeof obj === "object") {
    const out: any = {};
    for (const [k, v] of Object.entries(obj as any)) out[k] = normal(v);
    return out;
  }
  return obj;
}
