"use client";
// AirZk terminal — shared constants, types and helpers (ported from the uploaded v4 terminal
// and extended for the fully wired backend: gasless scene, receipts, ledger, MCP).
import React from "react";

export type BootDuration = "60s" | "30s" | "10s" | "Instant";
export type Settings = {
  accent: string; hostname: string; username: string; bootSpeed: BootDuration;
  bootStyle: "Verbose" | "Minimal" | "Cinematic"; showAscii: boolean; showHashes: boolean;
  beep: boolean; preset: string; bootTheme: string;
};
export const DEFAULTS: Settings = {
  accent: "#FFC24B", hostname: "zkvm.host", username: "operator", bootSpeed: "60s",
  bootStyle: "Cinematic", showAscii: true, showHashes: true, beep: true, preset: "Prover Mode", bootTheme: "mersenne31",
};
export const GOLD = "#FFC24B", GOLD2 = "#FFD166", GOLD3 = "#FFAA00", GREEN = "#4BDB77", RED = "#FF5F57", MUTED = "#A68A4A", LINE = "rgba(255,194,75,0.30)";
export const ASCII = ` █████╗ ██╗██████╗ ███████╗██╗  ██╗
██╔══██╗██║██╔══██╗╚══███╔╝██║ ██╔╝
███████║██║██████╔╝  ███╔╝ █████╔╝
██╔══██║██║██╔══██╗ ███╔╝  ██╔═██╗
██║  ██║██║██║  ██║███████╗██║  ██╗
╚═╝  ╚═╝╚═╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝`;

export type BootTheme = { id: string; name: string; tag: string; specs: string; splash: string; lines: string[] };
export const THEMES: BootTheme[] = [
  { id: "mersenne31", name: "MERSENNE31", tag: "BASE FIELD p = 2³¹ − 1", specs: "FIELD ARITHMETIC • 31-BIT PRIME", splash: `\n    ╔════════════════════════════════╗\n    ║   MERSENNE31  p = 2^31 - 1     ║\n    ║   2147483647                    ║\n    ╠════════════════════════════════╣\n    ║   (a + b) mod p  →  XOR + SUB  ║\n    ║   (a * b) mod p  →  31 shifts  ║\n    ╚════════════════════════════════╝\n`, lines: ["FIELD INIT: Mersenne31", "MODULUS CHECK: 2^31 - 1", "GENERATOR VERIFIED", "SIMD LANES: 8 ACTIVE", "FIELD READY"] },
  { id: "fri-layer", name: "FRI LAYER", tag: "25 QUERIES • 128-BIT SECURITY", specs: "BLOWUP 4 • COMMITMENT LAYERS", splash: `\n       L0  ─── L1  ─── L2  ─── L3\n      /  \\   /  \\   /  \\   /  \\\n     ●────● ●────● ●────● ●────●\n       L4  ─── L5  ─── L6  ─── L7\n         QUERIES: 25  BLOWUP: 4x\n`, lines: ["FRI COMMITMENT: L0", "LAYER REDUCTION: 7 layers", "QUERY PHASE: 25 queries", "DEEP POINTS VERIFIED", "FRI READY"] },
  { id: "stark-trace", name: "STARK TRACE", tag: "13 COLUMNS • 33 CONSTRAINTS", specs: "AIR DEGREE 2 • BOUNDARY ASSERTIONS", splash: `\n    ┌────┬────┬────┬────┬────┬────┐\n    │sel │ pc │tgt │ r0 │ r1 │halt│\n    ├────┼────┼────┼────┼────┼────┤\n    │ 1  │ 0  │ 1  │ 48 │ 18 │ 0  │\n    │ 0  │ 6  │ 6  │  6 │ 18 │ 1  │\n    └────┴────┴────┴────┴────┴────┘\n`, lines: ["TRACE INIT", "13 COLUMNS ALLOCATED", "33 CONSTRAINTS LOADED", "BOUNDARY ASSERTIONS SET", "TRACE READY"] },
  { id: "winterfell", name: "WINTERFELL", tag: "PROVER ENGINE v0.11", specs: "SHA-256 • FRI • MERKLE", splash: `\n           .-""""-.\n          / WINTER \\\n         |   FELL   |\n          \\ ENGINE /\n        ╔═══════════════╗\n        ║  AIRZK v0.1.0 ║\n        ╚═══════════════╝\n`, lines: ["WINTERFELL BOOT", "PROVER INIT", "FRI KERNEL LOADED", "MERKLE HASHER ONLINE", "PROVER READY"] },
  { id: "air-constraint", name: "AIR CONSTRAINT", tag: "ONE-HOT • DEGREE 2", specs: "33 POLYNOMIAL IDENTITIES", splash: `\n    sel_add * (n_r0 - r0 - r1) == 0\n    sel_sub * (n_r0 - r0 + r1) == 0\n    sel_mul * (n_r0 - r0 * r1) == 0\n    Σ(sel_i * sel_j) == 0  (one-hot)\n`, lines: ["AIR LOADED", "33 CONSTRAINTS", "DEGREE 2 VERIFIED", "ONE-HOT CHECK OK", "AIR READY"] },
  { id: "gasless-intent", name: "GASLESS INTENT", tag: "OFF-CHAIN PROVE • ON-CHAIN VERIFY", specs: "ETHEREUM • ERC-4337 • PAYMASTER", splash: `\n    ┌─────────────────────────────┐\n    │   INTENT: swap 100 → 200    │\n    │   PROOF: stark:✓            │\n    │   USER COST: 0 ETH          │\n    └─────────────────────────────┘\n`, lines: ["INTENT SIGNED", "PROOF GENERATED", "ATTESTATION SUBMITTED", "GASLESS SETTLE", "INTENT READY"] },
  { id: "gcd-program", name: "GCD(48,18)", tag: "SELF-TEST PROGRAM", specs: "ISA: ADD SUB MUL JZ JNZ HALT", splash: `\n    SUB   r0, r0, r1     ; r0 = 30\n    JNZ   r0, loop       ; ... = 6\n    HALT                 ; r0 = 6 ✓\n`, lines: ["ASM: GCD.SRC", "EXEC: 7 STEPS", "RESULT: r0 = 6", "VERIFY: 0 VIOLATIONS", "GCD READY"] },
  { id: "anvil-attest", name: "ANVIL ATTEST", tag: "LOCAL ETHEREUM • ATTESTATION", specs: "CONTRACT 0x7a3f... • 0 ETH", splash: `\n    ┌──────────────────────────────┐\n    │  ANVIL LOCAL CHAIN 31337     │\n    │  GAS: 0 (proved off-chain)   │\n    └──────────────────────────────┘\n`, lines: ["ANVIL BOOT", "CONTRACT DEPLOYED", "TX SUBMITTED", "ATTESTATION VERIFIED", "ANVIL READY"] },
  { id: "soundness", name: "SOUNDNESS", tag: "TAMPER-REJECT CHECK", specs: "FLIP 1 BYTE → VERIFY REJECTS", splash: `\n    PROOF BYTES: 41,284 B\n    ORIGINAL:  0x9f3a...b81d  ✓\n    TAMPERED:  0x9f3a...b81e  ✗ REJECTED\n    SOUNDNESS: CONFIRMED\n`, lines: ["PROOF CAPTURED", "BYTE FLIPPED AT [0]", "VERIFIER CALLED", "REJECTION CONFIRMED", "SOUNDNESS READY"] },
  { id: "relayer-4337", name: "RELAYER 4337", tag: "ERC-4337 • USEROPERATIONS", specs: "PAYMASTER SPONSORS • USER 0 ETH", splash: `\n    ┌──────────────────────────────┐\n    │  USEROP → BUNDLER → L1       │\n    │  gas: sponsored  user: 0.00  │\n    └──────────────────────────────┘\n`, lines: ["ENTRYPOINT ONLINE", "PAYMASTER FUNDED", "BUNDLER ACCEPTING", "SETTLE BATCHED", "RELAYER READY"] },
];
export const themeById = (id: string) => THEMES.find((t) => t.id === id) || THEMES[0];

export const COMMANDS = [
  "help", "status", "air", "columns", "bench", "demo", "run", "prove", "verify",
  "receipts", "programs", "edit", "gasless", "ledger", "mcp", "adapters", "intent", "airllm",
  "clear", "boot", "theme", "themes", "about", "version", "customize", "halt", "poweroff", "map", "prooflab",
];

export type CliLine = { id: number; text: string; kind?: "in" | "ok" | "warn" | "dim" | "accent" | "plain" };
let lineId = 0;
export const mk = (text: string, kind: CliLine["kind"] = "plain"): CliLine => ({ id: ++lineId, text, kind });

export const STAGES = [
  { name: "BIOS", start: 0.10, label: "firmware check" },
  { name: "FIELD", start: 0.23, label: "Mersenne31 arithmetic" },
  { name: "AIR", start: 0.36, label: "13 cols / 33 constraints" },
  { name: "FRI", start: 0.50, label: "25 queries / 128-bit" },
  { name: "VM", start: 0.63, label: "GCD(48,18) self-test" },
  { name: "PROVER", start: 0.76, label: "Winterfell STARK engine" },
  { name: "VERIFY", start: 0.90, label: "soundness + tamper check" },
  { name: "READY", start: 1, label: "prover ready" },
];

export function parseInput(raw: string) {
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (!trimmed) return { cmd: "", arg: "" };
  const parts = trimmed.split(" ");
  let arg = parts.slice(1).join(" ").trim();
  if ((arg.startsWith('"') && arg.endsWith('"')) || (arg.startsWith("'") && arg.endsWith("'"))) arg = arg.slice(1, -1);
  return { cmd: parts[0].toLowerCase(), arg };
}
export function suggestion(input: string) {
  let best = "help", bestD = 99;
  for (const c of COMMANDS) {
    let d = 0;
    for (let i = 0; i < Math.max(c.length, input.length); i++) if (c[i] !== input[i]) d++;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}
export function durationSeconds(v: BootDuration) { return v === "60s" ? 60 : v === "30s" ? 30 : v === "10s" ? 10 : 0; }
export function fmtClock(sec: number) { const s = Math.max(0, Math.ceil(sec)); return `00:${String(s).padStart(2, "0")}`; }
export function sparkPoints(vals: number[], w = 100, h = 28) {
  if (!vals.length) return "";
  return vals.map((v, i) => `${(i / Math.max(1, vals.length - 1)) * w},${h - (Math.min(100, Math.max(0, v)) / 100) * h}`).join(" ");
}
export function proverPos(i: number, total: number) {
  const a = (i / total) * Math.PI * 2 - Math.PI / 2;
  return { x: 50 + 38 * Math.cos(a), y: 50 + 42 * Math.sin(a) };
}
export function shortHash(h?: string, n = 10) { return h ? h.slice(0, n) + "…" + h.slice(-6) : "—"; }
export function fmtWei(wei: string | number): string {
  const v = typeof wei === "string" ? Number(BigInt(wei)) : wei;
  if (!Number.isFinite(v)) return "—";
  return (v / 1e18).toFixed(6) + " ETH";
}

// ---- shared backend types
export interface ReceiptSummary {
  id: string; label: string; backend: string; kind: string; payloadKind: string;
  programHash: string; steps: number; traceRows: number; proveMs: number; verifyMs: number;
  sizeBytes: number; merkleRoot: string; result: any; constraints: number; queries: number;
  l1Ready: boolean; verified: boolean; createdAt: string;
}
export interface MeshProver {
  id: string; city: string; region: string; role: string; uptime: string;
  latency: number; proofs: number; stake: string; leader?: boolean;
}
export interface MeshBackend { id: string; engine: string; kind: string; status: string; note: string }
export interface GaslessStatus {
  paymaster: string; entryPoint: string; bundler: string;
  treasuryWei: string; sponsoredWei: string; gasSponsoredEvm: number; opsCount: number; claims: number;
  chain: any;
  settlements: { id: string; receiptLabel: string; txHash: string; userOpHash: string; gasSponsored: number; status: string; createdAt: string }[];
}
export interface PipelineStage { stage: string; detail: string; ok: boolean }
