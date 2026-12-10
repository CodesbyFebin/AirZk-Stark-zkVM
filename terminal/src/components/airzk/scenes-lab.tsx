"use client";
// AirZk — Proof Lab (real receipts from SQLite, real proof bytes, real verification)
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ShieldCheck, RefreshCw, Play, FlaskConical, Lock, Activity } from "lucide-react";
import { api } from "@/lib/client/api";
import { ReceiptSummary, GOLD, GOLD2, GOLD3, MUTED, LINE, GREEN, RED, shortHash, PipelineStage } from "./consts";

export function ProofLab({ onCustomize, focusReceiptId }: { onCustomize: () => void; focusReceiptId?: string | null }) {
  const [receipts, setReceipts] = useState<ReceiptSummary[]>([]);
  const [selected, setSelected] = useState<ReceiptSummary | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyPct, setVerifyPct] = useState(0);
  const [verifyResult, setVerifyResult] = useState<any>(null);
  const [stream, setStream] = useState<{ time: string; kind: string; msg: string }[]>([]);
  const [clock, setClock] = useState(new Date());
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async (selectId?: string) => {
    setLoading(true);
    try {
      const r = await api<{ receipts: ReceiptSummary[] }>("proof.list", { limit: 12 });
      setReceipts(r.receipts);
      const target = selectId ? r.receipts.find((x) => x.id === selectId) ?? r.receipts[0] : selected ?? r.receipts[0];
      if (target) await selectReceipt(target);
    } catch {} finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const selectReceipt = async (r: ReceiptSummary) => {
    setSelected(r);
    setVerifyResult(null);
    setVerifyPct(0);
    try {
      const d = await api<any>("proof.detail", { id: r.id });
      setDetail(d);
    } catch {}
  };

  useEffect(() => { void refresh(focusReceiptId ?? undefined); /* eslint-disable-next-line */ }, [focusReceiptId]);
  useEffect(() => { const t = setInterval(() => setClock(new Date()), 1000); return () => clearInterval(t); }, []);

  const runVerify = async () => {
    if (!selected || verifying) return;
    setVerifying(true);
    setVerifyResult(null);
    setStream([]);
    const t0 = performance.now();
    // animate constraint progress while the server verifies
    const anim = setInterval(() => setVerifyPct((p) => Math.min(96, p + 3)), 60);
    try {
      const v = await api<any>("proof.verify", { receiptId: selected.id });
      clearInterval(anim);
      setVerifyPct(100);
      setVerifyResult(v);
      const now = new Date().toTimeString().slice(0, 8);
      const logs: { time: string; kind: string; msg: string }[] = [];
      if (v.mode === "AIR-STARK") {
        logs.push({ time: now, kind: "INIT", msg: `verify ${v.label} · backend ${v.backend} · ${v.verifyMs} ms` });
        (v.queryResults ?? []).slice(0, 6).forEach((q: any) => logs.push({ time: now, kind: q.pathOk ? "OK" : "FAIL", msg: `query row ${q.idx} — merkle path ${q.pathOk ? "reaches root" : "BROKEN"}` }));
        (v.checks ?? []).filter((c: any) => !c.pass).slice(0, 4).forEach((c: any) => logs.push({ time: now, kind: "FAIL", msg: `constraint ${c.index} violated at row ${c.at}` }));
        logs.push({ time: now, kind: v.valid ? "OK" : "FAIL", msg: `${v.constraintsPassed}/33 constraints · ${v.queriesChecked} paths · ${v.valid ? "PROOF VALID" : "PROOF INVALID"}` });
      } else {
        logs.push({ time: now, kind: v.valid ? "OK" : "FAIL", msg: `DATA-INTEGRITY binding ${v.valid ? "verified" : "INVALID"} — commitment ${shortHash(v.commitment, 16)}` });
      }
      setStream(logs);
    } catch (e: any) {
      clearInterval(anim);
      setStream([{ time: new Date().toTimeString().slice(0, 8), kind: "FAIL", msg: e?.message ?? String(e) }]);
    } finally {
      setVerifying(false);
      void t0;
    }
  };

  // real proof bytes → hex viewer rows
  const hexRows = React.useMemo(() => {
    const hexStr = detail?.proofHex ?? "";
    const rows: { addr: string; bytes: string[]; ascii: string }[] = [];
    for (let off = 0; off < hexStr.length; off += 32) {
      const chunk = hexStr.slice(off, off + 32);
      const bytes: string[] = [];
      let ascii = "";
      for (let i = 0; i < chunk.length; i += 2) {
        const b = parseInt(chunk.slice(i, i + 2), 16);
        bytes.push(b.toString(16).toUpperCase().padStart(2, "0"));
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : ".";
      }
      while (bytes.length < 16) bytes.push("  ");
      rows.push({ addr: (off / 2).toString(16).toUpperCase().padStart(4, "0"), bytes, ascii });
    }
    return rows.slice(0, 200);
  }, [detail]);

  const crypt = (detail?.proofHex ?? "0".repeat(512)).match(/../g)?.map((h: string) => (parseInt(h, 16) + 16).toString(16).toUpperCase()[0] ?? "0").join(" ") ?? "";

  return (
    <main className="flex flex-1 flex-col gap-4">
      <div className="rounded-2xl border bg-black/90 p-3 sm:p-4" style={{ borderColor: LINE }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-extrabold tracking-[0.15em] sm:text-2xl" style={{ color: GOLD }}>PROOF LAB · STARK FORENSICS</h1>
            <p className="mt-1 text-[11px] tracking-[0.25em]" style={{ color: GOLD2 }}>INSPECT · VERIFY · AUDIT — REAL BYTES FROM SQLITE</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={onCustomize} className="hover-glow rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}>[ OPEN AIRZK ]</button>
            <button onClick={() => void refresh()} className="hover-glow flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}>
              <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> REFRESH
            </button>
            <span className="rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: "rgba(255,194,75,0.15)", color: GOLD2 }}>{clock.toTimeString().slice(0, 8)}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section aria-label="Archive browser" className="rounded-2xl border bg-[#0A0800]/80 p-3" style={{ borderColor: LINE }}>
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold tracking-widest" style={{ color: GOLD }}>PROOF ARCHIVE</h2>
            <span className="text-[10px]" style={{ color: MUTED }}>{receipts.length} RECEIPTS</span>
          </div>
          <div className="mt-3 space-y-2">
            {receipts.map((r) => {
              const sel = selected?.id === r.id;
              return (
                <button key={r.id} onClick={() => void selectReceipt(r)} aria-pressed={sel} className="hover-glow w-full rounded-xl border p-2.5 text-left" style={{ borderColor: sel ? GOLD : LINE, background: sel ? "rgba(255,194,75,0.14)" : "rgba(0,0,0,0.35)" }}>
                  <p className="text-[11px] font-extrabold" style={{ color: sel ? "#000" : GOLD }}>{r.label}</p>
                  <p className="text-[10px]" style={{ color: sel ? "#5A4300" : MUTED }}>
                    <span style={{ color: r.kind === "AIR-STARK" ? (sel ? "#000" : GOLD2) : (sel ? "#000" : GOLD3) }}>{r.kind}</span> · {r.backend} · {r.steps} steps · {r.proveMs}ms · {r.sizeBytes}B
                  </p>
                </button>
              );
            })}
            {!receipts.length && <p className="text-[12px]" style={{ color: MUTED }}>no receipts yet — run `prove` in the terminal</p>}
          </div>
        </section>

        <section aria-label="Verification" className="rounded-2xl border bg-[#0A0800]/80 p-3" style={{ borderColor: LINE }}>
          <h2 className="text-xs font-extrabold tracking-widest" style={{ color: GOLD }}>VERIFY · {(selected?.label ?? "—").toUpperCase()}</h2>
          <div className="mt-3 h-[110px] overflow-hidden rounded-lg border bg-black/60 p-2" style={{ borderColor: LINE }} aria-hidden="true">
            <p className="crypt-scroll whitespace-nowrap font-mono text-[11px] leading-[1.9]" style={{ color: GOLD }}>{crypt.slice(0, 160)} {crypt.slice(0, 160)}</p>
            <p className="whitespace-nowrap font-mono text-[11px] leading-[1.9]" style={{ color: MUTED }}>FRI PATHS · {(detail?.proofHex ?? "").match(/../g)?.slice(0, 48).map((h: string) => ((parseInt(h, 16) % 16)).toString(16).toUpperCase()).join(" ")}</p>
          </div>
          <div className="mt-3">
            <div className="flex justify-between text-[11px]">
              <span style={{ color: MUTED }}>CONSTRAINTS</span>
              <span style={{ color: GOLD }}>{verifyResult?.constraintsPassed ?? 0}/33</span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[#2A1F00]">
              <div className="h-full transition-all" style={{ width: `${verifyPct}%`, background: verifyResult && !verifyResult.valid ? "#FF5F57" : GOLD }} />
            </div>
          </div>
          <button onClick={() => void runVerify()} disabled={!selected || verifying} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-[12px] font-black text-black disabled:opacity-50" style={{ background: verifying ? GOLD3 : GOLD }}>
            <Play size={13} /> {verifying ? "VERIFYING…" : "RUN VERIFY (SERVER)"}
          </button>
          {verifyResult && (
            <p className="mt-2 text-[12px] font-bold" style={{ color: verifyResult.valid ? GREEN : "#FF5F57" }}>
              {verifyResult.valid ? "[ ✓ VALID ]" : "[ ✗ INVALID ]"} {verifyResult.mode} · {verifyResult.verifyMs ?? "—"}ms
              {verifyResult.reason ? ` — ${verifyResult.reason}` : ""}
            </p>
          )}
        </section>

        <section aria-label="Analysis" className="rounded-2xl border bg-[#0A0800]/80 p-3" style={{ borderColor: LINE }}>
          <h2 className="text-xs font-extrabold tracking-widest" style={{ color: GOLD }}>ANALYSIS</h2>
          <dl className="mt-3 space-y-1.5 text-[12px]">
            {[
              ["PROGRAM", selected?.label ?? "—"],
              ["KIND", selected?.kind ?? "—"],
              ["BACKEND", selected?.backend ?? "—"],
              ["FIELD", "Mersenne31 (p = 2³¹−1)"],
              ["STEPS", selected ? String(selected.steps) : "—"],
              ["TRACE ROWS", selected ? String(selected.traceRows) : "—"],
              ["PROVE", selected ? `${selected.proveMs} ms` : "—"],
              ["VERIFY", selected ? `${selected.verifyMs} ms` : "—"],
              ["SIZE", selected ? `${selected.sizeBytes} B` : "—"],
              ["QUERIES", selected ? String(selected.queries) : "—"],
              ["L1-READY", selected ? (selected.l1Ready ? "true (SNARK)" : "false (STARK — needs wrap)") : "—"],
              ["MERKLE ROOT", shortHash(selected?.merkleRoot, 18)],
              ["PROGRAM HASH", shortHash(selected?.programHash, 18)],
              ["RESULT", selected ? JSON.stringify(selected.result) : "—"],
            ].map(([k, v]) => (
              <div key={k as string} className="flex justify-between gap-2">
                <dt style={{ color: MUTED }}>{k}</dt>
                <dd className="text-right font-bold [overflow-wrap:anywhere]" style={{ color: "#FFE9B0" }}>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section aria-label="Hex viewer" className="rounded-2xl border bg-[#0A0800]/80 p-3" style={{ borderColor: LINE }}>
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold tracking-widest" style={{ color: GOLD }}>PROOF BYTES (REAL)</h2>
            <span className="text-[10px]" style={{ color: MUTED }}>{selected ? selected.sizeBytes + " B" : "—"}</span>
          </div>
          <div className="scroll-thin mt-3 max-h-[240px] overflow-y-auto font-mono text-[10px] leading-relaxed" style={{ color: GOLD2 }}>
            {hexRows.map((r) => (
              <p key={r.addr} className="whitespace-nowrap">
                <span style={{ color: GOLD }}>{r.addr}</span>  <span>{r.bytes.slice(0, 8).join(" ")}</span>  <span>{r.bytes.slice(8).join(" ")}</span>  <span style={{ color: "#FFE9B0" }}>{r.ascii}</span>
              </p>
            ))}
            {!hexRows.length && <p style={{ color: MUTED }}>select a receipt…</p>}
          </div>
        </section>

        <section aria-label="Program source" className="rounded-2xl border bg-[#0A0800]/80 p-3" style={{ borderColor: LINE }}>
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold tracking-widest" style={{ color: GOLD }}>PROGRAM SOURCE</h2>
            <span className="text-[10px]" style={{ color: MUTED }}>{selected?.payloadKind ?? "—"}</span>
          </div>
          <pre className="scroll-thin mt-3 max-h-[240px] overflow-auto whitespace-pre text-[10px] leading-relaxed" style={{ color: GOLD2 }}>{detail?.programSrc ?? "—"}</pre>
        </section>

        <section aria-label="Decode stream live" className="rounded-2xl border bg-[#0A0800]/80 p-3" style={{ borderColor: LINE }}>
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold tracking-widest" style={{ color: GOLD }}>VERIFY STREAM</h2>
            <span className="flex items-center gap-1 text-[10px] font-bold" style={{ color: GOLD2 }}>
              <span className="h-2 w-2 rounded-full pulse-soft" style={{ background: GOLD }} /> {verifying ? "RUNNING" : "LIVE"}
            </span>
          </div>
          <div className="mt-3 space-y-1.5 text-[11px] leading-relaxed">
            {stream.length === 0 && <p style={{ color: MUTED }}>run a verify to open the stream…</p>}
            {stream.map((l, i) => (
              <p key={i} className="[overflow-wrap:anywhere]">
                <span style={{ color: MUTED }}>{l.time}</span> <span className="font-bold" style={{ color: l.kind === "OK" ? GREEN : l.kind === "FAIL" ? "#FF5F57" : GOLD }}>{l.kind}</span> <span style={{ color: "#FFE9B0" }}>{l.msg}</span>
              </p>
            ))}
          </div>
        </section>
      </div>
      <footer className="rounded-xl border bg-black/50 px-3 py-2 text-center text-[10px] tracking-widest" style={{ borderColor: LINE, color: MUTED }}>PROOF LAB · STARK FORENSICS — AIRZK zkvm.host</footer>
    </main>
  );
}
