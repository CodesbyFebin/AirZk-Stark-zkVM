import { NextRequest, NextResponse } from "next/server";
import { dispatch } from "@/lib/server/actions";
import { normal } from "@/lib/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const action = body?.action;
  if (!action || typeof action !== "string") {
    return NextResponse.json({ error: "body must be { action, args }" }, { status: 400 });
  }
  try {
    const data = await dispatch(action, body.args ?? {});
    return NextResponse.json({ data: normal(data) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 400 });
  }
}
