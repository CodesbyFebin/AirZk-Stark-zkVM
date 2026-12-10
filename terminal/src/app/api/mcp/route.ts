import { NextRequest, NextResponse } from "next/server";
import { mcpTools } from "@/lib/server/actions";
import { dispatch } from "@/lib/server/actions";
import { normal } from "@/lib/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    server: { name: "airzk-zkvm-host", version: "0.1.0", protocol: "GASLESS ETHEREUM" },
    transport: "POST /api/mcp { tool, args } or POST /api/actions { action, args }",
    tools: mcpTools(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data = await dispatch("mcp.call", { tool: body?.tool, args: body?.args ?? {} });
    return NextResponse.json({ data: normal(data) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 400 });
  }
}
