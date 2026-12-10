"use client";
// AirZk — Terminal scene (airzk> prompt, all data commands wired to /api/actions)
// + ProverMesh (live SSE telemetry from /api/mesh/stream)
// + ProgramEditorModal (custom .zkasm: author / upload / validate / prove / save)
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Terminal, Crosshair, Radio, Globe, FileCode2 } from "lucide-react";
import { api } from "@/lib/client/api";
import { ProgramEditorModal } from "./scenes-editor";
import {
  Settings, CliLine, mk, COMMANDS, GOLD, GOLD2, GOLD3, MUTED, LINE, GREEN, ReceiptSummary,
  MeshProver, MeshBackend, PipelineStage, themeById, parseInput, suggestion, shortHash, proverPos, fmtWei,
} from "./consts";

export function useMesh() {
  const [provers, setProvers] = useState<MeshProver[]>([]);
  const [backends, setBackends] = useState<MeshBackend[]>([]);
  const [round, setRound] = useState(0);
  const [lastSync, setLastSync] = useState(0);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const d = await api<any>("mesh.snapshot", {});
        if (!alive) return;
        setProvers(d.provers ?? []);
        setBackends(d.backends ?? []);
        setRound(d.round ?? 0);
        setLastSync(d.lastSync ?? 0);
      } catch {}
    };
    void tick();
    const t = setInterval(() => void tick(), 3000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return { provers, backends, round, lastSync };
}

export function TerminalScreen({
  settings, setSettings, onBoot, onCustomize, onProofLab, onHalt, onGasless, lastReceipt, setLastReceipt,
}: {
  settings: Settings; setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  onBoot: () => void; onCustomize: () => void; onProofLab: () => void; onHalt: () => void; onGasless: () => void;
  lastReceipt: ReceiptSummary | null; setLastReceipt: (r: ReceiptSummary | null) => void;
}) {
  const prompt = `${settings.username}@${settings.hostname}:~$`;
  const [lines, setLines] = useState<CliLine[]>([]);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [demoActive, setDemoActive] = useState(false);
  const [selectedId, setSelectedId] = useState("frankfurt");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorUpload, setEditorUpload] = useState(false);
  const mesh = useMesh();
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const demoRef = useRef(false);

  useEffect(() => {
    setLines([
      mk("STARK PROVER READY — Welcome to AIRZK", "accent"),
      mk(`Boot theme: ${themeById(settings.bootTheme).name} — ${themeById(settings.bootTheme).specs}`, "dim"),
      mk("Type `help` to list commands. `demo` runs the wired 6-step flow. `gasless` settles a proof with 0 user gas.", "dim"),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [lines]);

  const push = (text: string, kind: CliLine["kind"] = "plain") => setLines((p) => [...p, mk(text, kind)]);
  const pushMany = (arr: [string, CliLine["kind"]?][]) => setLines((p) => [...p, ...arr.map(([t, k]) => mk(t, k))]);

  const fail = (e: any) => push(`[ ✗ ] ${e?.message || e}`, "warn");

  // ---------------------------------------------------------------- command engine (wired)
  const runCommand = async (raw: string): Promise<void> => {
    const { cmd, arg } = parseInput(raw);
    if (!cmd) return;
    const argv = arg.split(/\s+/).filter(Boolean);
    setHistory((h) => [...h, raw.trim()]);
    setHistIdx(-1);
    push(`${prompt} ${raw.trim()}`, "in");
    setBusy(true);
    try {
      switch (cmd) {
        case "help":
          push("AIRZK — STARK zkVM for Gasless Ethereum (fully wired backend)", "accent");
          push("SERVER — run prove verify gasless intent bench ledger receipts programs edit status evm airllm mcp adapters map air columns", "dim");
          push("LOCAL  — help demo theme themes boot clear about version customize halt prooflab", "dim");
          push("CUSTOM .ZKASM — `run new` editor · `run upload` file · `run list` registry · `run <name>` · `prove <name> [stwo]`", "dim");
          push("Try: `demo` · `run new` · `prove gasless stwo` · `verify tamper` · `intent 100 200` · `gasless`", "dim");
          break;

        case "status": {
          const s = await api<any>("status.cluster", {});
          push("AIRZK CLUSTER STATUS (live from backend)", "accent");
          push(`Raft leader ........ ${s.leader}  •  term ${s.term}`);
          push(`Health ............. ${s.health}  •  provers ${s.proversOnline}`);
          push(`Proofs persisted ... ${s.proofsGenerated}`);
          push(`Settlements ........ ${s.settlements} · claims ${s.claims}`);
          push(`Paymaster treasury . ${fmtWei(s.paymasterTreasuryWei)} (sponsored ${s.gasSponsoredEvm.toLocaleString()} gas)`);
          break;
        }

        case "air": {
          const d = await api<any>("air.constraints", {});
          push("AIR — 13 COLUMNS • 33 CONSTRAINTS • DEGREE ≤ 2 (server-authoritative)", "accent");
          d.constraints.slice(0, 8).forEach((c: any, i: number) => push(`  ${i + 1}. ${c.formula}`));
          push(`  … ${d.constraints.length - 8} more (see Proof Lab)`, "dim");
          push(`  field ${d.field.name} · p = ${d.field.p}`, "dim");
          break;
        }

        case "columns": {
          push("13 AIR COLUMNS", "accent");
          push("  [0..5]  sel_add, sel_sub, sel_mul, sel_jz, sel_jnz, sel_halt");
          push("  [6] pc  [7] target (ALU operand encoding | jump label+condReg)  [8..11] r0..r3  [12] halted");
          break;
        }

        case "run": case "programs": {
          const sub = cmd === "programs" ? "list" : (argv[0] ?? "gcd").toLowerCase();
          if (sub === "list" || sub === "ls" || sub === "registry") {
            const l = await api<any>("program.list", {});
            push("PROGRAM REGISTRY — saved ● + builtin ◇ (.zkasm)", "accent");
            l.programs.forEach((p: any) =>
              push(`  ${p.origin === "user" ? "●" : "◇"} ${p.name.padEnd(20)} ${(p.origin === "user" ? p.note : "builtin").padEnd(28)} ${p.origin === "user" ? "" : p.note.slice(0, 46)}`));
            push("run <name> executes · prove <name> proves · run show <name> prints source · run rm <name> deletes", "dim");
            break;
          }
          if (sub === "new" || sub === "edit") {
            setEditorUpload(false); setEditorOpen(true);
            push("PROGRAM EDITOR — author a .zkasm program (validate · prove · save to registry)", "dim");
            break;
          }
          if (sub === "upload" || sub === "up") {
            setEditorUpload(true); setEditorOpen(true);
            push("PROGRAM EDITOR — pick a .zkasm file to upload (or drag & drop it onto the editor)…", "dim");
            break;
          }
          if (sub === "show" || sub === "cat") {
            const target = argv[1];
            if (!target) { push("usage: run show <name>", "warn"); break; }
            const p = await api<any>("program.load", { name: target });
            push(`SOURCE ${p.name} (${p.origin})`, "accent");
            p.src.split("\n").forEach((l: string) => push("  " + l));
            break;
          }
          if (sub === "rm" || sub === "delete" || sub === "del") {
            const target = argv[1];
            if (!target) { push("usage: run rm <name>", "warn"); break; }
            const d = await api<any>("program.delete", { name: target });
            push(`[ OK ] deleted ${d.deleted} from the registry`, "accent");
            break;
          }
          // run <name> — resolved server-side: saved programs first, then builtins
          push(`running ${sub} on the interpreter…`, "dim");
          const r = await api<any>("program.run", { name: sub });
          push(`TRACE (pre-state rows · ${r.steps} steps · ${r.program.origin === "user" ? "SAVED PROGRAM" : "builtin"})`, "accent");
          r.trace.forEach((l: string) => push("  " + l));
          push(`[ OK ] ${r.program.name} halted — result ${JSON.stringify(r.result)} · constraints ${r.constraints}`, "accent");
          break;
        }

        case "edit":
          setEditorUpload(false); setEditorOpen(true);
          push("PROGRAM EDITOR — author a .zkasm program (validate · prove · save to registry)", "dim");
          break;

        case "prove": {
          let progArg = (argv[0] ?? "gcd").toLowerCase();
          let backendArg = (argv[1] ?? "").toLowerCase();
          if (progArg === "stwo" || progArg === "winterfell") { backendArg = progArg; progArg = "gcd"; }
          const backend = backendArg === "stwo" ? "stwo" : "winterfell";
          push(`proving ${progArg} with ${backend}…`, "dim");
          const r = await api<any>("program.prove", { name: progArg, backend });
          setLastReceipt(r.receipt);
          push(`[ OK ] ${r.program.name} (${r.program.origin === "user" ? "SAVED PROGRAM" : r.program.origin}) proved in ${r.receipt.proveMs} ms (${r.receipt.sizeBytes} B) · ${r.constraintsPassed}/33 constraints`, "accent");
          push(`  receipt ${r.receipt.id.slice(0, 12)}… · hash ${shortHash(r.receipt.programHash, 12)}`, "accent");
          break;
        }

        case "verify": {
          if (/tamper|bad/i.test(arg)) {
            if (!lastReceipt) { push("no receipt yet — run `prove` first", "warn"); break; }
            push(`soundness probe on ${lastReceipt.label} (flip 1 byte at mid-proof)…`, "dim");
            const v = await api<any>("proof.verify", { receiptId: lastReceipt.id, tamper: true });
            push(`  original .. ${v.originalValid ? "✓ accepted" : "✗"}`);
            push(`  tampered .. ${v.tamperedValid ? "✗ STILL ACCEPTED (BUG)" : "✗ REJECTED"} — ${v.rejection}`, v.tamperedValid ? "warn" : "accent");
            if (v.originalValid && !v.tamperedValid) push("[ OK ] altered proof rejected", "accent");
            break;
          }
          const target = argv[0] ?? lastReceipt?.id;
          if (!target) { push("verify needs a receipt — run `prove` or `receipts` first", "warn"); break; }
          const v = await api<any>("proof.verify", { receiptId: target });
          if (v.mode === "AIR-STARK") {
            push(`VERIFY ${v.label} (${v.backend}) — ${v.valid ? "[ OK ] VALID" : "[ ✗ ] INVALID"}`, v.valid ? "accent" : "warn");
            push(`  ${v.constraintsPassed}/33 constraints · ${v.queriesChecked} merkle paths · ${v.verifyMs} ms`);
            push(`  root ${shortHash(v.merkleRoot, 16)}`, "dim");
          } else if (v.mode === "RUST-AIR") {
            push(`VERIFY ${v.label} (${v.backend}) — ${v.valid ? "VALID" : "INVALID"} · ${v.verifyMs} ms`, v.valid ? "accent" : "warn");
          } else {
            push(`VERIFY ${v.label} (${v.backend}) — DATA-INTEGRITY ${v.valid ? "[ OK ] binding verified" : "[ ✗ ] INVALID"}`, v.valid ? "accent" : "warn");
          }
          break;
        }

        case "receipts": {
          const r = await api<any>("proof.list", { limit: 10 });
          push(`PROOF RECEIPTS (${r.receipts.length})`, "accent");
          r.receipts.forEach((x: ReceiptSummary, i: number) =>
            push(`  ${String(i + 1).padStart(2)}. ${x.label.padEnd(20)} ${x.backend.padEnd(10)} ${x.kind.padEnd(14)} ${x.steps} steps  ${x.proveMs}ms  ${x.sizeBytes}B  ${shortHash(x.id, 8)}`));
          if (r.receipts.length) setLastReceipt(r.receipts[0]);
          break;
        }

        case "gasless": {
          push("gasless simulation: wrap → userop → bundler → entrypoint → ledger…", "dim");
          const g = argv[0]
            ? await api<any>("gasless.submit", { receiptId: argv[0] })
            : await api<any>("gasless.submit", {});
          (g.settlement.pipeline as PipelineStage[]).forEach((p) => push(`  [${p.stage}] ${p.detail}`, p.ok ? "plain" : "warn"));
          push(`[ SIMULATION ] tx ${shortHash(g.settlement.txHash, 18)} · user cost 0.00 ETH · sponsored ${fmtWei(g.settlement.sponsoredWei)}`, "accent");
          push(`  claim anchored: ${g.claim.claimType} — ${g.claim.statement.slice(0, 72)}…`, "dim");
          break;
        }

        case "ledger": {
          const l = await api<any>("ledger.list", { limit: 12 });
          push(`ZERO-TRUST CLAIM LEDGER (${l.claims.length})`, "accent");
          l.claims.forEach((c: any, i: number) =>
            push(`  ${String(i + 1).padStart(2)}. [${c.claimType}] ${c.statement.slice(0, 84)}${c.statement.length > 84 ? "…" : ""}`));
          break;
        }

        case "mcp": {
          if (argv[0] === "call") {
            const tool = argv[1];
            if (!tool) { push("usage: mcp call <tool>", "warn"); break; }
            push(`MCP call ${tool}…`, "dim");
            const r = await api<any>("mcp.call", { tool, args: {} });
            push("[ OK ] " + JSON.stringify(r.result).slice(0, 220) + "…", "accent");
            break;
          }
          const m = await api<any>("mcp.list", {});
          push(`MCP TOOLS (${m.tools.length}) — POST /api/mcp { tool, args }`, "accent");
          m.tools.forEach((t: any) => push(`  ${t.name.padEnd(22)} ${t.description.slice(0, 70)}`));
          break;
        }

        case "adapters": {
          const a = await api<any>("adapters.list", {});
          push("ADAPTERS / ENGINES (MetaVM router)", "accent");
          a.backends.forEach((b: MeshBackend) => push(`  ${b.id.padEnd(16)} ${b.status.padEnd(8)} ${b.kind.padEnd(14)} ${b.note.slice(0, 58)}`));
          push(`  airllm demo → chose ${a.airllmDemo.chosenBackend} · weights root ${shortHash(a.airllmDemo.weightsRoot, 14)}`, "dim");
          break;
        }

        case "evm": {
          const r = await api<any>("adapter.evm", { bytecode: argv[0] });
          push(`[ OK ] Mini-EVM AIR · ${r.receipt.steps} steps · ${r.receipt.sizeBytes} B`, "accent");
          if (r.result.returned) push(`  returned ${r.result.returned}`, "dim");
          setLastReceipt(r.receipt);
          break;
        }

        case "airllm": {
          push("AirLLM RPO routing transcript…", "dim");
          const r = await api<any>("adapter.airllm", { prompt: "route: verify with strongest prover", routingTable: ["winterfell", "stwo", "groth16"] });
          push(`[ OK ] chosen backend: ${r.result.chosenBackend}`, "accent");
          push(`  transcript commitment ${shortHash(r.result.commitment, 20)}`, "dim");
          push(`  receipt ${shortHash(r.receipt.id, 10)} — RPO transcript AIR (${r.receipt.sizeBytes} B)`, "dim");
          setLastReceipt(r.receipt);
          break;
        }

        case "intent": {
          const a = Number(argv[0] ?? 100), b = Number(argv[1] ?? 200);
          push(`intent: swap ${a} → ${b} — EVM adapter (real subset-EVM execution)…`, "dim");
          const r = await api<any>("intent.submit", { a, b });
          push(`  EVM: ${r.evm.steps} steps · ${r.evm.gasUsed} gas · returned ${shortHash(r.evm.returned, 10)}…`, "dim");
          (r.settlement.pipeline as PipelineStage[]).forEach((p) => push(`  [${p.stage}] ${p.detail}`, p.ok ? "plain" : "warn"));
          push(`[ SIMULATION ] tx ${shortHash(r.settlement.txHash, 18)} · user 0.00 ETH`, "accent");
          setLastReceipt(r.receipt);
          break;
        }

        case "bench": {
          push("BENCHMARKS — MEASURED (not estimates)", "accent");
          const b = await api<any>("program.bench", {});
          push("  program             steps    prove      verify    size");
          b.bench.forEach((x: any) =>
            push(`  ${x.label.padEnd(18)} ${String(x.steps).padStart(7)} ${String(x.proveMs + "ms").padStart(9)} ${String(x.verifyMs + "ms").padStart(9)} ${String(x.sizeBytes + "B").padStart(9)}`));
          break;
        }

        case "map": {
          if (!arg) {
            push(`AIRZK // PROVER MESH — ${mesh.provers.length} nodes · 28 links (live SSE)`, "accent");
            mesh.provers.forEach((h) => push(`  ● ${h.city.toUpperCase().padEnd(12)} ${h.region.padEnd(6)} ${String(h.latency).padStart(3)}ms ${h.proofs} proofs ${h.role}${h.leader ? " [PRIMARY]" : ""}`));
            break;
          }
          const q = arg.toLowerCase().replace(/[^a-z]/g, "");
          const h = mesh.provers.find((p) => p.id === q || p.city.toLowerCase().replace(/[^a-z]/g, "") === q || p.city.toLowerCase().replace(/[^a-z]/g, "").startsWith(q));
          if (h) { setSelectedId(h.id); push(`MAP ${h.city.toUpperCase()} — highlighted in the mesh below`, "accent"); push(`  latency ${h.latency}ms · proofs ${h.proofs} · ${h.uptime} uptime`); }
          else push(`No prover for "${arg}". Try: ${mesh.provers.map((p) => p.city.toLowerCase()).join(", ")}`, "warn");
          break;
        }

        case "demo": await runDemo(); break;
        case "clear": setLines([]); break;
        case "boot": onBoot(); break;
        case "prooflab": case "crypt": onProofLab(); break;
        case "gaslessscreen": onGasless(); break;

        case "theme": {
          if (!arg) { const t = themeById(settings.bootTheme); push(`BOOT THEME — ${t.name}`, "accent"); push(`${t.tag} • ${t.specs}`); }
          else if (arg.toLowerCase() === "random") { const n = { ...settings }; const keys = ["mersenne31", "fri-layer", "stark-trace", "winterfell", "air-constraint", "gasless-intent", "gcd-program", "anvil-attest", "soundness", "relayer-4337"]; let next = keys[Math.floor(Math.random() * keys.length)]; if (next === settings.bootTheme) next = keys[(keys.indexOf(next) + 1) % keys.length]; setSettings((s) => ({ ...s, bootTheme: next })); push(`BOOT THEME SET → ${themeById(next).name}`, "accent"); }
          else {
            const f = ["mersenne31", "fri-layer", "stark-trace", "winterfell", "air-constraint", "gasless-intent", "gcd-program", "anvil-attest", "soundness", "relayer-4337"].find((k) => k.replace(/-/g, "") === arg.toLowerCase().replace(/-/g, ""));
            if (f) { setSettings((s) => ({ ...s, bootTheme: f })); push(`BOOT THEME SET → ${themeById(f).name}`, "accent"); }
            else push(`No theme "${arg}". Try: themes`, "warn");
          }
          break;
        }
        case "themes":
          push("BOOT THEMES — 10 RETRO CRT SCREENS", "accent");
          ["mersenne31", "fri-layer", "stark-trace", "winterfell", "air-constraint", "gasless-intent", "gcd-program", "anvil-attest", "soundness", "relayer-4337"].forEach((id, i) =>
            push(`${i + 1}. ${themeById(id).name}${id === settings.bootTheme ? " ← ACTIVE" : ""}`, "accent"));
          break;

        case "about": push("AIRZK — STARK zkVM for Gasless Ethereum", "accent"); push("Prove off-chain. Verify on-chain. Pay zero gas."); push("Every command on this terminal hits the real backend (POST /api/actions).", "dim"); break;
        case "version": push("AIRZK v0.1.0 — STARK zkVM · fully wired full stack", "accent"); break;
        case "customize": onCustomize(); push("Customize panel opened.", "dim"); break;
        case "halt": case "poweroff": push("HALT — entering halt sequence…", "warn"); onHalt(); break;
        default:
          push(`Command not found: ${cmd}`, "warn");
          push(`Did you mean: ${suggestion(cmd)}? Type help.`, "dim");
      }
    } catch (e: any) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const runDemo = async () => {
    if (demoRef.current) return;
    demoRef.current = true;
    setDemoActive(true);
    const seq = ["air", "run gcd", "prove gasless", "verify tamper", "bench", "gasless"];
    for (const c of seq) {
      for (let i = 1; i <= c.length; i++) { setInput(c.slice(0, i)); await new Promise((r) => setTimeout(r, 18)); }
      await new Promise((r) => setTimeout(r, 160));
      setInput("");
      await runCommand(c);
      await new Promise((r) => setTimeout(r, 420));
    }
    setDemoActive(false);
    demoRef.current = false;
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { const v = input; setInput(""); setHint(""); void runCommand(v); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (history.length) { const idx = histIdx === -1 ? history.length - 1 : Math.max(0, histIdx - 1); setHistIdx(idx); setInput(history[idx]); } }
    else if (e.key === "ArrowDown") { e.preventDefault(); if (histIdx >= 0) { const idx = histIdx + 1; if (idx >= history.length) { setHistIdx(-1); setInput(""); } else { setHistIdx(idx); setInput(history[idx]); } } }
    else if (e.key === "Tab") {
      e.preventDefault();
      const m = COMMANDS.filter((c) => c.startsWith(input.trim().toLowerCase()));
      if (m.length === 1) setInput(m[0] + " ");
      else if (m.length > 1) setHint("Tab: " + m.join("  "));
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-4">
      <header data-safe-area-sticky-top style={{ top: "var(--safe-area-inset-top)" }} className="sticky z-20 rounded-2xl border bg-[#0A0800]/95 p-3 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: GOLD, color: "#000" }}><Terminal size={18} /></span>
            <div>
              <h1 className="text-sm font-extrabold leading-none">AIRZK TERMINAL</h1>
              <p className="mt-1 text-[11px]" style={{ color: MUTED }}>{settings.username}@{settings.hostname} · {settings.preset} · theme {themeById(settings.bootTheme).name} · round #{mesh.round}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { setEditorUpload(false); setEditorOpen(true); }} className="hover-glow flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}><FileCode2 size={12} /> [ program editor ]</button>
            <button onClick={onBoot} className="hover-glow rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}>[ replay boot ]</button>
            <button onClick={onProofLab} className="hover-glow rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}>[ proof lab ]</button>
            <button onClick={onGasless} className="hover-glow rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}>[ gasless 4337 ]</button>
            <button onClick={onCustomize} className="hover-glow rounded-full border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}>[ customize ]</button>
            <button onClick={() => void runDemo()} disabled={demoActive} className="hover-glow rounded-full px-3 py-1.5 text-[11px] font-black text-black disabled:opacity-50" style={{ background: GOLD }}>▶ demo</button>
          </div>
        </div>
      </header>
      <main className="flex flex-1 flex-col overflow-hidden rounded-2xl border bg-black" style={{ borderColor: LINE }}>
        <div ref={scrollRef} className="scroll-thin max-h-[58vh] flex-1 overflow-y-auto p-4 text-[12px] leading-relaxed sm:max-h-[62vh] sm:text-[13px]">
          {lines.length === 0 && <p style={{ color: MUTED }}>Terminal ready.</p>}
          {lines.map((l) => (
            <p key={l.id} className="whitespace-pre-wrap [overflow-wrap:anywhere]" style={{ color: l.kind === "in" ? "#fff" : l.kind === "accent" ? GOLD : l.kind === "warn" ? GOLD3 : l.kind === "dim" ? MUTED : "#FFE9B0" }}>{l.text}</p>
          ))}
          {busy && <p className="pulse-soft" style={{ color: GOLD3 }}>…</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="shrink-0 font-bold" style={{ color: GOLD }}>{prompt}</span>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => { setInput(e.target.value); setHint(""); }}
              onKeyDown={onKey}
              disabled={demoActive}
              placeholder="type help — every command hits the real backend"
              className="min-w-[220px] flex-1 bg-transparent text-[#FFE9B0] outline-none placeholder:opacity-40"
              style={{ caretColor: GOLD }}
              aria-label="terminal input"
            />
          </div>
          {hint && <p className="mt-1 text-[10px]" style={{ color: MUTED }}>{hint}</p>}
        </div>
      </main>
      <ProverMesh settings={settings} provers={mesh.provers} backends={mesh.backends} selectedId={selectedId} setSelectedId={setSelectedId} round={mesh.round} lastSync={mesh.lastSync} />
      {editorOpen && (
        <ProgramEditorModal
          autoUpload={editorUpload}
          onClose={() => setEditorOpen(false)}
          onLog={(text, kind) => push(text, kind)}
          onProven={(r) => setLastReceipt(r)}
        />
      )}
      <footer className="rounded-xl border bg-[#0A0800] px-3 py-2 text-center text-[11px]" style={{ borderColor: LINE, color: MUTED }}>AIRZK · zkvm.host · Prove off-chain. Verify on-chain. Pay zero gas.</footer>
    </div>
  );
}

export function ProverMesh({
  settings, provers, backends, selectedId, setSelectedId, round, lastSync,
}: {
  settings: Settings; provers: MeshProver[]; backends: MeshBackend[];
  selectedId: string; setSelectedId: (id: string) => void; round: number; lastSync: number;
}) {
  const selected = useMemo(() => provers.find((p) => p.id === selectedId) ?? provers[0], [provers, selectedId]);
  const online = provers.length;
  return (
    <section aria-label="AIRZK prover mesh" className="overflow-hidden rounded-2xl border bg-black" style={{ borderColor: LINE }}>
      <div className="flex flex-wrap items-center gap-2 border-b bg-black/50 px-3 py-2.5 sm:px-4" style={{ borderColor: LINE }}>
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]" /><span className="h-3 w-3 rounded-full bg-[#febc2e]" /><span className="h-3 w-3 rounded-full" style={{ background: GOLD }} />
        </span>
        <p className="min-w-0 flex-1 text-[12px] font-bold [overflow-wrap:anywhere]" style={{ color: GOLD }}>{settings.username}@{settings.hostname}:~/prover-mesh</p>
        <span className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold text-black" style={{ background: GOLD }}><Globe size={12} /> {online}/12 ONLINE</span>
      </div>
      <div className="px-3 pt-3 sm:px-4">
        <h2 className="text-base font-extrabold tracking-[0.12em] sm:text-lg" style={{ color: GOLD }}>AIRZK // SIMULATED PROVER MESH</h2>
        <p className="mt-1 text-[11px]" style={{ color: MUTED }}>PROVERS {online}/12 · REGIONS 6 · MESH 28 LINKS · LAST SYNC {lastSync}s · PROOF ROUND #{round} · SSE /api/mesh/stream</p>
      </div>
      <div className="scroll-thin overflow-x-auto px-3 pb-1 sm:px-4">
        <div className="relative mx-auto mt-3 min-h-[360px] min-w-[560px] max-w-[820px] rounded-xl border bg-black/60 p-2 sm:min-h-[400px]" style={{ borderColor: LINE }}>
          <div className="pointer-events-none absolute inset-0 opacity-40" style={{ backgroundImage: "radial-gradient(rgba(255,194,75,0.22) 1px, transparent 1px)", backgroundSize: "22px 22px" }} aria-hidden="true" />
          <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {provers.map((h, i) => {
              const a = proverPos(i, provers.length || 1);
              const b = proverPos((i + 1) % (provers.length || 1), provers.length || 1);
              return <line key={`r-${h.id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={GOLD} strokeOpacity="0.35" strokeDasharray="1.2 1.6" className="mesh-line" />;
            })}
            {provers.map((h, i) => {
              const a = proverPos(i, provers.length || 1);
              const b = proverPos((i + 2) % (provers.length || 1), provers.length || 1);
              return <line key={`c-${h.id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={GOLD} strokeOpacity="0.12" />;
            })}
          </svg>
          {provers.map((h, i) => {
            const p = proverPos(i, provers.length || 1);
            const isSel = h.id === selectedId;
            return (
              <button
                key={h.id}
                onClick={() => setSelectedId(h.id)}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                aria-label={`select ${h.city}`}
              >
                <span className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[9px] font-bold ${h.leader ? "node-leader" : "node-pulse"}`} style={{ borderColor: isSel ? GOLD : h.leader ? GOLD2 : LINE, background: isSel ? GOLD : "#0A0800", color: isSel ? "#000" : GOLD }}>
                  ● {h.city}
                </span>
              </button>
            );
          })}
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center">
            <span className="rounded-xl border px-3 py-2 text-[10px] font-black tracking-widest" style={{ borderColor: GOLD, color: GOLD, background: "rgba(255,194,75,0.08)" }}>AIRZK<br />CORE</span>
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-4 px-3 py-3 sm:px-4 lg:flex-row">
        <div className="flex-1 rounded-xl border bg-black/50 p-3" style={{ borderColor: LINE }}>
          <p className="flex items-center gap-2 text-[11px] font-bold tracking-widest" style={{ color: GOLD }}><Radio size={13} /> SELECTED PROVER</p>
          {selected ? (
            <>
              <p className="mt-2 text-sm font-extrabold">{selected.city} {selected.leader && <span style={{ color: GOLD }}>[PRIMARY]</span>}</p>
              <p className="mt-1 text-[12px]" style={{ color: MUTED }}>hostname: {selected.city.toLowerCase().replace(/[^a-z]/g, "")}.{settings.hostname}</p>
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] sm:grid-cols-3">
                <p><span style={{ color: MUTED }}>REGION</span><br />{selected.region}</p>
                <p><span style={{ color: MUTED }}>ROLE</span><br />{selected.role}</p>
                <p><span style={{ color: MUTED }}>LATENCY</span><br /><b style={{ color: GOLD }}>{selected.latency}ms</b></p>
                <p><span style={{ color: MUTED }}>PROOFS</span><br />{selected.proofs.toLocaleString()}</p>
                <p><span style={{ color: MUTED }}>UPTIME</span><br />{selected.uptime}</p>
                <p><span style={{ color: MUTED }}>STAKE</span><br />{selected.stake}</p>
              </div>
            </>
          ) : <p className="mt-2 text-[12px]" style={{ color: MUTED }}>waiting for mesh telemetry…</p>}
        </div>
        <div className="flex-1 rounded-xl border bg-black/50 p-3" style={{ borderColor: LINE }}>
          <p className="text-[11px] font-bold tracking-widest" style={{ color: GOLD }}>BACKENDS (META-VM ROUTER)</p>
          <div className="mt-2 grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-2">
            {backends.map((b) => (
              <div key={b.id} className="rounded-lg border px-2 py-1.5" style={{ borderColor: b.status === "ONLINE" ? LINE : "rgba(255,194,75,0.18)" }}>
                <p className="font-bold" style={{ color: b.status === "ONLINE" ? GOLD : MUTED }}>
                  <span style={{ color: b.status === "ONLINE" ? GREEN : GOLD3 }}>{b.status === "ONLINE" ? "●" : "○"}</span> {b.id}
                  <span className="ml-1.5 rounded px-1 text-[8px]" style={{ background: "rgba(255,194,75,0.14)", color: GOLD2 }}>{b.kind}</span>
                </p>
                <p style={{ color: MUTED }}>{b.note.slice(0, 52)}</p>
              </div>
            ))}
            {!backends.length && <p style={{ color: MUTED }}>waiting…</p>}
          </div>
        </div>
      </div>
      <div className="scroll-thin overflow-x-auto px-3 pb-4 sm:px-4">
        <table className="w-full min-w-[640px] border-collapse text-left text-[12px]">
          <thead>
            <tr className="text-[10px] tracking-widest" style={{ color: MUTED }}>
              {["PROVER", "REGION", "ROLE", "LATENCY", "STATUS", "PROOFS"].map((h) => <th key={h} className="border-b px-2 py-2" style={{ borderColor: LINE }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {provers.map((h) => {
              const isSel = h.id === selectedId;
              return (
                <tr key={h.id} onClick={() => setSelectedId(h.id)} className="cursor-pointer" style={{ background: isSel ? "rgba(255,194,75,0.10)" : undefined }}>
                  <td className="border-b px-2 py-2 font-bold" style={{ borderColor: LINE, color: isSel ? GOLD : "#FFE9B0" }}>{h.city}{h.leader && <span style={{ color: GOLD }}> ★</span>}</td>
                  <td className="border-b px-2 py-2" style={{ borderColor: LINE }}>{h.region}</td>
                  <td className="border-b px-2 py-2" style={{ borderColor: LINE }}>{h.role}</td>
                  <td className="border-b px-2 py-2" style={{ borderColor: LINE }}>{h.latency}ms</td>
                  <td className="border-b px-2 py-2" style={{ borderColor: LINE, color: GREEN }}>● online</td>
                  <td className="border-b px-2 py-2" style={{ borderColor: LINE }}>{h.proofs.toLocaleString()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
