// AirZk v0.1.0 — .zkasm assembler + interpreter + 13-column execution trace + 33-constraint AIR checker.
//
// ISA v0.1.0 (canonical):
//   ALU:    ADD|SUB|MUL rD, rA, rB     — all operands registers r0..r3 (constants via .init; no ALU immediates)
//   Jumps:  JZ|JNZ rC, label           — taken when rC==0 (JZ) / rC≠0 (JNZ); program limit 64 instructions
//   Halt:   HALT (must be the last instruction)
//   Directive: .init r0=48, r1=18      — boundary assertion for row 0
//
// Trace columns (13, Mersenne31): sel_add sel_sub sel_mul sel_jz sel_jnz sel_halt pc target r0 r1 r2 r3 halted
//   target column encoding:
//     ALU rows:  (dst<<5)|(srcA<<3)|(srcB<<1)|1   → 1..63   (bit0=1 marks ALU encoding)
//     jump rows: 64 + label + 64*condReg          → 64..319
//     HALT rows: 0
import { fAdd, fSub, fMul, fNormalize, type F } from "./field";

export const FIELD_P = 2147483647;
export const COLUMNS = ["sel_add", "sel_sub", "sel_mul", "sel_jz", "sel_jnz", "sel_halt", "pc", "target", "r0", "r1", "r2", "r3", "halted"] as const;
export type Row = [F, F, F, F, F, F, F, F, F, F, F, F, F];

export interface Instr {
  op: "ADD" | "SUB" | "MUL" | "JZ" | "JNZ" | "HALT";
  pc: number;
  dst: number; srcA: number; srcB: number;
  target: number; // instruction index for jumps, 0 halt, operand-encoding set at trace time
  condReg?: number;
  label?: string;
  text: string;
}

export interface ExecResult {
  ok: boolean;
  error?: string;
  steps: number;
  rows: Row[];
  ops: string[];
  result: { r0: F; r1: F; r2: F; r3: F };
  init: [F, F, F, F];
  instructions: Instr[];
}

export function assemble(src: string): { instructions: Instr[]; init: [F, F, F, F] } {
  const instructions: Instr[] = [];
  const labels: Record<string, number> = {};
  const fixups: { idx: number; label: string }[] = [];
  const init: [F, F, F, F] = [0, 0, 0, 0];

  const reg = (tok: string): number => {
    const t = tok.trim().toLowerCase();
    if (t === "r0") return 0; if (t === "r1") return 1; if (t === "r2") return 2; if (t === "r3") return 3;
    throw new Error(`unknown register "${tok}" (ISA v0.1.0 has r0..r3)`);
  };

  for (const raw of src.split(/\r?\n/)) {
    let line = raw.replace(/;.*$/, "").replace(/#.*$/, "").replace(/\/\/.*$/, "").trim();
    if (!line) continue;
    const lbl = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
    if (lbl) {
      if (labels[lbl[1]] !== undefined) throw new Error(`duplicate label "${lbl[1]}"`);
      labels[lbl[1]] = instructions.length;
      line = lbl[2].trim();
      if (!line) continue;
    }
    if (/^\.init/i.test(line)) {
      for (const part of line.slice(5).split(",")) {
        const m = part.trim().match(/^r([0-3])\s*=\s*(\d+)$/i);
        if (!m) throw new Error(`bad .init "${part.trim()}" — expected .init r0=48, r1=18`);
        init[Number(m[1])] = fNormalize(BigInt(m[2]));
      }
      continue;
    }
    if (/^(LOAD|STORE)\b/i.test(line)) throw new Error("LOAD/STORE reserved for v0.2.0 (no memory columns in the 13-column AIR yet)");
    if (/^\.(mem|bounds)/i.test(line)) continue;

    const parts = line.split(/[\s,]+/).filter(Boolean);
    const op = parts[0].toUpperCase() as Instr["op"];
    const pc = instructions.length;
    const base = { pc, label: undefined as string | undefined, text: line };

    switch (op) {
      case "ADD": case "SUB": case "MUL": {
        if (parts.length !== 4) throw new Error(`${op} needs 3 register operands: ${line}`);
        const dst = reg(parts[1]), srcA = reg(parts[2]), srcB = reg(parts[3]);
        instructions.push({ op, ...base, dst, srcA, srcB, target: 0 });
        break;
      }
      case "JZ": case "JNZ": {
        if (parts.length !== 3) throw new Error(`${op} needs a register and a label: ${line}`);
        const condReg = reg(parts[1]);
        instructions.push({ op, ...base, dst: 0, srcA: 0, srcB: 0, condReg, target: 0 });
        fixups.push({ idx: pc, label: parts[2] });
        break;
      }
      case "HALT":
        instructions.push({ op, ...base, dst: 0, srcA: 0, srcB: 0, target: 0 });
        break;
      default:
        throw new Error(`unknown instruction "${parts[0]}" (ISA v0.1.0: ADD SUB MUL JZ JNZ HALT)`);
    }
  }

  if (instructions.length === 0) throw new Error("empty program");
  if (instructions.length > 64) throw new Error("program exceeds 64 instructions (v0.1.0 trace-encoding budget)");
  if (instructions[instructions.length - 1].op !== "HALT") throw new Error("program must end with HALT");
  for (const f of fixups) {
    const t = labels[f.label];
    if (t === undefined) throw new Error(`unknown label "${f.label}"`);
    instructions[f.idx].target = t;
  }
  return { instructions, init };
}

export function execute(src: string, maxSteps = 200_000): ExecResult {
  try {
    const { instructions, init } = assemble(src);
    const regs: [F, F, F, F] = [init[0], init[1], init[2], init[3]];
    const rows: Row[] = [];
    const ops: string[] = [];
    let pc = 0, steps = 0;

    for (;;) {
      if (steps >= maxSteps) return { ok: false, error: `step limit exceeded (${maxSteps}) — infinite loop?`, steps, rows, ops, result: { r0: regs[0], r1: regs[1], r2: regs[2], r3: regs[3] }, init, instructions };
      const ins = instructions[pc];
      if (!ins) return { ok: false, error: `pc ${pc} out of range`, steps, rows, ops, result: { r0: regs[0], r1: regs[1], r2: regs[2], r3: regs[3] }, init, instructions };

      // trace convention: each row is the PRE-state at instruction entry
      // (constraints read row as inputs, row+1 as outputs; boundary row(0) == .init)
      const pre: [F, F, F, F] = [regs[0], regs[1], regs[2], regs[3]];
      const row: Row = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      let nextPc = pc + 1;
      let rowHalted = false;

      switch (ins.op) {
        case "ADD": row[0] = 1; row[7] = (ins.dst << 5) | (ins.srcA << 3) | (ins.srcB << 1) | 1; regs[ins.dst] = fAdd(regs[ins.srcA], regs[ins.srcB]); break;
        case "SUB": row[1] = 1; row[7] = (ins.dst << 5) | (ins.srcA << 3) | (ins.srcB << 1) | 1; regs[ins.dst] = fSub(regs[ins.srcA], regs[ins.srcB]); break;
        case "MUL": row[2] = 1; row[7] = (ins.dst << 5) | (ins.srcA << 3) | (ins.srcB << 1) | 1; regs[ins.dst] = fMul(regs[ins.srcA], regs[ins.srcB]); break;
        case "JZ": {
          row[3] = 1; row[7] = 64 + ins.target + 64 * (ins.condReg ?? 0);
          if (regs[ins.condReg ?? 0] === 0) nextPc = ins.target;
          break;
        }
        case "JNZ": {
          row[4] = 1; row[7] = 64 + ins.target + 64 * (ins.condReg ?? 0);
          if (regs[ins.condReg ?? 0] !== 0) nextPc = ins.target;
          break;
        }
        case "HALT": row[5] = 1; row[12] = 1; rowHalted = true; break;
      }
      row[6] = pc;
      row[8] = pre[0]; row[9] = pre[1]; row[10] = pre[2]; row[11] = pre[3];
      rows.push(row);
      ops.push(ins.op);
      steps++;
      if (rowHalted) break;
      pc = nextPc;
      if (pc >= instructions.length) return { ok: false, error: `fell off program end at pc ${pc} — missing HALT?`, steps, rows, ops, result: { r0: regs[0], r1: regs[1], r2: regs[2], r3: regs[3] }, init, instructions };
    }

    return { ok: true, steps, rows, ops, result: { r0: regs[0], r1: regs[1], r2: regs[2], r3: regs[3] }, init, instructions };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e), steps: 0, rows: [], ops: [], result: { r0: 0, r1: 0, r2: 0, r3: 0 }, init: [0, 0, 0, 0], instructions: [] };
  }
}

// ---------------------------------------------------------------- AIR — the authoritative 33 constraints
export interface AirConstraint { index: number; formula: string; note: string; }

export const AIR: AirConstraint[] = [
  { index: 1, formula: "Σsel − 1 == 0", note: "one-hot: exactly one selector active per row" },
  { index: 2, formula: "(sel_jz + sel_jnz) · (next.pc − label) == 0", note: "jump rows honor the label target (label = (target−64) & 63)" },
  { index: 3, formula: "sel_add · (n_rD − rA − rB) == 0", note: "ADD writes the decoded destination register (mod p)" },
  { index: 4, formula: "sel_sub · (n_rD − rA + rB) == 0", note: "SUB writes the decoded destination register (mod p)" },
  { index: 5, formula: "sel_mul · (n_rD − rA · rB) == 0", note: "MUL writes the decoded destination register (mod p)" },
  { index: 6, formula: "sel_jz · (n_r0 − r0) == 0", note: "JZ preserves r0" },
  { index: 7, formula: "sel_jnz · (n_r0 − r0) == 0", note: "JNZ preserves r0" },
  { index: 8, formula: "sel_halt · (n_r0 − r0) == 0", note: "HALT preserves r0" },
  { index: 9, formula: "sel_add · [r0≠dst] · (n_r0 − r0) == 0", note: "ADD preserves untouched r0" },
  { index: 10, formula: "sel_add · [r1≠dst] · (n_r1 − r1) == 0", note: "ADD preserves untouched r1" },
  { index: 11, formula: "sel_add · [r2≠dst] · (n_r2 − r2) == 0", note: "ADD preserves untouched r2" },
  { index: 12, formula: "sel_add · [r3≠dst] · (n_r3 − r3) == 0", note: "ADD preserves untouched r3" },
  { index: 13, formula: "sel_sub · [r0≠dst] · (n_r0 − r0) == 0", note: "SUB preserves untouched r0" },
  { index: 14, formula: "sel_sub · [r1≠dst] · (n_r1 − r1) == 0", note: "SUB preserves untouched r1" },
  { index: 15, formula: "sel_sub · [r2≠dst] · (n_r2 − r2) == 0", note: "SUB preserves untouched r2" },
  { index: 16, formula: "sel_sub · [r3≠dst] · (n_r3 − r3) == 0", note: "SUB preserves untouched r3" },
  { index: 17, formula: "sel_mul · [r0≠dst] · (n_r0 − r0) == 0", note: "MUL preserves untouched r0" },
  { index: 18, formula: "sel_mul · [r1≠dst] · (n_r1 − r1) == 0", note: "MUL preserves untouched r1" },
  { index: 19, formula: "sel_mul · [r2≠dst] · (n_r2 − r2) == 0", note: "MUL preserves untouched r2" },
  { index: 20, formula: "sel_mul · [r3≠dst] · (n_r3 − r3) == 0", note: "MUL preserves untouched r3" },
  { index: 21, formula: "sel_jz · (n_r1 − r1) == 0", note: "JZ preserves r1" },
  { index: 22, formula: "sel_jz · (n_r2 − r2) == 0", note: "JZ preserves r2" },
  { index: 23, formula: "sel_jz · (n_r3 − r3) == 0", note: "JZ preserves r3" },
  { index: 24, formula: "sel_jnz · (n_r1 − r1) == 0", note: "JNZ preserves r1" },
  { index: 25, formula: "sel_jnz · (n_r2 − r2) == 0", note: "JNZ preserves r2" },
  { index: 26, formula: "sel_jnz · (n_r3 − r3) == 0", note: "JNZ preserves r3" },
  { index: 27, formula: "sel_halt · (n_r1 − r1) == 0", note: "HALT preserves r1" },
  { index: 28, formula: "sel_halt · (n_r2 − r2) == 0", note: "HALT preserves r2" },
  { index: 29, formula: "sel_halt · (n_r3 − r3) == 0", note: "HALT preserves r3" },
  { index: 30, formula: "(1 − sel_jz − sel_jnz − sel_halt) · (next.pc − pc − 1) == 0", note: "sequential rows advance pc by 1" },
  { index: 31, formula: "sel_jz: rC==0 ⇒ next.pc == label (else pc+1)", note: "JZ branch condition (rC decoded from target)" },
  { index: 32, formula: "sel_jnz: rC≠0 ⇒ next.pc == label (else pc+1)", note: "JNZ branch condition (rC decoded from target)" },
  { index: 33, formula: "row(0): pc==0 ∧ halted==0 ∧ r0..r3 == .init  ·  row(N−1): sel_halt==1 ∧ halted==1  ·  pc < 64", note: "boundary assertions" },
];

const P = 2147483647;
const mod = (x: number) => ((x % P) + P) % P;

/** Check all 33 constraints over the full trace. Returns pass/fail with violation row index. */
export function checkAir(exec: ExecResult): { index: number; formula: string; note: string; pass: boolean; at?: number }[] {
  const out: { index: number; formula: string; note: string; pass: boolean; at?: number }[] = [];
  const rows = exec.rows;
  const N = rows.length;
  const fails: Record<number, number> = {}; // constraint index -> first failing row
  const fail = (i: number, at: number) => { if (fails[i] === undefined) fails[i] = at; };

  const passCount = new Array(34).fill(true);

  for (let i = 0; i < N; i++) {
    const r = rows[i];
    const n = i + 1 < N ? rows[i + 1] : r;
    const selSum = r[0] + r[1] + r[2] + r[3] + r[4] + r[5];
    if (selSum !== 1) fail(1, i);

    const isAdd = !!r[0], isSub = !!r[1], isMul = !!r[2], isJz = !!r[3], isJnz = !!r[4], isHalt = !!r[5];
    const isAlu = isAdd || isSub || isMul;
    const isJump = isJz || isJnz;

    if (isAlu) {
      const enc = r[7] - 1; // bit0 was the ALU marker
      const dst = (enc >> 5) & 3, srcA = (enc >> 3) & 3, srcB = (enc >> 1) & 3;
      const a = r[8 + srcA] ?? 0; // r0..r3 live at cols 8..11
      const b = r[8 + srcB] ?? 0;
      const val = [n[8], n[9], n[10], n[11]][dst];
      const expected = isAdd ? mod(a + b) : isSub ? mod(a - b) : mod(a * b);
      const ci = isAdd ? 3 : isSub ? 4 : 5;
      if (val !== expected) fail(ci, i);
      // preservation 9-20
      for (let x = 0; x < 4; x++) {
        if (x === dst) continue;
        const nval = [n[8], n[9], n[10], n[11]][x];
        if (nval !== r[8 + x]) {
          const base = isAdd ? 9 : isSub ? 13 : 17;
          fail(base + x, i);
        }
      }
    }
    if (isJz || isJnz || isHalt) {
      // preservation of all 4 registers: r0 (6/7/8) and r1..r3 (21-29)
      const c0 = isJz ? 6 : isJnz ? 7 : 8;
      if (n[8] !== r[8]) fail(c0, i);
      for (let x = 1; x <= 3; x++) {
        const base = isJz ? 20 + x : isJnz ? 23 + x : 26 + x; // jz:21,22,23 jnz:24,25,26 halt:27,28,29
        if (n[8 + x] !== r[8 + x]) fail(base, i);
      }
    }
    if (isJump && n !== r) {
      const label = (r[7] - 64) & 63;
      const condReg = (r[7] - 64) >> 6;
      const condVal = [r[8], r[9], r[10], r[11]][condReg] ?? 0;
      const taken = isJz ? condVal === 0 : condVal !== 0;
      if (taken && n[6] !== label) fail(2, i);
      if (isJz) {
        if (condVal === 0 && n[6] !== label) fail(31, i);
        if (condVal !== 0 && n[6] !== r[6] + 1) fail(31, i);
      } else {
        if (condVal !== 0 && n[6] !== label) fail(32, i);
        if (condVal === 0 && n[6] !== r[6] + 1) fail(32, i);
      }
    }
    if (!isJump && !isHalt && i + 1 < N && n[6] !== r[6] + 1) fail(30, i);
    if (r[6] >= 64) fail(33, i);
  }

  // boundary
  const first = rows[0], last = rows[N - 1];
  if (!first || first[12] !== 0 || first[6] !== 0 || first[8] !== (exec.init?.[0] ?? 0) || first[9] !== (exec.init?.[1] ?? 0) || first[10] !== (exec.init?.[2] ?? 0) || first[11] !== (exec.init?.[3] ?? 0)) fail(33, 0);
  if (!last || last[12] !== 1 || last[5] !== 1) fail(33, N - 1);

  for (const c of AIR) out.push({ ...c, pass: fails[c.index] === undefined, at: fails[c.index] });
  return out;
}
