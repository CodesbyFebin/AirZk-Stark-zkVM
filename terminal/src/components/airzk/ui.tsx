"use client";
// AirZk terminal — shared UI primitives (StatCard, ThemeGrid, Header, CustomizeDrawer, HelpModal)
import React from "react";
import {
  Terminal, Settings2, X, Sparkles, HelpCircle, ChevronRight, Zap, Play,
  Maximize, Minimize2, RotateCcw, Crosshair, Dices, Award, Monitor,
} from "lucide-react";
import {
  Settings, THEMES, themeById, GOLD, GOLD2, GOLD3, MUTED, LINE, BootDuration, BootTheme,
  COMMANDS,
} from "./consts";

export function StatCard({ label, value, icon, accent }: { label: string; value: string; icon: React.ReactNode; accent?: string }) {
  return (
    <div className="rounded-xl border bg-black/40 p-2.5" style={{ borderColor: LINE }}>
      <p className="flex items-center gap-1 text-[9px] tracking-widest" style={{ color: MUTED }}>{icon}{label}</p>
      <p className="mt-1 text-sm font-bold [overflow-wrap:anywhere]" style={{ color: accent ?? GOLD }}>{value}</p>
    </div>
  );
}

export function ThemeGrid({ settings, setSettings }: { settings: Settings; setSettings: React.Dispatch<React.SetStateAction<Settings>> }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Choose boot theme">
      {THEMES.map((t: BootTheme, i: number) => {
        const isSel = t.id === settings.bootTheme;
        return (
          <button
            key={t.id}
            role="radio"
            aria-checked={isSel}
            onClick={() => setSettings((s) => ({ ...s, bootTheme: t.id }))}
            className="hover-glow rounded-xl border p-2 text-left"
            style={{ borderColor: isSel ? GOLD : LINE, background: isSel ? "rgba(255,194,75,0.12)" : "rgba(0,0,0,0.45)" }}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold" style={{ color: GOLD }}>{String(i + 1).padStart(2, "0")} {t.name}</span>
              {isSel && <ChevronRight size={12} style={{ color: GOLD }} />}
            </div>
            <p className="mt-1 text-[9px]" style={{ color: MUTED }}>{t.tag}</p>
            <p className="text-[9px]" style={{ color: MUTED }}>{t.specs}</p>
          </button>
        );
      })}
    </div>
  );
}

export function CustomizeDrawer({
  settings, setSettings, saveState, onClose,
}: { settings: Settings; setSettings: React.Dispatch<React.SetStateAction<Settings>>; saveState: string; onClose: () => void }) {
  const activeTheme = themeById(settings.bootTheme);
  const pickRandom = () => {
    let n = THEMES[Math.floor(Math.random() * THEMES.length)];
    if (n.id === settings.bootTheme) n = THEMES[(THEMES.indexOf(n) + 1) % THEMES.length];
    setSettings((s) => ({ ...s, bootTheme: n.id }));
  };
  const applyPreset = (name: string) => {
    if (name === "Prover Mode") setSettings((s) => ({ ...s, preset: name, accent: "#FFC24B", bootStyle: "Cinematic", showAscii: true, beep: true }));
    if (name === "Verifier Mode") setSettings((s) => ({ ...s, preset: name, accent: "#FFD166", bootStyle: "Verbose", showAscii: true, beep: false }));
    if (name === "Hackathon Mode") setSettings((s) => ({ ...s, preset: name, accent: "#FFAA00", bootStyle: "Cinematic", showAscii: true, showHashes: true, beep: true }));
  };
  const speeds: BootDuration[] = ["60s", "30s", "10s", "Instant"];
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 pt-[max(1rem,var(--safe-area-inset-top))] backdrop-blur-sm">
      <div className="flex min-h-full items-center justify-center p-3 sm:justify-end sm:p-4">
        <section className="w-full max-w-[440px] rounded-2xl border bg-[#0A0800] p-5 shadow-2xl" style={{ borderColor: LINE }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold"><Sparkles size={18} style={{ color: GOLD }} /> Customize</h2>
              <p className="mt-1 text-xs" style={{ color: MUTED }}>Changes apply instantly. {saveState}</p>
            </div>
            <button onClick={onClose} className="hover-glow rounded-full border p-2" style={{ borderColor: LINE }} aria-label="Close customize"><X size={16} /></button>
          </div>
          <div className="mt-4 space-y-4 text-[12px]">
            <div className="grid grid-cols-2 gap-2">
              {["Prover Mode", "Verifier Mode", "Hackathon Mode"].map((p) => (
                <button key={p} onClick={() => applyPreset(p)} className="hover-glow rounded-lg border p-2 text-left" style={{ borderColor: settings.preset === p ? GOLD : LINE, background: settings.preset === p ? "rgba(255,194,75,0.12)" : "rgba(0,0,0,0.4)" }}>
                  <span className="font-bold" style={{ color: GOLD }}>{p}</span>
                  <p className="text-[9px]" style={{ color: MUTED }}>{p === "Prover Mode" ? "cinematic · ascii · beep" : p === "Verifier Mode" ? "verbose · no beep" : "fast · all fx"}</p>
                </button>
              ))}
            </div>
            <div>
              <p className="mb-1.5 text-[10px] font-bold tracking-widest" style={{ color: MUTED }}>BOOT THEME — {activeTheme.name}</p>
              <ThemeGrid settings={settings} setSettings={setSettings} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] font-bold tracking-widest" style={{ color: MUTED }}>HOSTNAME</span>
                <input value={settings.hostname} onChange={(e) => setSettings((s) => ({ ...s, hostname: e.target.value }))} className="mt-1 w-full rounded-lg border bg-black/60 px-2 py-1.5 text-[12px]" style={{ borderColor: LINE, color: GOLD }} />
              </label>
              <label className="block">
                <span className="text-[10px] font-bold tracking-widest" style={{ color: MUTED }}>USERNAME</span>
                <input value={settings.username} onChange={(e) => setSettings((s) => ({ ...s, username: e.target.value }))} className="mt-1 w-full rounded-lg border bg-black/60 px-2 py-1.5 text-[12px]" style={{ borderColor: LINE, color: GOLD }} />
              </label>
            </div>
            <div>
              <p className="mb-1.5 text-[10px] font-bold tracking-widest" style={{ color: MUTED }}>BOOT SPEED</p>
              <div className="flex gap-2">{speeds.map((sp) => (
                <button key={sp} onClick={() => setSettings((s) => ({ ...s, bootSpeed: sp }))} className="hover-glow rounded-lg border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: settings.bootSpeed === sp ? GOLD : LINE, color: settings.bootSpeed === sp ? "#000" : GOLD, background: settings.bootSpeed === sp ? GOLD : "rgba(0,0,0,0.4)" }}>{sp}</button>
              ))}</div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {([["showAscii", "ASCII"], ["showHashes", "HASHES"], ["beep", "BEEP"]] as const).map(([key, label]) => (
                <button key={key} onClick={() => setSettings((s) => ({ ...s, [key]: !s[key] } as Settings))} className="hover-glow rounded-lg border p-2 text-[11px] font-bold" style={{ borderColor: (settings as any)[key] ? GOLD : LINE, color: (settings as any)[key] ? "#000" : MUTED, background: (settings as any)[key] ? GOLD : "rgba(0,0,0,0.4)" }}>
                  {label} {(settings as any)[key] ? "ON" : "OFF"}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button onClick={pickRandom} className="hover-glow flex items-center gap-1.5 rounded-full border px-3 py-2 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}><Dices size={13} /> RANDOM THEME</button>
              <button onClick={() => setSettings((s) => ({ ...s, bootStyle: s.bootStyle === "Cinematic" ? "Verbose" : s.bootStyle === "Verbose" ? "Minimal" : "Cinematic" }))} className="hover-glow rounded-full border px-3 py-2 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}>
                STYLE: {settings.bootStyle}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 pt-[max(1rem,var(--safe-area-inset-top))] backdrop-blur-sm">
      <div className="flex min-h-full items-center justify-center p-3">
        <section className="w-full max-w-[680px] rounded-2xl border bg-[#0A0800] p-5 shadow-2xl" style={{ borderColor: LINE }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold"><HelpCircle size={18} style={{ color: GOLD }} /> Help — AIRZK</h2>
              <p className="mt-1 text-xs" style={{ color: MUTED }}>Scenes, CLI commands and what is really wired to the backend.</p>
            </div>
            <button onClick={onClose} className="hover-glow rounded-full border p-2" style={{ borderColor: LINE }} aria-label="Close help"><X size={16} /></button>
          </div>
          <div className="mt-4 space-y-4 text-[12px] leading-relaxed">
            <div>
              <p className="font-bold" style={{ color: GOLD }}>SCENES (keys 1-6)</p>
              <p style={{ color: MUTED }}>1 Boot · 2 Terminal + Mesh · 3 Proof Lab · 4 Gasless (ERC-4337) · 5 Halt · 6 Landing replay</p>
            </div>
            <div>
              <p className="font-bold" style={{ color: GOLD }}>CLI — WIRED TO THE BACKEND</p>
              <ul className="mt-1 space-y-0.5" style={{ color: MUTED }}>
                <li><b style={{ color: GOLD2 }}>run</b> [name|list|new|upload|show&nbsp;name|rm&nbsp;name] — execute .zkasm: saved programs, builtins, or your own</li>
                <li><b style={{ color: GOLD2 }}>prove</b> [name] [winterfell|stwo] — real proof, persisted receipt (saved programs work too)</li>
                <li><b style={{ color: GOLD2 }}>verify</b> [receiptId] — re-derives 25 queries, walks Merkle paths, checks 33 constraints</li>
                <li><b style={{ color: GOLD2 }}>verify tamper</b> — soundness probe: flips a byte, verifier must reject</li>
                <li><b style={{ color: GOLD2 }}>gasless</b> [receiptId] — gnark wrap → ERC-4337 UserOp → bundler → settle → claim</li>
                <li><b style={{ color: GOLD2 }}>intent</b> 100 200 — EVM adapter executes the swap, proves, settles gasless</li>
                <li><b style={{ color: GOLD2 }}>airllm</b> — AirLLM routing receipt (Merkle over weight shards)</li>
                <li><b style={{ color: GOLD2 }}>bench</b> — measured benchmarks (real ms and byte sizes, not estimates)</li>
                <li><b style={{ color: GOLD2 }}>programs · edit</b> — open the program registry / editor</li>
                <li><b style={{ color: GOLD2 }}>receipts · ledger · mcp · adapters · status · map · air · columns</b></li>
              </ul>
            </div>
            <div>
              <p className="font-bold" style={{ color: GOLD }}>CUSTOM .ZKASM PROGRAMS</p>
              <ul className="mt-1 space-y-0.5" style={{ color: MUTED }}>
                <li>· <b style={{ color: GOLD2 }}>run new</b> or <b style={{ color: GOLD2 }}>run upload</b> opens the program editor — author a program or upload/drag-drop a .zkasm file.</li>
                <li>· Validate on the real interpreter (assembler errors are shown with the offending line), prove it with winterfell or stwo, then save it.</li>
                <li>· Saved programs live in the SQLite registry: <b style={{ color: GOLD2 }}>run myprog</b> · <b style={{ color: GOLD2 }}>prove myprog stwo</b> · <b style={{ color: GOLD2 }}>run show myprog</b> · <b style={{ color: GOLD2 }}>run rm myprog</b>.</li>
                <li>· The registry only accepts programs that assemble, halt, and pass all 33 AIR constraints.</li>
              </ul>
            </div>
            <div>
              <p className="font-bold" style={{ color: GOLD }}>LOCAL (client-side)</p>
              <p style={{ color: MUTED }}>theme, themes, boot, clear, about, version, customize, halt, prooflab</p>
            </div>
            <div>
              <p className="font-bold" style={{ color: GOLD }}>WHAT IS REAL</p>
              <ul className="mt-1 space-y-0.5" style={{ color: MUTED }}>
                <li>· Every proof, receipt, settlement, claim and benchmark on this page is computed server-side and stored in SQLite.</li>
                <li>· AIR-STARK receipts (winterfell / stwo): SHA-256 commitment chain, Merkle paths, 33 numerically-checked constraints, tamper-rejecting verification.</li>
                <li>· DATA-INTEGRITY receipts (evm / airllm): real execution and Merkle commitments; AIR constraint lifting is scheduled for v0.2 (labeled as such in the UI).</li>
                <li>· Gasless flow: keccak-256 ERC-4337 v0.6 UserOperations; paymaster sponsors gas on the local anvil-style ledger (chain 31337) until live Sepolia credentials are wired.</li>
              </ul>
            </div>
            <p className="text-[11px]" style={{ color: MUTED }}>API: POST /api/actions · MCP: /api/mcp · SSE mesh: /api/mesh/stream · agent doc: /api/llms.txt</p>
          </div>
        </section>
      </div>
    </div>
  );
}

export function Header({
  scene, cycle, scenesOpen, setScenesOpen, auto, setAuto, onReset, onHelp, onReplay,
  onFullscreen, isFullscreen, onCustomize, onSelectScene, onDemo,
}: {
  scene: string;
  cycle: (d: 1 | -1) => void;
  scenesOpen: boolean; setScenesOpen: (v: boolean) => void;
  auto: boolean; setAuto: (v: boolean) => void;
  onReset: () => void; onHelp: () => void; onReplay: () => void;
  onFullscreen: () => void; isFullscreen: boolean;
  onCustomize: () => void; onSelectScene: (s: string) => void; onDemo: () => void;
}) {
  const SCENE_LABEL: Record<string, string> = {
    boot: "BOOT", cli: "TERMINAL + MESH", prooflab: "PROOF LAB", gasless: "GASLESS 4337", halt: "HALT SEQUENCE", landing: "LANDING",
  };
  const scenes = ["boot", "cli", "prooflab", "gasless", "halt"];
  return (
    <header data-safe-area-sticky-top style={{ top: "var(--safe-area-inset-top)" }} className="sticky z-40 mx-auto w-full max-w-[1240px] px-3 sm:px-6">
      <div className="relative flex flex-wrap items-center gap-2 rounded-2xl border bg-[#0A0800]/95 px-2 py-2 shadow-[0_0_30px_rgba(255,194,75,0.25)] backdrop-blur sm:px-3" style={{ borderColor: LINE }}>
        <div className="flex items-center gap-1">
          <span className="flex items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-1 text-sm font-extrabold tracking-widest" style={{ color: GOLD }}>
            <Terminal size={17} aria-hidden="true" />◆ AirZk — zkvm.host
          </span>
          <button onClick={() => cycle(-1)} aria-label="Previous scene" className="hover-glow rounded-md border px-2 py-1 text-xs font-bold" style={{ borderColor: LINE }}>&lt;</button>
          <button onClick={() => cycle(1)} aria-label="Next scene" className="hover-glow rounded-md border px-2 py-1 text-xs font-bold" style={{ borderColor: LINE }}>&gt;</button>
        </div>
        <button onClick={() => setScenesOpen(!scenesOpen)} className="hover-glow rounded-lg border px-3 py-1 text-xs font-bold" style={{ borderColor: scenesOpen ? GOLD : LINE, color: scenesOpen ? "#000" : GOLD, background: scenesOpen ? GOLD : "rgba(0,0,0,0.4)" }}>
          SCENES: {SCENE_LABEL[scene] ?? scene}
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button onClick={onDemo} className="hover-glow flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-black" style={{ background: GOLD }}><Play size={12} /> DEMO</button>
          <button onClick={onReset} aria-label="Reset scene" className="hover-glow rounded-lg border p-2" style={{ borderColor: LINE, color: GOLD }}><RotateCcw size={14} /></button>
          <button onClick={() => setAuto(!auto)} aria-label="Auto-cycle scenes" className="hover-glow rounded-lg border px-2 py-1 text-xs font-bold" style={{ borderColor: auto ? GOLD : LINE, color: auto ? "#000" : GOLD, background: auto ? GOLD : "rgba(0,0,0,0.4)" }}><Zap size={12} className="inline" /> AUTO</button>
          <button onClick={onCustomize} aria-label="Customize" className="hover-glow rounded-lg border p-2" style={{ borderColor: LINE, color: GOLD }}><Settings2 size={14} /></button>
          <button onClick={onHelp} aria-label="Help" className="hover-glow rounded-lg border p-2" style={{ borderColor: LINE, color: GOLD }}><HelpCircle size={14} /></button>
          <button onClick={onReplay} className="hover-glow rounded-lg border px-2 py-1 text-xs font-bold" style={{ borderColor: LINE, color: GOLD2 }}>REPLAY</button>
          <button onClick={onFullscreen} aria-label="Toggle fullscreen" className="hover-glow rounded-lg border p-2" style={{ borderColor: LINE, color: GOLD }}>
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize size={14} />}
          </button>
        </div>
        {scenesOpen && (
          <div className="absolute left-0 right-0 top-full z-50 mt-2 flex flex-wrap gap-1.5 rounded-xl border bg-[#0A0800]/98 p-2 shadow-2xl backdrop-blur" style={{ borderColor: LINE }}>
            {scenes.map((s) => (
              <button key={s} onClick={() => { setScenesOpen(false); onSelectScene(s); }} className="hover-glow rounded-lg border px-3 py-1.5 text-xs font-bold" style={{ borderColor: scene === s ? GOLD : LINE, color: scene === s ? "#000" : GOLD, background: scene === s ? GOLD : "rgba(0,0,0,0.45)" }}>
                {SCENE_LABEL[s]}
              </button>
            ))}
            <button onClick={() => { setScenesOpen(false); onSelectScene("landing"); }} className="hover-glow ml-auto rounded-lg border px-3 py-1.5 text-xs font-bold" style={{ borderColor: LINE, color: GOLD2 }}>LANDING</button>
          </div>
        )}
      </div>
    </header>
  );
}
