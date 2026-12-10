"use client";
// AirZk — Program Editor modal: author / upload / validate / prove / save custom .zkasm programs.
// Roadmap option 2 — "add your own .zkasm files via the run command".
// Everything is wired to the real backend: program.run / program.prove / program.save (SQLite registry).
import React, { useEffect, useRef, useState } from "react";
import { X, FileUp, Play, ShieldCheck, Save, FlaskConical, FileCode2, Upload } from "lucide-react";
import { api } from "@/lib/client/api";
import { GOLD, GOLD2, GOLD3, MUTED, LINE, GREEN, RED, ReceiptSummary, CliLine } from "./consts";

export const EDITOR_TEMPLATES: { id: string; label: string; src: string }[] = [
  {
    id: "blank",
    label: "blank",
    src: `; my_program.airzk — ISA v0.1.0
.init r0=1, r1=2
  ADD r0, r0, r1    ; r0 = 3
  HALT`,
  },
  {
    id: "square_double",
    label: "square·double",
    src: `; square_double — r0 = 2 * r0^2 (MUL chain)
.init r0=9, r1=2
  MUL r0, r0, r0    ; r0 = 81
  MUL r0, r0, r1    ; r0 = 162
  HALT`,
  },
  {
    id: "countdown",
    label: "countdown loop",
    src: `; countdown — JNZ loop until r0 hits 0
.init r0=5, r1=1
loop:
  SUB r0, r0, r1    ; r0 -= 1
  JNZ r0, loop      ; loop while r0 != 0
  HALT`,
  },
  {
    id: "swap_loop",
    label: "gasless swap",
    src: `; gasless.intent — swap 100 -> 200 (JNZ loop)
.init r0=100, r1=2, r2=25, r3=100
  MUL r1, r0, r1     ; r1 = 200 (intent preview)
loop:
  ADD r0, r0, r2     ; x += 25
  SUB r3, r3, r2     ; countdown
  JZ r3, done
  JNZ r1, loop
done:
  HALT`,
  },
];

const ISA_CARD = `ISA v0.1.0                    p = 2^31 - 1
  ADD rD, rA, rB     rD = rA + rB  (mod p)
  SUB rD, rA, rB     rD = rA - rB  (mod p)
  MUL rD, rA, rB     rD = rA * rB  (mod p)
  JZ  rC, label      jump if rC == 0
  JNZ rC, label      jump if rC != 0
  HALT               must be the last instruction
  .init r0=48, r1=18 boundary assertion (row 0)

limits: 4 registers · 64 instructions · 200k steps
trace: 13 columns · 33 AIR constraints (degree <= 2)`;

type Panel =
  | { kind: "idle" }
  | { kind: "busy"; title: string }
  | { kind: "ok"; title: string; lines: string[] }
  | { kind: "err"; title: string; lines: string[] };

export function ProgramEditorModal({
  autoUpload,
  onClose,
  onLog,
  onProven,
}: {
  autoUpload: boolean;
  onClose: () => void;
  onLog: (text: string, kind?: CliLine["kind"]) => void;
  onProven: (receipt: ReceiptSummary) => void;
}) {
  const [name, setName] = useState("");
  const [src, setSrc] = useState(EDITOR_TEMPLATES[1].src);
  const [backend, setBackend] = useState<"winterfell" | "stwo">("winterfell");
  const [panel, setPanel] = useState<Panel>({ kind: "idle" });
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoUpload) fileRef.current?.click();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const readFile = (file: File) => {
    if (file.size > 64_000) {
      setPanel({ kind: "err", title: "file too large", lines: [`${file.name} is ${file.size} bytes — limit is 64 KB`] });
      return;
    }
    const fr = new FileReader();
    fr.onload = () => {
      const text = String(fr.result ?? "");
      setSrc(text);
      if (!name.trim()) setName(file.name.replace(/\.(zkasm|zk|asm|txt)$/i, "").toLowerCase().replace(/[^a-z0-9_.-]+/g, "_").slice(0, 40));
      onLog(`uploaded ${file.name} (${text.length} chars) — validate + save to keep it in the registry`, "dim");
    };
    fr.readAsText(file);
  };

  const doRun = async () => {
    setPanel({ kind: "busy", title: "assembling + executing…" });
    onLog(`run: validating ${name.trim() || "inline program"} on the interpreter…`, "dim");
    try {
      const r = await api<any>("program.run", { src });
      const lines = [
        `steps ${r.steps} · ops ${r.ops} · constraints ${r.constraints}`,
        `result ${JSON.stringify(r.result)}`,
        ...r.trace.slice(0, 6).map((l: string) => "  " + l),
      ];
      if (r.trace.length > 6) lines.push(`  … ${r.trace.length - 6} more trace rows (see terminal)`);
      setPanel({ kind: "ok", title: `executed — halted cleanly`, lines });
      r.trace.forEach((l: string) => onLog("  " + l));
      onLog(`[ OK ] halted — result ${JSON.stringify(r.result)} · constraints ${r.constraints}`, "accent");
    } catch (e: any) {
      setPanel({ kind: "err", title: "rejected by the assembler / interpreter", lines: [e?.message ?? String(e)] });
      onLog(`[ ✗ ] ${e?.message ?? e}`, "warn");
    }
  };

  const doProve = async () => {
    setPanel({ kind: "busy", title: `proving with ${backend}…` });
    onLog(`prove: generating a ${backend} AIR-STARK proof…`, "dim");
    try {
      const r = await api<any>("program.prove", { src, backend, label: name.trim() || undefined });
      onProven(r.receipt);
      setPanel({
        kind: "ok",
        title: `proved — receipt ${r.receipt.id.slice(0, 10)}…`,
        lines: [
          `${r.receipt.proveMs} ms · ${r.receipt.sizeBytes} B · ${r.constraintsPassed}/33 constraints`,
          `program hash ${r.receipt.programHash.slice(0, 16)}…`,
          `verify it:  verify ${r.receipt.id}`,
        ],
      });
      onLog(`[ OK ] proved in ${r.receipt.proveMs} ms (${r.receipt.sizeBytes} B) · ${r.constraintsPassed}/33 constraints`, "accent");
      onLog(`  receipt ${r.receipt.id} — try: verify ${r.receipt.id} · verify tamper · gasless ${r.receipt.id}`, "dim");
    } catch (e: any) {
      setPanel({ kind: "err", title: "prove failed", lines: [e?.message ?? String(e)] });
      onLog(`[ ✗ ] ${e?.message ?? e}`, "warn");
    }
  };

  const doSave = async () => {
    setPanel({ kind: "busy", title: "validating + saving to the SQLite registry…" });
    try {
      const r = await api<any>("program.save", { name: name.trim() || undefined, src });
      setPanel({
        kind: "ok",
        title: `saved — ${r.name}`,
        lines: [
          `steps ${r.steps} · result ${JSON.stringify(r.result)}`,
          r.note,
          `run it from the terminal:  run ${r.name.replace(/\.airzk$/, "")} · prove ${r.name.replace(/\.airzk$/, "")} ${backend}`,
        ],
      });
      onLog(`[ OK ] program saved to the registry: ${r.name} (${r.steps} steps, result ${JSON.stringify(r.result)})`, "accent");
      onLog(`  run ${r.name.replace(/\.airzk$/, "")} · prove ${r.name.replace(/\.airzk$/, "")} · run show ${r.name.replace(/\.airzk$/, "")}`, "dim");
    } catch (e: any) {
      setPanel({ kind: "err", title: "not saved", lines: [e?.message ?? String(e)] });
      onLog(`[ ✗ ] ${e?.message ?? e}`, "warn");
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 pt-[max(1rem,var(--safe-area-inset-top))] backdrop-blur-sm">
      <div className="flex min-h-full items-start justify-center p-3 sm:items-center">
        <section
          className="w-full max-w-[900px] rounded-2xl border bg-[#0A0800] p-4 shadow-2xl sm:p-5"
          style={{ borderColor: LINE }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) readFile(f); }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold"><FileCode2 size={18} style={{ color: GOLD }} /> Program Editor — custom .zkasm</h2>
              <p className="mt-1 text-xs" style={{ color: MUTED }}>
                Author or upload a program · validate on the real interpreter · prove it · save it to the registry. Drag &amp; drop a .zkasm file anywhere.
              </p>
            </div>
            <button onClick={onClose} className="hover-glow rounded-full border p-2" style={{ borderColor: LINE }} aria-label="Close program editor"><X size={16} /></button>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
            {/* left: editor */}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex-1 min-w-[180px]">
                  <span className="text-[10px] font-bold tracking-widest" style={{ color: MUTED }}>PROGRAM NAME</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="my_gcd (saved as my_gcd.airzk)"
                    className="mt-1 w-full rounded-lg border bg-black/60 px-2 py-1.5 text-[12px]"
                    style={{ borderColor: LINE, color: GOLD }}
                  />
                </label>
                <label>
                  <span className="text-[10px] font-bold tracking-widest" style={{ color: MUTED }}>TEMPLATE</span>
                  <select
                    onChange={(e) => { const t = EDITOR_TEMPLATES.find((x) => x.id === e.target.value); if (t) { setSrc(t.src); if (!name.trim()) setName(t.id); } }}
                    className="mt-1 w-full rounded-lg border bg-black/60 px-2 py-[7px] text-[12px]"
                    style={{ borderColor: LINE, color: GOLD2 }}
                    defaultValue=""
                  >
                    <option value="">load template…</option>
                    {EDITOR_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </label>
              </div>

              <label className="mt-2 block">
                <span className="text-[10px] font-bold tracking-widest" style={{ color: MUTED }}>SOURCE (.zkasm)</span>
                <textarea
                  value={src}
                  onChange={(e) => setSrc(e.target.value)}
                  spellCheck={false}
                  rows={14}
                  className="scroll-thin mt-1 w-full rounded-lg border bg-black/70 p-3 font-mono text-[12px] leading-relaxed"
                  style={{ borderColor: LINE, color: "#FFE9B0", caretColor: GOLD, minHeight: "240px" }}
                  aria-label="zkasm source"
                />
              </label>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".zkasm,.zk,.asm,.txt,text/plain"
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); e.currentTarget.value = ""; }}
                />
                <button onClick={() => fileRef.current?.click()} className="hover-glow flex items-center gap-1.5 rounded-full border px-3 py-2 text-[11px] font-bold" style={{ borderColor: LINE, color: GOLD2 }}><Upload size={13} /> UPLOAD .ZKASM</button>
                <button onClick={() => void doRun()} disabled={panel.kind === "busy"} className="hover-glow flex items-center gap-1.5 rounded-full border px-3 py-2 text-[11px] font-bold disabled:opacity-50" style={{ borderColor: LINE, color: GOLD2 }}><Play size={13} /> VALIDATE + RUN</button>
                <div className="flex items-center overflow-hidden rounded-full border" style={{ borderColor: LINE }}>
                  {(["winterfell", "stwo"] as const).map((b) => (
                    <button key={b} onClick={() => setBackend(b)} className="px-3 py-2 text-[11px] font-bold" style={{ background: backend === b ? GOLD : "transparent", color: backend === b ? "#000" : MUTED }}>{b}</button>
                  ))}
                </div>
                <button onClick={() => void doProve()} disabled={panel.kind === "busy"} className="hover-glow flex items-center gap-1.5 rounded-full border px-3 py-2 text-[11px] font-bold disabled:opacity-50" style={{ borderColor: LINE, color: GOLD2 }}><FlaskConical size={13} /> PROVE</button>
                <button onClick={() => void doSave()} disabled={panel.kind === "busy"} className="hover-glow flex items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-black text-black disabled:opacity-50" style={{ background: GOLD }}><Save size={13} /> SAVE TO REGISTRY</button>
              </div>
            </div>

            {/* right: result + ISA reference */}
            <div className="flex min-w-0 flex-col gap-3">
              <div className="rounded-xl border bg-black/50 p-3" style={{ borderColor: panel.kind === "err" ? "rgba(255,85,87,0.5)" : panel.kind === "ok" ? "rgba(75,219,119,0.35)" : LINE }}>
                <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-widest" style={{ color: panel.kind === "err" ? RED : panel.kind === "ok" ? GREEN : GOLD }}>
                  {panel.kind === "err" ? <ShieldCheck size={13} /> : <ShieldCheck size={13} />} {panel.kind === "idle" ? "STATUS" : panel.kind === "busy" ? panel.title : panel.kind === "ok" ? "OK" : "ERROR"}
                </p>
                {panel.kind === "idle" && <p className="mt-2 text-[11px] leading-relaxed" style={{ color: MUTED }}>Validate before saving: the registry only accepts programs that assemble, halt, and pass all 33 AIR constraints.</p>}
                {panel.kind === "busy" && <p className="pulse-soft mt-2 text-[11px]" style={{ color: GOLD3 }}>working — real backend round-trip…</p>}
                {panel.kind === "ok" && (
                  <>
                    <p className="mt-1 text-[12px] font-bold" style={{ color: GOLD }}>{panel.title}</p>
                    {panel.lines.map((l, i) => <p key={i} className="mt-1 whitespace-pre-wrap font-mono text-[11px] leading-relaxed" style={{ color: i === 0 ? "#FFE9B0" : MUTED }}>{l}</p>)}
                  </>
                )}
                {panel.kind === "err" && panel.lines.map((l, i) => <p key={i} className="mt-2 whitespace-pre-wrap font-mono text-[11px] leading-relaxed" style={{ color: RED }}>{l}</p>)}
              </div>
              <div className="rounded-xl border bg-black/50 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-widest" style={{ color: GOLD }}><FileUp size={13} /> ISA QUICK REFERENCE</p>
                <pre className="mt-2 whitespace-pre-wrap font-mono text-[10px] leading-relaxed" style={{ color: MUTED }}>{ISA_CARD}</pre>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
