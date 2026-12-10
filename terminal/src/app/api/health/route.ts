import { NextResponse } from "next/server";
import { db, ensureGaslessState } from "@/lib/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    await ensureGaslessState();
    return NextResponse.json({ status: "ok", service: "airzk-zkvm-host", version: "0.1.0", db: "up" });
  } catch (e: any) {
    return NextResponse.json({ status: "degraded", error: e?.message }, { status: 500 });
  }
}
