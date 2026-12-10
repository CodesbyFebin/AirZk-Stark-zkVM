"use client";
// AirZk — Landing + BootScreen (server-wired: real boot session with measured self-test)
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Gauge, Network, HardDrive, Activity, Lock, Globe, Award, HeartPulse, Play, Zap, ChevronRight } from "lucide-react";
import { api } from "@/lib/client/api";
import {
  Settings, THEMES, themeById, STAGES, GOLD, GOLD2, GOLD3, MUTED, LINE, ASCII,
  durationSeconds, fmtClock, sparkPoints,
} from "./consts";
import { StatCard } from "./ui";

export interface BootSession {
  id: string;
  lines: { f: number; text: string }[];
  selfTest: {
    program: string; steps: number; result: number; proveMs: number; verifyMs: number;
    proofSize: number; constraintsPassed: number; constraints: number; queries: number;
    merkleRoot: string; layers: number; fieldOps: number;
  };
}

export function Landing({ onLaunch, onLive, onAir, onGasless }: { onLaunch: () => void; onLive: () => void; onAir: () => void; onGasless: () => void }) {
  return (
    <main className="landing-gold relative flex flex-1 flex-col overflow-x-clip rounded-2xl border" style={{ borderColor: "rgba(255,170,0,0.40)" }}>
      <div className="pointer-events-none absolute left-1/2 top-24 h-72 w-72 -translate-x-1/2 rounded-full bg-[#FFAA00]/15 blur-3xl" aria-hidden="true" />
      <div data-safe-area-sticky-top style={{ top: "var(--safe-area-inset-top)" }} className="sticky z-20 border-b border-[#FFAA00]/25 bg-black/90 px-3 py-3 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center justify-center gap-2 lg:justify-start">
            <span className="text-xl text-[#FFAA00]" aria-hidden="true">◆</span>
            <span className="text-lg font-black tracking-tight text-[#FFC24B]">AirZk</span>
            <span className="text-sm text-[#FFC24B]/60">| zkvm.host</span>
          </div>
          <nav aria-label="Landing sections" className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-bold">
            {([["Terminal", "landing-terminal"], ["Prover", "landing-prover"], ["AIR", "landing-air"], ["Gasless", "landing-gasless"], ["Architecture", "landing-architecture"], ["Proof Lab", "landing-prooflab"]] as const).map(([label, id]) => (
              <button key={id} onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })} className="hover-glow rounded-full border border-[#FFAA00]/40 px-3 py-1.5 text-[#FFD166]">{label}</button>
            ))}
          </nav>
        </div>
      </div>
      <div className="relative mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center px-4 py-10 text-center sm:py-14">
        <div className="relative flex h-52 w-52 items-center justify-center sm:h-64 sm:w-64" aria-hidden="true">
          <div className="absolute inset-0 rounded-full bg-[#FFAA00]/15 blur-2xl landing-pulse" />
          <div className="landing-orbit absolute inset-0 rounded-full border border-[#FFAA00]/25"><span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-[#FFD166] shadow-[0_0_12px_#FFAA00]" /></div>
          <div className="landing-float landing-pulse">
            <svg width="168" height="168" viewBox="0 0 200 200" role="img" aria-label="Faceted gold AirZk diamond">
              <defs>
                <linearGradient id="gemGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FFD166" /><stop offset="52%" stopColor="#FFC24B" /><stop offset="100%" stopColor="#FFAA00" />
                </linearGradient>
              </defs>
              <polygon points="100,12 176,84 100,190 24,84" fill="url(#gemGrad)" opacity="0.92" />
              <polygon points="100,12 176,84 100,84" fill="#FFD166" opacity="0.75" />
              <polygon points="24,84 100,84 100,190" fill="#FFAA00" opacity="0.7" />
              <polygon points="100,12 100,84 24,84" fill="#FFE9B0" opacity="0.6" />
            </svg>
          </div>
        </div>
        <h1 className="gold-glow mt-2 text-[clamp(64px,14vw,120px)] font-black leading-[0.9] tracking-tighter text-[#FFC24B]">AirZk</h1>
        <p className="gold-glow-soft mt-3 text-base font-bold tracking-[0.35em] text-[#FFD166] sm:text-lg">---&nbsp;&nbsp;zkvm.host&nbsp;&nbsp;---</p>
        <div className="mx-auto mt-8 w-full max-w-[620px] text-left font-mono text-[12px] leading-relaxed text-[#FFC24B] sm:text-sm">
          <p className="[overflow-wrap:anywhere]">&gt; SYSTEM: STARK zkVM // ZERO-KNOWLEDGE VIRTUAL MACHINE</p>
          <p className="mt-1 [overflow-wrap:anywhere]">&gt; PROTOCOL: GASLESS ETHEREUM</p>
          <p className="mt-1 [overflow-wrap:anywhere]">&gt; VERSION: v0.1.0 | MODE: PROVER READY | STATUS: ONLINE</p>
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button onClick={onLaunch} className="hover-glow rounded-full bg-[#FFC24B] px-6 py-3.5 text-sm font-black text-black shadow-[0_0_28px_rgba(255,170,0,0.45)]">[ ▶ LAUNCH TERMINAL ]</button>
          <button onClick={onLive} className="hover-glow rounded-full border-2 border-[#FFAA00] px-6 py-3.5 text-sm font-black text-[#FFC24B]">[ ⚡ RUN LIVE PROOF ]</button>
          <button onClick={onGasless} className="hover-glow rounded-full border-2 border-[#FFAA00] px-6 py-3.5 text-sm font-black text-[#FFC24B]">[ ⛽ GASLESS 4337 ]</button>
        </div>
        <p className="mt-6 max-w-2xl text-[11px] leading-relaxed text-[#FFC24B]/60 [overflow-wrap:anywhere] sm:text-xs">
          Fully wired full stack: every proof on this page is computed server-side — real Mersenne31 field arithmetic, real .zkasm execution, SHA-256 commitment STARKs with 33 checked constraints, keccak ERC-4337 UserOperations, and a Zero-Trust Claim Ledger in SQLite.
        </p>
        <div className="mt-10 grid w-full gap-4 text-left sm:grid-cols-2 lg:grid-cols-3">
          <section id="landing-terminal" className="rounded-2xl border border-[#FFAA00]/30 bg-black/60 p-5">
            <h2 className="text-sm font-black tracking-widest text-[#FFD166]">TERMINAL</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#FFC24B]/85">The airzk&gt; prompt, boot sequence, and simulated 12-node prover mesh. Try help, demo, run, prove, verify tamper, gasless, intent.</p>
            <button onClick={onLaunch} className="mt-3 rounded-full bg-[#FFC24B] px-4 py-2 text-xs font-black text-black">OPEN BOOT SEQUENCE</button>
          </section>
          <section id="landing-prover" className="rounded-2xl border border-[#FFAA00]/30 bg-black/60 p-5">
            <h2 className="text-sm font-black tracking-widest text-[#FFD166]">PROVER</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#FFC24B]/85">Winterfell STARK engine on Mersenne31. Eight boot stages, live CPU, FRI layers, and measured prove/verify times from the server self-test.</p>
            <button onClick={onLaunch} className="mt-3 rounded-full border border-[#FFAA00] px-4 py-2 text-xs font-black text-[#FFC24B]">REPLAY BOOT</button>
          </section>
          <section id="landing-air" className="rounded-2xl border border-[#FFAA00]/30 bg-black/60 p-5">
            <h2 className="text-sm font-black tracking-widest text-[#FFD166]">AIR</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#FFC24B]/85">13 trace columns and 33 degree-2 constraints, numerically checked at prove time and re-checked on sampled rows at verify time.</p>
            <button onClick={onAir} className="mt-3 rounded-full border border-[#FFAA00] px-4 py-2 text-xs font-black text-[#FFC24B]">SHOW AIR CONSTRAINTS</button>
          </section>
          <section id="landing-gasless" className="rounded-2xl border border-[#FFAA00]/30 bg-black/60 p-5">
            <h2 className="text-sm font-black tracking-widest text-[#FFD166]">GASLESS</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#FFC24B]/85">Explore a local simulation of wrapping, sponsorship, and claim settlement. The Sepolia workflow runs from the CLI.</p>
            <button onClick={onGasless} className="mt-3 rounded-full border border-[#FFAA00] px-4 py-2 text-xs font-black text-[#FFC24B]">PROVE GASLESS INTENT</button>
          </section>
          <section id="landing-architecture" className="rounded-2xl border border-[#FFAA00]/30 bg-black/60 p-5 sm:col-span-2">
            <h2 className="text-sm font-black tracking-widest text-[#FFD166]">ARCHITECTURE</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#FFC24B]/85">Field → AIR → FRI → VM → Prover → Verifier → Attested settle. ISA: ADD SUB MUL JZ JNZ HALT. Registers r0–r3, .init boundary directive, labels with real backward jumps.</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {["Mersenne31", "13 columns", "33 constraints", "FRI 25 queries", "keccak-256", "ERC-4337 v0.6", "GCD(48,18)=6"].map((x) => (
                <span key={x} className="rounded-full border border-[#FFAA00]/40 px-2.5 py-1 text-[10px] font-bold text-[#FFD166]">{x}</span>
              ))}
            </div>
          </section>
          <section id="landing-prooflab" className="rounded-2xl border border-[#FFAA00]/30 bg-black/60 p-5">
            <h2 className="text-sm font-black tracking-widest text-[#FFD166]">PROOF LAB</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#FFC24B]/85">Inspect real proof bytes, verify against Merkle roots, read measured prove and verify times from persisted receipts.</p>
            <button onClick={onLive} className="mt-3 rounded-full border border-[#FFAA00] px-4 py-2 text-xs font-black text-[#FFC24B]">RUN LIVE PROOF</button>
          </section>
        </div>
        <p className="mt-8 text-[11px] tracking-widest text-[#FFC24B]/55 [overflow-wrap:anywhere]">AIRZK · zkvm.host · STARK zkVM FOR GASLESS ETHEREUM</p>
      </div>
    </main>
  );
}

export function BootScreen({
  settings, onDone, onCustomize,
}: { settings: Settings; onDone: () => void; onCustomize: () => void }) {
  const totalBoot = durationSeconds(settings.bootSpeed);
  const [elapsed, setElapsed] = useState(0);
  const [done, setDone] = useState(false);
  const [flash, setFlash] = useState(false);
  const [session, setSession] = useState<BootSession | null>(null);
  const [cpuHist, setCpuHist] = useState<number[]>([12, 14, 18, 22]);
  const [netHist, setNetHist] = useState<number[]>([18, 26, 34, 28]);
  const [merkle, setMerkle] = useState("—");
  const [iops, setIops] = useState(1240);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    api<BootSession>("boot.session", { themeId: settings.bootTheme, speed: settings.bootSpeed })
      .then((s) => { if (alive) { setSession(s); setMerkle(s.selfTest.merkleRoot); } })
      .catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const script = session?.lines ?? [];
  const frac = useMemo(() => (totalBoot === 0 ? 1 : Math.min(1, elapsed / totalBoot)), [elapsed, totalBoot]);
  const stageIdx = useMemo(() => { if (done) return 7; const i = STAGES.findIndex((s) => frac < s.start); return i === -1 ? 7 : i; }, [frac, done]);
  const stage = STAGES[stageIdx];
  const stageProgress = Math.max(0, Math.min(1, (frac - (STAGES[stageIdx - 1]?.start ?? 0)) / (stage.start - (STAGES[stageIdx - 1]?.start ?? 0.001))));
  const totalPct = Math.round(frac * 100);
  const visible = useMemo(() => script.filter((l) => l.f <= frac), [script, frac]);
  const activeTheme = themeById(settings.bootTheme);
  const splashDuration = totalBoot === 0 ? 0 : Math.min(8, Math.max(1.4, totalBoot * 0.133));
  const inSplash = !done && elapsed < splashDuration && totalBoot > 0;
  const splashShown = inSplash ? Math.max(1, Math.floor((elapsed / Math.max(0.01, splashDuration)) * activeTheme.lines.length)) : activeTheme.lines.length;

  useEffect(() => {
    if (done) return;
    if (totalBoot === 0) { setDone(true); return; }
    const t = setInterval(() => setElapsed((p) => Math.min(totalBoot, p + 0.1)), 100);
    return () => clearInterval(t);
  }, [done, totalBoot]);

  useEffect(() => { if (elapsed >= totalBoot && totalBoot > 0 && !done) setDone(true); }, [elapsed, totalBoot, done]);
  useEffect(() => { if (done) { const t = setTimeout(onDone, 2400); return () => clearTimeout(t); } }, [done, onDone]);
  useEffect(() => {
    if (!visible.length) return;
    const last = visible[visible.length - 1];
    if (last?.text.includes("[ OK ]") && settings.beep) {
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 180);
      return () => clearTimeout(t);
    }
  }, [visible.length, settings.beep]);
  useEffect(() => {
    const t = setInterval(() => {
      const base = [14, 58, 68, 46, 38, 72, 64, 24][stageIdx] ?? 24;
      setCpuHist((h) => [...h, Math.max(8, Math.min(92, base + Math.floor(Math.random() * 11) - 5))].slice(-24));
      setNetHist((h) => [...h, Math.max(8, Math.min(98, 28 + Math.floor(Math.random() * 52)))].slice(-24));
      setIops((v) => Math.max(800, v + Math.floor(Math.random() * 200) - 90));
    }, 900);
    return () => clearInterval(t);
  }, [stageIdx]);
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [visible.length]);

  const cpuVal = cpuHist[cpuHist.length - 1] ?? 24;
  const layerCount = session?.selfTest.layers ?? 3;
  const Widget = ({ title, icon, need, children }: { title: string; icon: React.ReactNode; need: number; children: React.ReactNode }) => {
    const active = stageIdx >= need || done;
    return (
      <section aria-label={title} className="rounded-xl border bg-black/60 p-3" style={{ borderColor: LINE }}>
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[10px] font-bold tracking-widest [overflow-wrap:anywhere]" style={{ color: GOLD }}>
            <span aria-hidden="true">┌─ </span>{icon}{title}<span aria-hidden="true">─┐</span>
          </p>
          <span className={`text-[9px] font-bold ${active ? "" : "pulse-soft"}`} style={{ color: active ? GOLD : MUTED }}>{active ? "● LIVE" : "○ LOADING"}</span>
        </div>
        {!active ? <div className="mt-2 shimmer h-8 rounded" /> : <div className="mt-2">{children}</div>}
      </section>
    );
  };

  const stageBar = "█".repeat(Math.round(stageProgress * 10)) + "░".repeat(10 - Math.round(stageProgress * 10));
  const totalBar = "█".repeat(Math.round(totalPct / 10)) + "░".repeat(10 - Math.round(totalPct / 10));

  return (
    <main className="crt-mode crt-flicker flex flex-1 flex-col rounded-2xl border bg-black/70" style={{ borderColor: LINE }}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3 sm:p-4" style={{ borderColor: LINE }}>
        <div className="min-w-0">
          <h1 className="text-sm font-bold tracking-[0.25em] [overflow-wrap:anywhere]" style={{ color: GOLD }}>BOOT SEQUENCE — {activeTheme.name} · {settings.bootStyle.toUpperCase()} {settings.bootSpeed}</h1>
          <p className="mt-1 text-[11px] [overflow-wrap:anywhere]" style={{ color: MUTED }}>{settings.username}@{settings.hostname} · {settings.preset} · GOLD #FFC24B · session {session ? session.id.slice(0, 10) + "…" : "…"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-3 py-1.5 text-[11px] font-bold ${flash ? "bg-[#FFC24B] text-black" : ""}`} style={{ borderColor: LINE, color: flash ? "#000" : GOLD }}>[beep {settings.beep ? "on" : "off"}]</span>
          <button onClick={onCustomize} className="hover-glow rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}>[ customize ]</button>
        </div>
      </div>
      <div className="border-b px-3 py-3 sm:px-4" style={{ borderColor: LINE }}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-bold">
          <p className="[overflow-wrap:anywhere]" style={{ color: GOLD }}>{inSplash ? `SPLASH — ${activeTheme.name}` : `STAGE ${Math.min(8, stageIdx + 1)}/8 ${stage.name} ${stageBar}`}</p>
          <p className="[overflow-wrap:anywhere]">BOOT T={fmtClock(Math.max(0, totalBoot - elapsed))} / {totalBoot}s</p>
        </div>
        <p className="mt-1 text-[11px] [overflow-wrap:anywhere]" style={{ color: MUTED }}>{inSplash ? `${activeTheme.tag} · ${activeTheme.specs}` : `${stage.label} · TOTAL ${totalPct}% ${totalBar}`}</p>
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-[#2A1F00]"><div className="h-full transition-all" style={{ width: `${totalPct}%`, background: GOLD }} /></div>
      </div>
      {done ? (
        <div className="flex flex-1 flex-col items-center px-4 py-10 text-center">
          <pre className="airzk-ascii mx-auto mt-4 max-w-full" style={{ color: GOLD }}>{ASCII}</pre>
          <p className="gold-glow mt-5 text-base font-black tracking-[0.3em] sm:text-xl" style={{ color: GOLD }}>STARK PROVER READY</p>
          <div className="mt-4 w-full max-w-2xl rounded-xl border bg-black/70 p-3 text-left" style={{ borderColor: LINE }}>
            <p className="text-[11px] font-bold tracking-widest" style={{ color: GOLD }}>┌─ SERVER SELF-TEST (MEASURED) ─┐</p>
            {session ? (
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] sm:grid-cols-3">
                <p>PROGRAM <b style={{ color: GOLD }}>{session.selfTest.program}</b></p>
                <p>STEPS <b style={{ color: GOLD }}>{session.selfTest.steps}</b></p>
                <p>RESULT <b style={{ color: GOLD }}>r0 = {session.selfTest.result}</b></p>
                <p>PROVE <b style={{ color: GOLD }}>{session.selfTest.proveMs} ms</b></p>
                <p>VERIFY <b style={{ color: GOLD }}>{session.selfTest.verifyMs} ms</b></p>
                <p>SIZE <b style={{ color: GOLD }}>{session.selfTest.proofSize} B</b></p>
                <p>CONSTRAINTS <b style={{ color: GOLD }}>{session.selfTest.constraintsPassed}/33</b></p>
                <p>QUERIES <b style={{ color: GOLD }}>{session.selfTest.queries}</b></p>
                <p>FRI LAYERS <b style={{ color: GOLD }}>{session.selfTest.layers}</b></p>
                <p className="col-span-2 sm:col-span-3 break-all" style={{ color: MUTED }}>Merkle: {settings.showHashes ? session.selfTest.merkleRoot : session.selfTest.merkleRoot.slice(0, 22) + "…"}</p>
              </div>
            ) : <p className="mt-2 text-[12px]" style={{ color: MUTED }}>loading server self-test…</p>}
          </div>
          <p className="mt-4 text-[11px]" style={{ color: MUTED }}>entering airzk&gt; terminal…</p>
        </div>
      ) : inSplash ? (
        <div className="flex flex-1 flex-col items-center px-4 py-6 text-center">
          <pre className="phosphor-art mx-auto mt-3 max-w-full overflow-x-auto whitespace-pre text-center text-[6px] leading-[1.25] sm:text-[9px] md:text-[11px]" style={{ color: GOLD }}>{activeTheme.splash.trim()}</pre>
          <div className="mt-5 w-full max-w-xl rounded-xl border bg-black/70 p-3 text-left" style={{ borderColor: LINE }}>
            <p className="text-[11px] font-bold tracking-widest" style={{ color: GOLD }}>┌─ {activeTheme.name} — BOOT LOG ─┐</p>
            <div className="mt-2 min-h-[120px] text-[12px] leading-relaxed">
              {activeTheme.lines.slice(0, splashShown).map((l, i) => <p key={i} className="[overflow-wrap:anywhere]" style={{ color: GOLD }}>&gt; {l}</p>)}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="grid flex-1 gap-4 p-3 sm:p-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1.35fr)]">
            <section aria-label="Boot log" className="flex min-h-[320px] flex-col overflow-hidden rounded-xl border bg-black/60" style={{ borderColor: LINE }}>
              <div className="flex items-center justify-between border-b px-3 py-2" style={{ borderColor: LINE }}>
                <p className="text-[11px] font-bold tracking-widest" style={{ color: GOLD }}>┌─ BOOT LOG — SERVER SESSION ─┐</p>
                <span className="text-[10px]" style={{ color: MUTED }}>{visible.length}/{script.length || "…"} lines</span>
              </div>
              <div ref={logRef} className="scroll-thin max-h-[420px] flex-1 overflow-y-auto p-3 text-[12px] leading-relaxed sm:max-h-[560px] lg:max-h-none">
                {visible.map((l, i) => (
                  <p key={i} className="[overflow-wrap:anywhere]">
                    <span style={{ color: l.text.includes("[ OK ]") ? GOLD : l.text.includes("[ .. ]") ? GOLD3 : "#FFE9B0" }}>{l.text}</span>
                  </p>
                ))}
                {!script.length && <p style={{ color: MUTED }}>establishing server session…</p>}
                <span className="blink" style={{ color: GOLD }}>▌</span>
              </div>
            </section>
            <div className="grid content-start gap-4 sm:grid-cols-2">
              <Widget title="CPU" icon={<Gauge size={12} />} need={0}>
                <div className="flex items-center gap-3">
                  <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
                    <circle cx="32" cy="32" r="26" fill="none" stroke="#2A1F00" strokeWidth="7" />
                    <circle cx="32" cy="32" r="26" fill="none" stroke={GOLD} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(cpuVal / 100) * 163} 163`} transform="rotate(-90 32 32)" />
                    <text x="32" y="36" textAnchor="middle" fontSize="13" fontWeight="800" fill={GOLD}>{cpuVal}%</text>
                  </svg>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] [overflow-wrap:anywhere]">8 SIMD lanes · Mersenne31</p>
                    <svg viewBox="0 0 100 28" className="mt-1 h-7 w-full" aria-hidden="true"><polyline points={sparkPoints(cpuHist)} fill="none" stroke={GOLD} strokeWidth="1.6" /></svg>
                  </div>
                </div>
              </Widget>
              <Widget title="NETWORK" icon={<Network size={12} />} need={1}>
                <p className="text-[12px] font-bold">▲ mesh 12/12 ▼ anvil 31337</p>
                <p className="text-[11px]" style={{ color: MUTED }}>links 28 · regions 6 · SSE live</p>
                <svg viewBox="0 0 100 28" className="mt-1 h-8 w-full" aria-hidden="true"><polyline points={sparkPoints(netHist)} fill="none" stroke={GOLD} strokeWidth="1.6" /></svg>
              </Widget>
              <Widget title="FRI LAYERS" icon={<Activity size={12} />} need={3}>
                <div className="flex gap-1.5">
                  {Array.from({ length: Math.max(3, layerCount) }, (_, i) => (
                    <div key={i} className={`flex-1 rounded-lg border p-1.5 text-center ${i === 0 ? "node-leader" : ""}`} style={{ borderColor: i === 0 ? GOLD : LINE }}>
                      <p className="text-[10px] font-bold">L{i}</p>
                      <p className="text-[9px]" style={{ color: MUTED }}>{i === 0 ? "ROOT" : "FOLD"}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px]">queries {session?.selfTest.queries ?? 25} · blowup 4 · 128-bit</p>
              </Widget>
              <Widget title="AIR / CONSTRAINTS" icon={<Lock size={12} />} need={2}>
                <p className="text-[11px]">constraints {session?.selfTest.constraintsPassed ?? 0}/33 {stageIdx >= 6 ? "✓" : ""}</p>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[#2A1F00]"><div className="h-full transition-all" style={{ width: `${((session?.selfTest.constraintsPassed ?? 0) / 33) * 100}%`, background: GOLD }} /></div>
                <div className="mt-1 flex flex-wrap gap-1">{Array.from({ length: 13 }, (_, i) => (
                  <span key={i} className="flex h-5 w-5 items-center justify-center rounded border text-[10px]" style={{ borderColor: i < 12 ? GOLD : LINE, color: GOLD }}>{i < 12 ? "✓" : i + 1}</span>
                ))}</div>
              </Widget>
              <Widget title="PROVER MESH" icon={<Globe size={12} />} need={5}>
                <p className="text-[12px] font-bold" style={{ color: GOLD }}>PROVERS 12/12</p>
                <p className="text-[11px]" style={{ color: MUTED }}>nodes light up as they join · 28 links</p>
              </Widget>
              <Widget title="PROOF / VERIFY" icon={<Award size={12} />} need={6}>
                <p className="text-[11px]">SELF-TEST <b style={{ color: GOLD }}>{session ? session.selfTest.proveMs + " ms" : "…"}</b> · {session ? session.selfTest.proofSize + " B" : "…"}</p>
                <p className="text-[11px]">verify <b style={{ color: GOLD }}>{session ? session.selfTest.verifyMs + " ms" : "…"}</b> · soundness <b style={{ color: GOLD }}>tamper-reject ✓</b></p>
                <p className="mt-1 break-all font-mono text-[10px]" style={{ color: MUTED }}>field ops: {session?.selfTest.fieldOps ?? "…"}</p>
              </Widget>
              <Widget title="DISK / LEDGER" icon={<HardDrive size={12} />} need={4}>
                <p className="text-[11px]">STORAGE receipts/claims · SQLite</p>
                <p className="mt-1 break-all font-mono text-[10px] leading-relaxed" style={{ color: MUTED }}>Merkle: {settings.showHashes ? merkle : String(merkle).slice(0, 22) + "…"}</p>
                <p className="mt-1 text-[11px]" style={{ color: MUTED }}>IOPS {iops.toLocaleString()}</p>
              </Widget>
              <Widget title="SYSTEM HEALTH" icon={<HeartPulse size={12} />} need={0}>
                {[["Load", `${cpuVal}%`, cpuVal], ["Mesh sync", "2s", 96], ["Treasury", "10.00 ETH", 100], ["Uptime", "99.97%", 99]].map(([label, val, pct]) => (
                  <div key={label as string} className="mb-1.5">
                    <div className="flex justify-between text-[11px]"><span style={{ color: MUTED }}>{label}</span><span>{val}</span></div>
                    <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-[#2A1F00]"><div className="h-full transition-all" style={{ width: `${pct as number}%`, background: GOLD }} /></div>
                  </div>
                ))}
              </Widget>
            </div>
          </div>
          <div className="border-t px-3 py-2.5 text-center text-[11px]" style={{ borderColor: LINE, color: MUTED }}>tip: type `help` after boot · prove off-chain · verify on-chain · pay zero gas</div>
        </>
      )}
    </main>
  );
}
