"use client";
// AirZk — Halt sequence screen
import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { GOLD2, LINE } from "./consts";

export function HaltScreen() {
  const [seconds, setSeconds] = useState(10);
  const [running, setRunning] = useState(false);
  const [aborted, setAborted] = useState(false);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (!running || aborted || finished) return;
    if (seconds <= 0) { setFinished(true); return; }
    const t = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [running, aborted, finished, seconds]);

  useEffect(() => {
    if (!finished) return;
    const t = setTimeout(() => { setSeconds(10); setRunning(false); setAborted(false); setFinished(false); }, 3000);
    return () => clearTimeout(t);
  }, [finished]);

  const pct = Math.round((1 - seconds / 10) * 100);

  return (
    <main className="flex flex-1 flex-col overflow-hidden rounded-2xl border-2 border-red-600 bg-[#120202]">
      <div className="hazard-stripes h-6 shrink-0" aria-hidden="true" />
      <div className="flex flex-1 flex-col items-center px-4 py-8 text-center sm:py-12">
        <h1 className="flex flex-wrap items-center justify-center gap-2 text-xl font-extrabold tracking-[0.12em] text-amber-300 sm:text-3xl">
          <AlertTriangle size={28} aria-hidden="true" /> HALT SEQUENCE INITIATED <AlertTriangle size={28} aria-hidden="true" />
        </h1>
        {aborted ? (
          <p className="mt-6 text-5xl font-extrabold tracking-widest sm:text-7xl" style={{ color: GOLD2 }}>ABORTED</p>
        ) : finished ? (
          <p className="mt-6 text-3xl font-extrabold tracking-wide sm:text-5xl" style={{ color: GOLD2 }}>AIRZK POWERED OFF</p>
        ) : !running ? (
          <>
            <p className="mt-6 max-w-md text-sm" style={{ color: "#FFE9B0" }}>Powering down will stop the prover, flush the claim ledger and detach the mesh.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button onClick={() => setRunning(true)} className="rounded-full bg-red-600 px-6 py-3 text-sm font-black text-black">[ ⏻ INITIATE HALT ]</button>
              <button onClick={() => setAborted(true)} className="rounded-full border-2 border-amber-400 px-6 py-3 text-sm font-black text-amber-300">[ ✕ ABORT ]</button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-6 font-mono text-6xl font-black tabular-nums sm:text-8xl" style={{ color: "#FF5F57" }}>{String(seconds).padStart(2, "0")}</p>
            <div className="mt-6 w-full max-w-md">
              <div className="h-3 overflow-hidden rounded-full bg-[#2A0800]">
                <div className="h-full transition-all" style={{ width: `${pct}%`, background: "#FF5F57" }} />
              </div>
              <p className="mt-2 text-[11px]" style={{ color: "#FFE9B0" }}>flushing trace buffers · sealing ledger · unbinding mesh…</p>
            </div>
            <button onClick={() => setAborted(true)} className="mt-6 rounded-full border-2 border-amber-400 px-6 py-3 text-sm font-black text-amber-300">[ ✕ ABORT ]</button>
          </>
        )}
      </div>
      <div className="hazard-stripes h-6 shrink-0" aria-hidden="true" />
    </main>
  );
}
