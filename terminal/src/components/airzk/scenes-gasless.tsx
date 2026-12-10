"use client";
// AirZk — Gasless 4337 scene: ERC-4337 pipeline, paymaster treasury, settlements, live intent runs
import React, { useCallback, useEffect, useState } from "react";
import { Zap, Fuel, ShieldCheck, Landmark, ScrollText, Play, ArrowRight } from "lucide-react";
import { api } from "@/lib/client/api";
import { GaslessStatus, PipelineStage, GOLD, GOLD2, GOLD3, GREEN, MUTED, LINE, fmtWei, shortHash } from "./consts";
import { StatCard } from "./ui";

const STAGES = ["PROVE", "WRAP", "USEROP", "BUNDLER", "ENTRYPOINT", "LEDGER"] as const;

export function GaslessScreen({ onTerminal }: { onTerminal: () => void }) {
  const [status, setStatus] = useState<GaslessStatus | null>(null);
  const [pipeline, setPipeline] = useState<PipelineStage[]>([]);
  const [lastTx, setLastTx] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [a, setA] = useState("100");
  const [b, setB] = useState("200");
  const [log, setLog] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    try { setStatus(await api<GaslessStatus>("gasless.status", {})); } catch {}
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { const t = setInterval(() => void refresh(), 5000); return () => clearInterval(t); }, [refresh]);

  const runIntent = async () => {
    if (running) return;
    setRunning(true);
    setPipeline([]);
    setLog([]);
    try {
      const av = Number(a), bv = Number(b);
      setLog((l) => [...l, `> intent signed: swap ${av} → ${bv} (user pays 0 gas)`]);
      const r = await api<any>("intent.submit", { a: av, b: bv });
      // reveal pipeline stages progressively
      const stages: PipelineStage[] = r.settlement.pipeline;
      for (let i = 0; i <= stages.length; i++) {
        setPipeline(stages.slice(0, i));
        if (i > 0) setLog((l) => [...l, `  [${stages[i - 1].stage}] ${stages[i - 1].detail}`]);
        await new Promise((res) => setTimeout(res, 260));
      }
      setPipeline(stages);
      setLastTx(r.settlement.txHash);
      setLog((l) => [...l, `[ SIMULATION ] completed ${r.settlement.pipeline.length} stages — tx ${shortHash(r.settlement.txHash, 20)} · user cost 0.00 ETH`]);
      await refresh();
    } catch (e: any) {
      setLog((l) => [...l, `[ ✗ ] ${e?.message ?? e}`]);
    } finally {
      setRunning(false);
    }
  };

  const stageIdx = (name: string) => STAGES.indexOf(name as any);

  return (
    <main className="flex flex-1 flex-col gap-4">
      <div className="rounded-2xl border bg-black/90 p-3 sm:p-4" style={{ borderColor: LINE }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-extrabold tracking-[0.15em] sm:text-2xl" style={{ color: GOLD }}>GASLESS · ERC-4337 SIMULATION</h1>
            <p className="mt-1 text-[11px] tracking-[0.25em]" style={{ color: GOLD2 }}>PROVE OFF-CHAIN · VERIFY ON-CHAIN · USER PAYS 0 ETH</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={onTerminal} className="hover-glow rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}>[ terminal ]</button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="PAYMASTER TREASURY" value={status ? fmtWei(status.treasuryWei) : "…"} icon={<Fuel size={11} />} />
        <StatCard label="SPONSORED (TOTAL)" value={status ? fmtWei(status.sponsoredWei) : "…"} icon={<Zap size={11} />} />
        <StatCard label="SIMULATED USEROPS" value={status ? String(status.opsCount) : "…"} icon={<Landmark size={11} />} />
        <StatCard label="CLAIMS ANCHORED" value={status ? String(status.claims) : "…"} icon={<ScrollText size={11} />} />
      </div>

      <section aria-label="Pipeline" className="rounded-2xl border bg-black/70 p-3 sm:p-4" style={{ borderColor: LINE }}>
        <h2 className="text-xs font-extrabold tracking-widest" style={{ color: GOLD }}>SIMULATION PIPELINE — {status?.chain?.name ?? "anvil/airzk-local"} (chain {status?.chain?.chainId ?? 31337})</h2>
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {STAGES.map((s, i) => {
            const lit = s === "PROVE" ? !!lastTx : !!pipeline.find((p) => p.stage === s);
            return (
              <div key={s} className="relative rounded-xl border p-2.5 text-center" style={{ borderColor: lit ? GOLD : LINE, background: lit ? "rgba(255,194,75,0.12)" : "rgba(0,0,0,0.4)" }}>
                <p className="text-[11px] font-black" style={{ color: lit ? "#000" : GOLD }}>{s}</p>
                <p className="mt-1 text-[9px]" style={{ color: lit ? "#5A4300" : MUTED }}>{lit ? "✓ done" : "idle"}</p>
                {i < STAGES.length - 1 && <span className="absolute -right-3 top-1/2 hidden -translate-y-1/2 sm:block" style={{ color: GOLD }}><ArrowRight size={14} /></span>}
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label>
            <span className="block text-[10px] font-bold tracking-widest" style={{ color: MUTED }}>INTENT FROM</span>
            <input value={a} onChange={(e) => setA(e.target.value)} className="mt-1 w-24 rounded-lg border bg-black/60 px-2 py-1.5 text-[12px]" style={{ borderColor: LINE, color: GOLD }} aria-label="intent from" />
          </label>
          <span style={{ color: GOLD3 }}>→</span>
          <label>
            <span className="block text-[10px] font-bold tracking-widest" style={{ color: MUTED }}>INTENT TO</span>
            <input value={b} onChange={(e) => setB(e.target.value)} className="mt-1 w-24 rounded-lg border bg-black/60 px-2 py-1.5 text-[12px]" style={{ borderColor: LINE, color: GOLD }} aria-label="intent to" />
          </label>
          <button onClick={() => void runIntent()} disabled={running} className="hover-glow ml-auto flex items-center gap-2 rounded-full px-5 py-2.5 text-[12px] font-black text-black disabled:opacity-50" style={{ background: running ? GOLD3 : GOLD }}>
            <Play size={13} /> {running ? "SETTLING…" : "RUN GASLESS INTENT (EVM)"}
          </button>
        </div>
        {log.length > 0 && (
          <div className="scroll-thin mt-3 max-h-40 overflow-y-auto rounded-lg border bg-black/60 p-2.5 text-[11px] leading-relaxed" style={{ borderColor: LINE }} aria-live="polite">
            {log.map((l, i) => (
              <p key={i} style={{ color: l.startsWith("[ OK ]") ? GREEN : l.startsWith("[ ✗ ]") ? "#FF5F57" : l.startsWith("  [") ? GOLD2 : "#FFE9B0" }}>{l}</p>
            ))}
          </div>
        )}
        {lastTx && <p className="mt-2 break-all text-[11px]" style={{ color: MUTED }}>last settlement tx: <b style={{ color: GOLD2 }}>{lastTx}</b></p>}
      </section>

      <section aria-label="Addresses" className="rounded-2xl border bg-black/70 p-3 sm:p-4" style={{ borderColor: LINE }}>
        <h2 className="text-xs font-extrabold tracking-widest" style={{ color: GOLD }}>ADDRESSES</h2>
        <div className="mt-2 grid gap-x-6 gap-y-1 text-[11px] sm:grid-cols-2">
          <p><span style={{ color: MUTED }}>ENTRYPOINT </span><span style={{ color: GOLD2 }}>{status?.entryPoint ?? "—"}</span></p>
          <p><span style={{ color: MUTED }}>PAYMASTER </span><span style={{ color: GOLD2 }}>{status?.paymaster ?? "—"}</span></p>
          <p><span style={{ color: MUTED }}>BUNDLER   </span><span style={{ color: GOLD2 }}>{status?.bundler ?? "—"}</span></p>
          <p><span style={{ color: MUTED }}>GAS PRICE </span><span style={{ color: GOLD2 }}>{status?.chain?.gasPriceWei ? Number(status.chain.gasPriceWei) / 1e9 + " gwei" : "2 gwei"}</span></p>
        </div>
      </section>

      <section aria-label="Settlements" className="rounded-2xl border bg-black/70 p-3 sm:p-4" style={{ borderColor: LINE }}>
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold tracking-widest" style={{ color: GOLD }}>LOCAL SIMULATION HISTORY</h2>
          <span className="text-[10px]" style={{ color: MUTED }}>{status?.settlements.length ?? 0} RECENT</span>
        </div>
        <div className="scroll-thin mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-[12px]">
            <thead>
              <tr className="text-[10px] tracking-widest" style={{ color: MUTED }}>
                {["RECEIPT", "TX", "USEROP", "GAS SPONSORED", "STATUS"].map((h) => <th key={h} className="border-b px-2 py-2" style={{ borderColor: LINE }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {(status?.settlements ?? []).map((s) => (
                <tr key={s.id}>
                  <td className="border-b px-2 py-2 font-bold" style={{ borderColor: LINE, color: "#FFE9B0" }}>{s.receiptLabel}</td>
                  <td className="border-b px-2 py-2 font-mono text-[10px]" style={{ borderColor: LINE, color: GOLD2 }}>{shortHash(s.txHash, 16)}</td>
                  <td className="border-b px-2 py-2 font-mono text-[10px]" style={{ borderColor: LINE, color: GOLD2 }}>{shortHash(s.userOpHash, 16)}</td>
                  <td className="border-b px-2 py-2" style={{ borderColor: LINE }}>{s.gasSponsored.toLocaleString()} gas</td>
                  <td className="border-b px-2 py-2" style={{ borderColor: LINE, color: GREEN }}>● {s.status}</td>
                </tr>
              ))}
              {!(status?.settlements?.length) && (
                <tr><td colSpan={5} className="px-2 py-3 text-center" style={{ color: MUTED }}>no settlements yet — run an intent above</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[10px]" style={{ color: MUTED }}>userOpHash = keccak256(abi.encode(sender, nonce, keccak(initCode), keccak(callData), callGas, verifGas, preGas, maxFee, maxPriority, keccak(paymasterAndData))) — ERC-4337 v0.6</p>
      </section>
      <footer className="rounded-xl border bg-black/50 px-3 py-2 text-center text-[10px] tracking-widest" style={{ borderColor: LINE, color: MUTED }}>GASLESS 4337 — the paymaster pays, the user pays 0.00 ETH</footer>
    </main>
  );
}
