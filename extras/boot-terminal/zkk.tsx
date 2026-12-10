'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { 
  Terminal, Play, Settings2, Zap, ShieldCheck, Database, Activity, 
  Cpu, KeyRound, ChevronRight, X, Sparkles, Radio, Crosshair, 
  Pause, FastForward, SkipForward, Gauge, HardDrive, Network, 
  HeartPulse, Lock, Globe, Award, Dices, Monitor, AlertTriangle, 
  Volume2, VolumeX, HelpCircle, Maximize, Minimize2, RotateCcw, Square, FlaskConical 
} from 'lucide-react';

type BootDuration = '60s' | '30s' | '10s' | 'Instant';
type Settings = { 
  accent: string; 
  hostname: string; 
  username: string; 
  bootSpeed: BootDuration; 
  bootStyle: 'Verbose' | 'Minimal' | 'Cinematic'; 
  showAscii: boolean; 
  showHashes: boolean; 
  beep: boolean; 
  preset: string; 
  bootTheme: string; 
};

const DEFAULTS: Settings = { 
  accent: '#FFC24B', hostname: 'zkvm.host', username: 'operator', 
  bootSpeed: '60s', bootStyle: 'Cinematic', showAscii: true, 
  showHashes: true, beep: true, preset: 'Prover Mode', bootTheme: 'mersenne31' 
};

const ACCENTS = [
  { name: 'Gold', v: '#FFC24B' }, { name: 'Bright Gold', v: '#FFD166' },
  { name: 'Deep Gold', v: '#FFAA00' }, { name: 'Ember', v: '#FF6B00' }, { name: 'Pale Gold', v: '#FFE9B0' }
];

const SCENE_ORDER = ['boot', 'cli', 'prooflab', 'halt'] as const;
type Scene = typeof SCENE_ORDER[number];
const SCENE_LABEL: Record<Scene, string> = { boot: 'BOOT', cli: 'TERMINAL + MESH', prooflab: 'PROOF LAB', halt: 'HALT SEQUENCE' };

const COMMANDS = ['help', 'status', 'air', 'columns', 'bench', 'demo', 'run', 'prove', 'verify', 'clear', 'boot', 'theme', 'themes', 'about', 'version', 'customize', 'halt', 'poweroff', 'map', 'prooflab'];

const THEMES = [
  { id: 'mersenne31', name: 'MERSENNE31', tag: 'BASE FIELD p = 2³¹ − 1', specs: 'FIELD ARITHMETIC • 31-BIT PRIME • FAST REDUCTION', splash: `╔════════════════════════════════╗\n║    MERSENNE31  p = 2^31 - 1    ║\n║    2147483647                  ║\n╠════════════════════════════════╣\n║    (a + b) mod p → XOR + SUB  ║\n║    (a * b) mod p → 31 shifts  ║\n║    SIMD 8 lanes / instruction ║\n╠════════════════════════════════╣\n║    0x7FFF_FFFF   PRIME        ║\n║    0x0000_0001   GENERATOR    ║\n╚════════════════════════════════╝`, lines: ['FIELD INIT: Mersenne31', 'MODULUS CHECK: 2^31 - 1 = 2147483647', 'GENERATOR VERIFIED', 'SIMD LANES: 8 ACTIVE', 'FIELD READY'] },
  { id: 'fri-layer', name: 'FRI LAYER', tag: '25 QUERIES • 128-BIT SECURITY', specs: 'BLOWUP 4 • COMMITMENT LAYERS • MERKLE PATHS', splash: `L0 ─── L1 ─── L2 ─── L3\n  / \\   / \\   / \\   / \\\n  ●────● ●────● ●────● ●────●\n  │    │ │    │ │    │ │    │\n  ●────● ●────● ●────● ●────●\n  \\ /   \\ /   \\ /   \\ /\nL4 ─── L5 ─── L6 ─── L7\nQUERIES: 25   BLOWUP: 4x   SECURITY: 128-bit`, lines: ['FRI COMMITMENT: L0', 'LAYER REDUCTION: 7 layers', 'QUERY PHASE: 25 queries', 'DEEP POINTS VERIFIED', 'FRI READY'] },
  { id: 'stark-trace', name: 'STARK TRACE', tag: '13 COLUMNS • 33 CONSTRAINTS', specs: 'AIR DEGREE 2 • BOUNDARY ASSERTIONS • TRANSITION', splash: `┌────┬────┬────┬────┬────┬────┐\n│sel │ pc │tgt │ r0 │ r1 │halt│\n├────┼────┼────┼────┼────┼────┤\n│ 1  │ 0  │ 1  │ 48 │ 18 │ 0  │\n│ 0  │ 1  │ 6  │ 30 │ 18 │ 0  │\n│ 0  │ 6  │ 6  │ 6  │ 18 │ 1  │\n└────┴────┴────┴────┴────┴────┘\nCONSTRAINTS: 33   DEGREE: 2   COLUMNS: 13`, lines: ['TRACE INIT', '13 COLUMNS ALLOCATED', '33 CONSTRAINTS LOADED', 'BOUNDARY ASSERTIONS SET', 'TRACE READY'] },
  { id: 'winterfell', name: 'WINTERFELL', tag: 'PROVER ENGINE v0.11', specs: 'RUST • FRI • MERKLE • SHA-256', splash: `   .-""""-.\n  / WINTER \\\n  |   FELL   |\n  |  PROVING |\n  \\ ENGINE /\n   '-....-'\n╔═══════════════╗\n║   AIRZK v0.1.0║\n║   STARK zkVM  ║\n╚═══════════════╝`, lines: ['WINTERFELL BOOT', 'PROVER INIT', 'FRI KERNEL LOADED', 'MERKLE HASHER ONLINE', 'PROVER READY'] },
  { id: 'soundness', name: 'SOUNDNESS', tag: 'TAMPER-REJECT CHECK', specs: 'FLIP 1 BYTE → VERIFY REJECTS', splash: `PROOF BYTES: 41,284 B\n──────────────────────────────\nORIGINAL:  0x9f3a7c2e...b81d  ✓ VERIFIED\nTAMPERED:  0x9f3a7c2e...b81e  ✗ REJECTED\n──────────────────────────────\nSOUNDNESS: CONFIRMED\nFRAUD PROB: < 2^-128`, lines: ['PROOF CAPTURED', 'BYTE FLIPPED AT [0]', 'VERIFIER CALLED', 'REJECTION CONFIRMED', 'SOUNDNESS READY'] }
];

const PROVERS = [
  { id: 'frankfurt', city: 'Frankfurt', region: 'EU-DE', role: 'PRIMARY PROVER', uptime: '99.99%', latency: 18, proofs: 1984, stake: '1240 TAO', leader: true },
  { id: 'kochi', city: 'Kochi', region: 'IN-KL', role: 'PROVER', uptime: '99.97%', latency: 42, proofs: 1842, stake: '980 TAO' },
  { id: 'singapore', city: 'Singapore', region: 'SG', role: 'VERIFIER', uptime: '99.95%', latency: 54, proofs: 1622, stake: '820 TAO' },
  { id: 'tokyo', city: 'Tokyo', region: 'JP', role: 'PROVER', uptime: '99.96%', latency: 88, proofs: 1510, stake: '1100 TAO' },
  { id: 'london', city: 'London', region: 'GB', role: 'VERIFIER', uptime: '99.96%', latency: 22, proofs: 1760, stake: '900 TAO' },
  { id: 'virginia', city: 'Virginia', region: 'US-VA', role: 'PROVER', uptime: '99.95%', latency: 82, proofs: 1446, stake: '1020 TAO' }
];

const BOOT_SCRIPT = [
  { f: 0.005, text: '[ OK ] BIOS — AIRZK v0.1.0 firmware' },
  { f: 0.02, text: '[ OK ] CPU check — 8 cores • memory 512 GB' },
  { f: 0.055, text: '[ OK ] winterfell 0.11 loaded' },
  { f: 0.115, text: '[ OK ] Mersenne31 field — p = 2^31 - 1' },
  { f: 0.24, text: '[ OK ] AIR loaded — 13 columns' },
  { f: 0.265, text: '[ OK ] Constraints — 33 polynomial identities' },
  { f: 0.375, text: '[ .. ] FRI — initializing layers…' },
  { f: 0.435, text: '[ OK ] FRI — 25 queries' },
  { f: 0.51, text: '[ OK ] VM — loading GCD(48,18)' },
  { f: 0.56, text: '[ OK ] VM — final r0 = 6 ✓' },
  { f: 0.64, text: '[ .. ] PROVER — Winterfell STARK engine…' },
  { f: 0.745, text: '[ OK ] PROVER — 41,284 bytes • 312 ms' },
  { f: 0.795, text: '[ OK ] VERIFY — tampered proof REJECTED' },
  { f: 0.905, text: '[ .. ] READY — unlocking airzk> prompt…' },
  { f: 0.995, text: '[ OK ] STARK PROVER READY' }
];

export default function AirZkApp() {
  const [scene, setScene] = useState<Scene>('boot');
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [bootElapsed, setBootElapsed] = useState(0);
  const [bootPaused, setBootPaused] = useState(false);
  const [bootDone, setBootDone] = useState(false);
  const [cliLines, setCliLines] = useState<{id: number; text: string; kind?: string}[]>([]);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [customOpen, setCustomOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [selectedProver, setSelectedProver] = useState('frankfurt');
  const [pingLog, setPingLog] = useState<string[]>([]);
  const [sweeping, setSweeping] = useState(false);
  
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  
  const activeTheme = THEMES.find(t => t.id === settings.bootTheme) || THEMES[0];
  const prompt = `${settings.username}@${settings.hostname}:~$`;
  const totalBoot = settings.bootSpeed === '60s' ? 60 : settings.bootSpeed === '30s' ? 30 : settings.bootSpeed === '10s' ? 10 : 0;
  const bootFrac = totalBoot === 0 ? 1 : Math.min(1, bootElapsed / totalBoot);
  const totalPct = Math.round(bootFrac * 100);

  // Boot timer
  useEffect(() => {
    if (scene !== 'boot' || bootPaused || bootDone) return;
    if (totalBoot === 0) { setBootElapsed(0); setBootDone(true); return; }
    const t = setInterval(() => setBootElapsed(prev => Math.min(totalBoot, prev + 0.1)), 100);
    return () => clearInterval(t);
  }, [scene, bootPaused, bootDone, totalBoot]);

  // Auto-complete boot
  useEffect(() => {
    if (scene !== 'boot' || !bootDone) return;
    const t = setTimeout(() => {
      setScene('cli');
      setCliLines([
        { id: Date.now(), text: 'STARK PROVER READY — Welcome to AIRZK', kind: 'accent' },
        { id: Date.now() + 1, text: `Boot theme: ${activeTheme.name} — ${activeTheme.specs}`, kind: 'dim' },
        { id: Date.now() + 2, text: 'Type `help` to list commands. Try `demo` for the 6-step flow.', kind: 'dim' }
      ]);
      setTimeout(() => inputRef.current?.focus(), 80);
    }, 1000);
    return () => clearTimeout(t);
  }, [scene, bootDone, activeTheme]);

  // Auto-scroll terminal
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [cliLines.length]);

  const execute = (raw: string) => {
    const cmdRaw = raw.trim();
    if (!cmdRaw) return;
    const out: {id: number; text: string; kind?: string}[] = [{ id: Date.now(), text: `${prompt} ${cmdRaw}`, kind: 'in' }];
    const [cmd, ...rest] = cmdRaw.split(/\s+/);
    const arg = rest.join(' ');
    setHistory(h => [...h, cmdRaw]);
    setHistIdx(-1);
    const push = (t: string, k: string = 'plain') => out.push({ id: Date.now() + Math.random(), text: t, kind: k });

    switch (cmd.toLowerCase()) {
      case 'help':
        push('AIRZK — STARK zkVM for Gasless Ethereum', 'accent');
        push('COMMANDS:', 'accent');
        COMMANDS.forEach(c => push(`  ${c.padEnd(12)} Execute ${c} command`));
        break;
      case 'status':
        push('AIRZK CLUSTER STATUS', 'accent');
        push('Raft leader ........ Frankfurt [PRIMARY PROVER]');
        push('Health ............. HEALTHY • 12/12 provers online • 28 mesh links');
        push('');
        push('PROVER STATE');
        push('  Proofs generated .... 1,284,910');
        push('  Verifications ....... 1,284,902');
        push('  Tamper rejects ...... 8');
        push('  Soundness ........... 128-bit (25 FRI queries)');
        break;
      case 'air':
        push('AIR — 13 COLUMNS • 33 CONSTRAINTS • DEGREE 2', 'accent');
        push('');
        push('  1. one_hot - (1 - halted) == 0', 'accent');
        push('  2. next.pc - target == 0', 'accent');
        push('  3. sel_add * (n_r0 - r0 - r1) == 0', 'accent');
        push('  4-33. [Additional transition constraints...]');
        push('');
        push('  33 constraints • all degree ≤ 2 • Mersenne31 field', 'dim');
        break;
      case 'bench':
        push('BENCHMARKS — AIRZK v0.1.0', 'accent');
        push('────────────────────────────────────────────────────────────');
        push('PROGRAM              STEPS  PROVE     VERIFY    SIZE');
        push('────────────────────────────────────────────────────────────');
        push('gcd.airzk            7      28 ms     4 ms      4,120 B');
        push('gasless.airzk        16     96 ms     11 ms     14,880 B');
        push('batch_16k.airzk      16384  312 ms    43 ms     41,284 B');
        push('────────────────────────────────────────────────────────────');
        push('field: Mersenne31 • FRI: 25 queries • security: 128-bit', 'dim');
        break;
      case 'demo':
        push('Running demo sequence...', 'dim');
        setTimeout(() => execute('air'), 500);
        setTimeout(() => execute('run gcd.airzk'), 1500);
        setTimeout(() => execute('prove gasless.airzk'), 2500);
        setTimeout(() => execute('verify'), 3500);
        setTimeout(() => execute('bench'), 4500);
        return;
      case 'run':
        push(`Running ${arg || 'gcd.airzk'}...`, 'dim');
        push('TRACE  step  op     pc  tgt   r0    r1    r2    r3  halted');
        push('  0    SUB    0   1     48    18    0     0     0');
        push('  1    JZ     1   6     30    18    0     0     0');
        push('  2    JNZ    2   1     30    18    0     0     0');
        push('  3    SUB    1   6     12    18    0     0     0');
        push('  4    JZ     6   6      6    18    0     0     0');
        push('  5    HALT   6   0      6    18    0     0     1');
        push('[ OK ] Done. r0 = 6  (gcd 48, 18)', 'accent');
        break;
      case 'prove':
        push(`Proving ${arg || 'gasless.airzk'}...`, 'dim');
        push('[ OK ] Proved in 312 ms (41,284 B)', 'accent');
        push('  hash: 0x7f3a9c2e1b4d8f6a5c0e9b2a7d4f1c8e', 'accent');
        push('  FRI queries: 25 • blowup: 4 • security: 128-bit', 'dim');
        break;
      case 'verify':
        push('[ OK ] Verified in 43 ms', 'accent');
        break;
      case 'map':
        push('AIRZK // PROVER MESH — 12 nodes • 28 links', 'accent');
        push('  ◉ FRANKFURT [PRIMARY] ── mesh hub ── 18ms • 1984 proofs');
        PROVERS.filter(h => !h.leader).forEach(h => push(`  ● ${h.city.toUpperCase().padEnd(11)} ${h.region.padEnd(6)} ${h.latency}ms ${h.role} • ${h.proofs} proofs`));
        break;
      case 'clear':
        setCliLines([]);
        return;
      case 'boot':
        setScene('boot');
        setBootElapsed(0);
        setBootDone(false);
        setBootPaused(false);
        return;
      case 'about':
        push('AIRZK — STARK zkVM for Gasless Ethereum', 'accent');
        push('Prove off-chain. Verify on-chain. Pay zero gas.');
        push('Field: Mersenne31 • AIR: 13 cols / 33 constraints • FRI: 25 queries / 128-bit');
        break;
      case 'customize':
        setCustomOpen(true);
        push('Customize panel opened.', 'dim');
        break;
      case 'halt':
      case 'poweroff':
        push('HALT — entering halt sequence…', 'warn');
        push('  Fictional power-down. Type `boot` to restart.', 'dim');
        setScene('halt');
        break;
      default:
        push(`Command not found: ${cmd}`, 'warn');
        push(`Did you mean: help? Type help to list commands.`, 'dim');
    }
    setCliLines(p => [...p, ...out]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const v = input;
      setInput('');
      execute(v);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length) {
        const idx = histIdx === -1 ? history.length - 1 : Math.max(0, histIdx - 1);
        setHistIdx(idx);
        setInput(history[idx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx >= 0) {
        const idx = histIdx + 1;
        if (idx >= history.length) { setHistIdx(-1); setInput(''); }
        else { setHistIdx(idx); setInput(history[idx]); }
      }
    }
  };

  return (
    <div style={{ boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh', ['--accent' as any]: settings.accent, ['--accent-soft' as any]: '#FFE9B0' }} className="overflow-x-clip">
      <div className="scanlines pointer-events-none fixed inset-0 z-[1]" aria-hidden="true" />

      {/* Header */}
      {scene !== 'landing' && (
        <header className="sticky top-0 z-40 mx-auto w-full max-w-[1240px] px-3 sm:px-6" style={{ top: 0 }}>
          <div className="relative flex flex-wrap items-center gap-2 rounded-2xl border bg-[#0A0800]/95 px-2 py-2 shadow-[0_0_30px_rgba(255,194,75,0.25)] backdrop-blur sm:px-3" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center gap-1">
              <span className="flex items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-1 text-sm font-extrabold tracking-widest" style={{ color: 'var(--accent)' }}>
                <Terminal size={17} aria-hidden="true" />
                AIRZK — zkvm.host
              </span>
              <button onClick={() => setCustomOpen(true)} className="rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: 'var(--line)' }}>[ Customize ]</button>
              <button onClick={() => setHelpOpen(true)} className="flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: 'var(--line)' }}>
                <HelpCircle size={12} /> [ Help ]
              </button>
            </div>
          </div>
        </header>
      )}

      <div className="relative z-[2] mx-auto flex min-h-[100vh] w-full max-w-[1240px] flex-col px-3 pb-4 pt-3 sm:px-6">
        
        {/* Boot Scene */}
        {scene === 'boot' && (
          <main className="crt-mode flex flex-1 flex-col rounded-2xl border bg-black/70" style={{ borderColor: 'var(--line)' }}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3 sm:p-4" style={{ borderColor: 'var(--line)' }}>
              <div className="min-w-0">
                <h1 className="text-sm font-bold tracking-[0.25em] [overflow-wrap:anywhere]" style={{ color: 'var(--accent)' }}>
                  BOOT SEQUENCE — {activeTheme.name} • CINEMATIC {settings.bootSpeed}
                </h1>
                <p className="mt-1 text-[11px] [overflow-wrap:anywhere]" style={{ color: 'var(--muted)' }}>
                  {settings.username}@{settings.hostname} • {settings.preset} • {settings.bootStyle}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => setBootPaused(p => !p)} className="flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-bold" style={{ borderColor: 'var(--line)' }}>
                  {bootPaused ? <Play size={13} /> : <Pause size={13} />} {bootPaused ? 'RESUME ▶' : 'PAUSE ||'}
                </button>
                <button onClick={() => { setBootDone(true); setScene('cli'); }} className="flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold text-black" style={{ background: 'var(--accent)' }}>
                  <SkipForward size={13} /> SKIP &gt;&gt;
                </button>
              </div>
            </div>

            <div className="border-b px-3 py-3 sm:px-4" style={{ borderColor: 'var(--line)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-bold">
                <p className="[overflow-wrap:anywhere]" style={{ color: 'var(--accent)' }}>
                  STAGE {bootDone ? '8/8 READY' : `${Math.min(8, Math.floor(bootFrac * 8) + 1)}/8`}
                </p>
                <p className="[overflow-wrap:anywhere]">
                  BOOT T={totalBoot === 0 ? '00:00' : `00:${String(Math.max(0, Math.ceil(totalBoot - bootElapsed))).padStart(2, '0')}`} / {totalBoot}s {bootPaused ? '• PAUSED' : ''}
                </p>
              </div>
              <div className="mt-2 h-3 overflow-hidden rounded-full border bg-[#0A0800]" style={{ borderColor: 'var(--line)' }}>
                <div className="h-full transition-all duration-200" style={{ width: `${totalPct}%`, background: 'var(--accent)' }} />
              </div>
            </div>

            {bootDone ? (
              <div className="flex flex-1 flex-col items-center px-4 py-10 text-center">
                <p className="text-[11px] tracking-[0.3em]" style={{ color: 'var(--muted)' }}>✦ • ✦ • ✦ • ✦ • ✦ • ✦ • ✦</p>
                <pre className="airzk-ascii mx-auto mt-4 max-w-full" style={{ color: 'var(--accent)' }}>
                  {`  ╔══════════════════════════════════════════════════════════════════════════╗\n  ║  AIRZK v0.1.0  •  STARK zkVM  •  GASLESS ETHEREUM                       ║\n  ╚══════════════════════════════════════════════════════════════════════════╝`}
                </pre>
                <h2 className="glow mt-4 text-3xl font-extrabold [overflow-wrap:anywhere] sm:text-5xl" style={{ color: 'var(--accent)' }}>STARK PROVER READY</h2>
                <p className="mt-3 text-sm [overflow-wrap:anywhere]">{activeTheme.name} • {activeTheme.specs}</p>
                <button onClick={() => { setScene('cli'); setTimeout(() => inputRef.current?.focus(), 80); }} className="mt-5 rounded-full px-6 py-3 text-sm font-bold text-black" style={{ background: 'var(--accent)' }}>
                  ENTER TERMINAL <ChevronRight size={16} className="inline" />
                </button>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center px-4 py-6 text-center">
                <pre className="phosphor-art mx-auto mt-3 max-w-full overflow-x-auto whitespace-pre text-center text-[6px] leading-[1.25] sm:text-[9px] md:text-[11px]" style={{ color: 'var(--accent)' }}>
                  {activeTheme.splash.trim()}
                </pre>
                <div className="mt-5 w-full max-w-xl rounded-xl border bg-black/70 p-3 text-left" style={{ borderColor: 'var(--line)' }}>
                  <p className="text-[11px] font-bold tracking-widest" style={{ color: 'var(--accent)' }}>┌─ {activeTheme.name} — BOOT LOG ─┐</p>
                  <div className="mt-2 min-h-[120px] text-[12px] leading-relaxed">
                    {BOOT_SCRIPT.filter(l => l.f <= bootFrac).map((l, i) => (
                      <p key={i} className="[overflow-wrap:anywhere]" style={{ color: 'var(--accent)' }}>&gt; {l.text}</p>
                    ))}
                    {!bootPaused ? <p className="blink" style={{ color: 'var(--accent)' }}>▊ typing…</p> : <p style={{ color: 'var(--muted)' }}>▊ paused — timer + logs frozen</p>}
                </div>
                </div>
              </div>
            )}
          </main>
        )}

        {/* CLI Scene */}
        {scene === 'cli' && (
          <div className="flex flex-1 flex-col gap-3">
            <header className="sticky z-20 rounded-2xl border bg-[#0A0800]/95 p-3 backdrop-blur" style={{ borderColor: 'var(--line)', top: 0 }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: 'var(--accent)', color: '#000' }}><Terminal size={18} /></span>
                  <div>
                    <h1 className="text-sm font-extrabold leading-none [overflow-wrap:anywhere]">AIRZK TERMINAL</h1>
                    <p className="mt-1 text-[11px] [overflow-wrap:anywhere]" style={{ color: 'var(--muted)' }}>{settings.username}@{settings.hostname} • {settings.preset} • Theme: {activeTheme.name}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => execute('demo')} className="flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-black" style={{ background: 'var(--accent)' }}>
                    <Zap size={14} /> DEMO
                  </button>
                  <button onClick={() => setCustomOpen(true)} className="flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-bold" style={{ borderColor: 'var(--line)' }}>
                    <Settings2 size={14} /> CUSTOMIZE
                  </button>
                </div>
              </div>
            </header>

            <main className="flex flex-1 flex-col overflow-hidden rounded-2xl border bg-black" style={{ borderColor: 'var(--line)' }}>
              <div ref={scrollRef} className="scroll-thin max-h-[58vh] flex-1 overflow-y-auto p-4 text-[12px] leading-relaxed sm:max-h-[62vh] sm:text-[13px]">
                {cliLines.length === 0 && <p style={{ color: 'var(--muted)' }}>Terminal ready. Type `help` to begin.</p>}
                {cliLines.map(l => (
                  <p key={l.id} className="whitespace-pre-wrap [overflow-wrap:anywhere]" style={{ color: l.kind === 'in' ? '#fff' : l.kind === 'accent' ? 'var(--accent)' : l.kind === 'warn' ? '#FFAA00' : l.kind === 'dim' ? 'var(--muted)' : 'var(--text)' }}>
                    {l.text}
                  </p>
                ))}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="shrink-0 font-bold" style={{ color: 'var(--accent)' }}>{prompt}</span>
                  <input 
                    ref={inputRef}
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="min-w-[120px] flex-1 bg-transparent text-[var(--text)] outline-none"
                    aria-label="Terminal command input"
                    autoFocus
                  />
                  <span className="blink font-bold" style={{ color: 'var(--accent)' }}>▊</span>
                </div>
                <p className="mt-1 text-[11px] [overflow-wrap:anywhere]" style={{ color: 'var(--muted)' }}>↑ ↓ history • Tab completes • try: help, demo, air, bench, prove gasless.airzk</p>
              </div>
              <div className="flex flex-wrap gap-2 border-t p-3" style={{ borderColor: 'var(--line)' }}>
                {['help', 'status', 'air', 'bench', 'demo', 'run gcd.airzk', 'prove gasless.airzk', 'verify', 'map', 'halt'].map(c => (
                  <button key={c} onClick={() => execute(c)} className="rounded-full border bg-[#0A0800] px-3 py-1.5 text-[11px] font-bold hover:border-[#FFC24B]" style={{ borderColor: 'var(--line)' }}>
                    {c}
                  </button>
                ))}
              </div>
            </main>
          </div>
        )}

        {/* Halt Scene */}
        {scene === 'halt' && (
          <main className="flex flex-1 flex-col overflow-hidden rounded-2xl border-2 border-red-600 bg-[#120202]">
            <div className="hazard-stripes h-6 shrink-0" aria-hidden="true" />
            <div className="flex flex-1 flex-col items-center px-4 py-8 text-center sm:py-12">
              <h1 className="flex flex-wrap items-center justify-center gap-2 text-xl font-extrabold tracking-[0.12em] text-amber-300 sm:text-3xl [overflow-wrap:anywhere]">
                <AlertTriangle size={28} aria-hidden="true" /> HALT SEQUENCE INITIATED <AlertTriangle size={28} aria-hidden="true" />
              </h1>
              <p className="glow-red mt-6 text-6xl font-extrabold tracking-widest text-red-500 sm:text-8xl" aria-live="polite">00s</p>
              <p className="mt-4 text-xs font-bold tracking-[0.3em] text-red-300 [overflow-wrap:anywhere]">TIME TO HALT • ISA: HALT INSTRUCTION</p>
              <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>Type `boot` to restart.</p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button onClick={() => setScene('boot')} className="flex items-center gap-2 rounded-full border-2 border-amber-400 px-6 py-3 text-sm font-extrabold text-amber-300 hover:bg-amber-400/10">
                  <RotateCcw size={14} /> [ ↻ REBOOT ]
                </button>
              </div>
            </div>
            <div className="hazard-stripes h-6 shrink-0" aria-hidden="true" />
          </main>
        )}
      </div>

      {/* Customize Modal */}
      {customOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 pt-4 backdrop-blur-sm">
          <div className="flex min-h-full items-center justify-center p-3 sm:justify-end sm:p-4">
            <section className="w-full max-w-[440px] rounded-2xl border bg-[#0A0800] p-5 shadow-2xl" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-extrabold">
                    <Sparkles size={18} style={{ color: 'var(--accent)' }} /> Customize
                  </h2>
                  <p className="mt-1 text-xs [overflow-wrap:anywhere]" style={{ color: 'var(--muted)' }}>Changes apply instantly.</p>
                </div>
                <button onClick={() => setCustomOpen(false)} className="rounded-full border p-2" style={{ borderColor: 'var(--line)' }} aria-label="Close customize">
                  <X size={16} />
                </button>
              </div>
              <div className="mt-5 space-y-5">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-bold tracking-widest" style={{ color: 'var(--muted)' }}><Monitor size={13} /> BOOT THEME</p>
                  <label className="mt-2 block">
                    <span className="sr-only">Boot theme</span>
                    <select value={settings.bootTheme} onChange={e => setSettings(s => ({ ...s, bootTheme: e.target.value }))} className="w-full rounded-lg border bg-black/50 px-3 py-2.5 text-sm" style={{ borderColor: 'var(--line)', color: 'var(--accent)' }}>
                      {THEMES.map((t, i) => <option key={t.id} value={t.id}>{i + 1}. {t.name} — {t.specs}</option>)}
                    </select>
                  </label>
                </div>
                <div>
                  <p className="text-xs font-bold tracking-widest" style={{ color: 'var(--muted)' }}>ACCENT COLOR</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {ACCENTS.map(a => (
                      <button key={a.v} onClick={() => setSettings(s => ({ ...s, accent: a.v, preset: 'Custom' }))} className="flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-bold" style={{ borderColor: settings.accent === a.v ? a.v : 'var(--line)' }}>
                        <span className="h-3 w-3 rounded-full" style={{ background: a.v }} />{a.name}
                      </button>
                    ))}
                  </div>
                </div>
                <button onClick={() => setCustomOpen(false)} className="w-full rounded-full py-3 text-sm font-bold text-black" style={{ background: 'var(--accent)' }}>DONE</button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Help Modal */}
      {helpOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 pt-4 backdrop-blur-sm">
          <div className="flex min-h-full items-center justify-center p-3">
            <section className="w-full max-w-[640px] rounded-2xl border bg-[#0A0800] p-5 shadow-2xl" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-extrabold">
                    <HelpCircle size={18} style={{ color: 'var(--accent)' }} /> Help — AIRZK
                  </h2>
                  <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>Scenes, top bar and CLI commands.</p>
                </div>
                <button onClick={() => setHelpOpen(false)} className="rounded-full border p-2" style={{ borderColor: 'var(--line)' }} aria-label="Close help">
                  <X size={16} />
                </button>
              </div>
              <div className="mt-4 space-y-4 text-[13px] leading-relaxed">
                <div>
                  <h3 className="font-extrabold" style={{ color: 'var(--accent)' }}>CLI COMMANDS</h3>
                  <p className="[overflow-wrap:anywhere]" style={{ color: 'var(--muted)' }}>
                    help, status, air, columns, bench, demo, run &lt;file&gt;, prove &lt;file&gt;, verify &lt;hex&gt;, clear, boot, theme, themes, about, version, customize, map, halt, poweroff. 
                    Arrow keys recall history, Tab completes.
                  </p>
                </div>
              </div>
              <button onClick={() => setHelpOpen(false)} className="mt-5 w-full rounded-full py-3 text-sm font-bold text-black" style={{ background: 'var(--accent)' }}>GOT IT</button>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}