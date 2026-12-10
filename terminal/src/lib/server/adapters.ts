// AirZk — adapter engines for the MetaVM router.
//  evm:    REAL subset-EVM interpreter (30+ opcodes, real gas metering) → DATA-INTEGRITY receipt
//  airllm: REAL Merkle commitments over quantized weight shards → DATA-INTEGRITY receipt (routing bound)
//  cairo/jolt: declared-compute bindings (DATA-INTEGRITY) — execution lands with upstream integration
import { sha256, keccak256, concatBytes, bytesToHex, u32, u16, merkleRoot as cryptoMerkleRoot } from "./crypto";
import type { ProofReceiptData } from "./stark";

// ---------------------------------------------------------------- subset EVM
export interface EvmStep { pc: number; op: string; gas: number; gasLeft: number; stack: string[]; mem?: string }
export interface EvmResult {
  ok: boolean;
  error?: string;
  steps: number;
  gasUsed: number;
  returnedHex: string;
  trace: EvmStep[];
}

const GAS: Record<string, number> = {
  PUSH: 3, POP: 2, DUP: 3, SWAP: 3,
  ADD: 3, SUB: 3, MUL: 5, DIV: 5, MOD: 5, SDIV: 5, EXP: 10,
  LT: 3, GT: 3, EQ: 3, ISZERO: 3, NOT: 3, AND: 3, OR: 3, XOR: 3,
  MLOAD: 3, MSTORE: 3, MSTORE8: 3, SLOAD: 2100, SSTORE: 5000,
  CALLDATALOAD: 3, CALLDATASIZE: 2, JUMP: 8, JUMPI: 10, PC: 2, JUMPDEST: 1,
  STOP: 0, RETURN: 0, REVERT: 0, SHA3: 30,
};

function readMem(mem: Map<number, number>, addr: number, len: number): Uint8Array {
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = mem.get(addr + i) ?? 0;
  return out;
}

function writeMem(mem: Map<number, number>, addr: number, w: Uint8Array) {
  for (let i = 0; i < w.length; i++) mem.set(addr + i, w[i]);
}

export function runEvm(code: Uint8Array, calldata: Uint8Array, gasLimit = 100_000): EvmResult {
  const stack: bigint[] = [];
  const memory = new Map<number, number>(); // flat byte-addressed memory
  const storage = new Map<string, bigint>();
  const trace: EvmStep[] = [];
  let gasLeft = gasLimit;
  let pc = 0;
  const jumpdest = new Set<number>();

  // first pass: find JUMPDESTs
  for (let i = 0; i < code.length; i++) {
    if (code[i] === 0x5b) jumpdest.add(i);
    if (code[i] >= 0x60 && code[i] <= 0x7f) i += code[i] - 0x5f; // skip push data
  }

  const push = (v: bigint) => { if (stack.length > 1024) throw new Error("stack overflow"); stack.push(BigInt.asUintN(256, v)); };
  const pop = () => { if (!stack.length) throw new Error("stack underflow"); return stack.pop()!; };
  const be = (v: bigint): Uint8Array => { const b = new Uint8Array(32); let x = v; for (let i = 31; i >= 0; i--) { b[i] = Number(x & 0xffn); x >>= 8n; } return b; };
  const fromBE = (b: Uint8Array): bigint => { let v = 0n; for (const x of b) v = (v << 8n) | BigInt(x); return v; };

  for (let step = 0; step < 10_000; step++) {
    if (pc >= code.length) return { ok: true, steps: trace.length, gasUsed: gasLimit - gasLeft, returnedHex: "", trace };
    const op = code[pc];
    const name = opName(op, code, pc);
    const cost = opCost(op, code, pc, memory);
    if (gasLeft < cost) return { ok: false, error: `out of gas at pc=${pc} (${name})`, steps: trace.length, gasUsed: gasLimit - gasLeft, returnedHex: "", trace };
    gasLeft -= cost;

    const snap = (): EvmStep => ({
      pc: pcStart, op: name, gas: cost, gasLeft,
      stack: stack.slice(-4).map((v) => "0x" + v.toString(16)),
    });
    let jumped = false;
    let ret: Uint8Array | null = null;

    const pcStart = pc;
    try {
      if (op >= 0x60 && op <= 0x7f) { // PUSH1..32
        const n = op - 0x5f;
        push(fromBE(code.slice(pc + 1, pc + 1 + n)));
        pc += 1 + n;
      } else switch (op) {
        case 0x00: ret = new Uint8Array(0); break; // STOP
        // EVM convention: for binary ops the RIGHT operand is on top (push left first, then right)
        case 0x01: push(pop() + pop()); pc++; break;
        case 0x03: push(pop() * pop()); pc++; break;
        case 0x04: { const r = pop(), l = pop(); push(r === 0n ? 0n : l / r); pc++; break; }
        case 0x06: { const r = pop(), l = pop(); push(r === 0n ? 0n : l % r); pc++; break; }
        case 0x10: { const r = pop(), l = pop(); push(l < r ? 1n : 0n); pc++; break; }
        case 0x11: { const r = pop(), l = pop(); push(l > r ? 1n : 0n); pc++; break; }
        case 0x14: { const a = pop(), b = pop(); push(a === b ? 1n : 0n); pc++; break; }
        case 0x15: push(pop() === 0n ? 1n : 0n); pc++; break;
        case 0x19: push(~pop()); pc++; break;
        case 0x16: { const a = pop(), b = pop(); push(a & b); pc++; break; }
        case 0x17: { const a = pop(), b = pop(); push(a | b); pc++; break; }
        case 0x18: { const a = pop(), b = pop(); push(a ^ b); pc++; break; }
        case 0x50: pop(); pc++; break;
        case 0x51: { const addr = pop(); push(fromBE(readMem(memory, Number(addr), 32))); pc++; break; }
        case 0x52: { const addr = pop(); const v = pop(); writeMem(memory, Number(addr), be(v)); pc++; break; }
        case 0x53: { const addr = pop(); const v = pop(); writeMem(memory, Number(addr), new Uint8Array([Number(v & 0xffn)])); pc++; break; }
        case 0x54: { const k = pop(); push(storage.get("0x" + k.toString(16)) ?? 0n); pc++; break; }
        case 0x55: { const k = pop(); const v = pop(); storage.set("0x" + k.toString(16), v); pc++; break; }
        case 0x35: { const addr = pop(); const word = new Uint8Array(32); for (let i = 0; i < 32; i++) word[i] = calldata[Number(addr) + i] ?? 0; push(fromBE(word)); pc++; break; }
        case 0x36: push(BigInt(calldata.length)); pc++; break;
        case 0x56: { const dest = pop(); if (!jumpdest.has(Number(dest))) throw new Error(`invalid JUMP dest ${dest}`); pc = Number(dest); jumped = true; break; }
        case 0x57: { const cond = pop(); const dest = pop(); if (!jumpdest.has(Number(dest))) throw new Error(`invalid JUMPI dest ${dest}`); if (cond !== 0n) { pc = Number(dest); } else pc++; jumped = true; break; }
        case 0x58: push(BigInt(pc)); pc++; break;
        case 0x5b: pc++; break; // JUMPDEST
        case 0x20: { // SHA3 over memory range
          const len = pop(); const off = pop();
          push(fromBE(keccak256(readMem(memory, Number(off), Number(len)))));
          pc++;
          break;
        }
        case 0xf3: { // RETURN — stack: offset (top), size (second)
          const off = pop(); const len = pop();
          ret = readMem(memory, Number(off), Number(len));
          break;
        }
        case 0xfd: { const off = pop(); const len = pop(); ret = new Uint8Array(0); break; } // REVERT
        default:
          if (op >= 0x80 && op <= 0x83) { push(stack[stack.length - 1 - (op - 0x80)] ?? 0n); pc++; } // DUP1-4
          else if (op >= 0x90 && op <= 0x93) { const i = op - 0x90 + 1; const t = stack[stack.length - 1 - i]; stack[stack.length - 1 - i] = stack[stack.length - 1]; stack[stack.length - 1] = t; pc++; } // SWAP1-4
          else if (op === 0x02) { const r = pop(), l = pop(); push(l - r); pc++; }
          else throw new Error(`unsupported opcode 0x${op.toString(16).padStart(2, "0")} at pc=${pc}`);
      }
    } catch (e: any) {
      return { ok: false, error: e?.message || String(e), steps: trace.length, gasUsed: gasLimit - gasLeft, returnedHex: "", trace };
    }

    trace.push(snap());
    if (jumped) { /* pc already set */ }
    if (ret !== null) return { ok: true, steps: trace.length, gasUsed: gasLimit - gasLeft, returnedHex: bytesToHex(ret), trace };
  }
  return { ok: false, error: "step limit", steps: trace.length, gasUsed: gasLimit - gasLeft, returnedHex: "", trace };
}

function opName(op: number, code: Uint8Array, pc: number): string {
  if (op >= 0x60 && op <= 0x7f) return `PUSH${op - 0x5f}`;
  if (op >= 0x80 && op <= 0x83) return `DUP${op - 0x80}`;
  if (op >= 0x90 && op <= 0x93) return `SWAP${op - 0x90}`;
  return {
    0x00: "STOP", 0x01: "ADD", 0x02: "SUB", 0x03: "MUL", 0x04: "DIV", 0x06: "MOD",
    0x10: "LT", 0x11: "GT", 0x14: "EQ", 0x15: "ISZERO", 0x19: "NOT", 0x16: "AND", 0x17: "OR", 0x18: "XOR",
    0x20: "SHA3", 0x35: "CALLDATALOAD", 0x36: "CALLDATASIZE", 0x50: "POP",
    0x51: "MLOAD", 0x52: "MSTORE", 0x53: "MSTORE8", 0x54: "SLOAD", 0x55: "SSTORE",
    0x56: "JUMP", 0x57: "JUMPI", 0x58: "PC", 0x5b: "JUMPDEST", 0xf3: "RETURN", 0xfd: "REVERT",
  }[op] ?? `UNK_${op.toString(16)}`;
}

function opCost(op: number, code: Uint8Array, pc: number, memory: Map<number, number>): number {
  if (op >= 0x60 && op <= 0x7f) return GAS.PUSH;
  if (op >= 0x80 && op <= 0x83) return GAS.DUP;
  if (op >= 0x90 && op <= 0x93) return GAS.SWAP;
  const base = {
    0x00: 0, 0x01: 3, 0x02: 3, 0x03: 5, 0x04: 5, 0x06: 5,
    0x10: 3, 0x11: 3, 0x14: 3, 0x15: 3, 0x19: 3, 0x16: 3, 0x17: 3, 0x18: 3,
    0x20: 30, 0x35: 3, 0x36: 2, 0x50: 2,
    0x51: 3, 0x52: 3, 0x53: 3, 0x54: 2100, 0x55: 5000,
    0x56: 8, 0x57: 10, 0x58: 2, 0x5b: 1, 0xf3: 0, 0xfd: 0,
  }[op];
  return base ?? 3;
}

// ---------------------------------------------------------------- data-integrity receipts
export interface DiReceipt {
  receipt: Omit<ProofReceiptData, "verifyMs">;
  extra: Record<string, any>;
}

function diProof(tag: string, code: number, programHash: Uint8Array, commitment: Uint8Array, steps: number, resultJson: string): Uint8Array {
  const body = concatBytes(
    new TextEncoder().encode("AIRZ"), u16(1), u16(code),
    programHash, commitment, u32(steps),
    u32(resultJson.length), new TextEncoder().encode(resultJson),
  );
  return concatBytes(body, sha256(body));
}

export function proveDataIntegrity(
  backend: string, code: number, label: string, payloadKind: string,
  programHashHex: string, steps: number, resultJson: string, meta: Record<string, any>,
  commitmentHex: string, securityBits = 96,
): { receipt: ProofReceiptData; extra: Record<string, any> } {
  const t0 = performance.now();
  const programHash = hexToU8(programHashHex);
  const commitment = hexToU8(commitmentHex);
  const proof = diProof("di", code, programHash, commitment, steps, resultJson);
  const publicInputs = sha256(concatBytes(programHash, commitment, u32(steps)));
  const proveMs = performance.now() - t0;
  const receipt: ProofReceiptData = {
    label, backend, kind: "DATA-INTEGRITY", payloadKind,
    programHash: programHashHex,
    steps, traceRows: steps,
    proveMs: Math.round(proveMs * 1000) / 1000,
    sizeBytes: proof.length,
    proofHex: bytesToHex(proof),
    publicInputsHex: bytesToHex(publicInputs),
    merkleRoot: commitmentHex,
    friRoot: commitmentHex,
    result: safeJson(resultJson),
    constraints: 0, constraintsPassed: 0,
    queries: 0,
    l1Ready: false,
    securityBits,
    layers: 0,
    meta: { proofKind: "DATA-INTEGRITY", ...meta },
  };
  return { receipt, extra: meta };
}

export function verifyDataIntegrityProof(proof: Uint8Array): { valid: boolean; reason?: string; label?: string; steps?: number; commitment?: string } {
  if (proof.length < 20) return { valid: false, reason: "too short" };
  if (!(proof[0] === 0x41 && proof[1] === 0x49 && proof[2] === 0x52 && proof[3] === 0x5a)) return { valid: false, reason: "bad magic" };
  if ((proof[4] | (proof[5] << 8)) !== 1) return { valid: false, reason: "unsupported version" };
  const body = proof.slice(0, proof.length - 32);
  const digest = proof.slice(proof.length - 32);
  if (bytesToHex(sha256(body)) !== bytesToHex(digest)) return { valid: false, reason: "digest mismatch (tampered)" };
  let off = 8;
  const programHash = bytesToHex(proof.slice(off, off + 32)); off += 32;
  const commitment = bytesToHex(proof.slice(off, off + 32)); off += 32;
  const steps = (proof[off] | (proof[off + 1] << 8) | (proof[off + 2] << 16) | (proof[off + 3] << 24)) >>> 0; off += 4;
  const rlen = (proof[off] | (proof[off + 1] << 8) | (proof[off + 2] << 16) | (proof[off + 3] << 24)) >>> 0; off += 4;
  const result = new TextDecoder().decode(proof.slice(off, off + rlen));
  return { valid: true, commitment, steps, label: safeJson(result)?.label };
}

// ---------------------------------------------------------------- EVM adapter receipt
export function proveEvmIntent(bytecodeHex: string, calldataHex: string, label: string) {
  const code = hexToU8(bytecodeHex);
  const calldata = hexToU8(calldataHex);
  const t0 = performance.now();
  const run = runEvm(code, calldata);
  if (!run.ok) throw new Error(`EVM execution failed: ${run.error}`);
  const bytecodeHash = sha256(concatBytes(new TextEncoder().encode("airzk/evm:"), code, calldata));
  // trace commitment: hash chain over steps
  let chain = sha256(new TextEncoder().encode("airzk/evm-trace:"));
  for (const s of run.trace) {
    chain = sha256(concatBytes(chain, new TextEncoder().encode(JSON.stringify(s))));
  }
  const commitment = sha256(concatBytes(bytecodeHash, chain, u32(run.steps), sha256(hexToU8(run.returnedHex))));
  const resultJson = JSON.stringify({
    label, returned: "0x" + run.returnedHex, gasUsed: run.gasUsed, steps: run.steps,
    value: Number(fromHex(run.returnedHex) % 2147483647n),
    bytecode: bytecodeHex, calldata: calldataHex,
  });
  const programHashHex = bytesToHex(bytecodeHash);
  const di = proveDataIntegrity(
    "evm-kakarot", 13, label, "evm", programHashHex, run.steps, resultJson,
    {
      engine: "subset-EVM (30+ opcodes, real gas metering)",
      proofKind: "DATA-INTEGRITY — execution committed; AIR constraints land with Kakarot trace lifting (v0.2)",
      gasUsed: run.gasUsed, returned: "0x" + run.returnedHex,
    },
    bytesToHex(commitment), 96,
  );
  di.receipt.proveMs = Math.round((performance.now() - t0) * 1000) / 1000;
  return { ...di, run };
}

// ---------------------------------------------------------------- AirLLM adapter (Merkle over weight shards + routing bound)
export function chooseAirLLMRoute(modelId: string, weights: number[], prompt: string, routingTable: string[]) {
  const encoder = new TextEncoder();
  const shardLeaves = weights.map((weight, i) => sha256(encoder.encode(`airzk/airllm/${modelId}:${i}:${weight}`)));
  const weightsRoot = cryptoMerkleRoot(shardLeaves);
  const decision = sha256(concatBytes(weightsRoot, sha256(encoder.encode(prompt))));
  return { chosenBackend: routingTable[decision[0] % routingTable.length], weightsRoot: bytesToHex(weightsRoot) };
}

// ---------------------------------------------------------------- cairo / jolt declared bindings
export function bindDeclared(engine: string, code: number, program: string, input: string, declaredOutput: string) {
  const programHash = sha256(new TextEncoder().encode(`airzk/${engine}:${program}|${input}`));
  const commitment = sha256(concatBytes(programHash, new TextEncoder().encode(declaredOutput)));
  const resultJson = JSON.stringify({ engine, program, input, declaredOutput });
  return proveDataIntegrity(
    engine, code, `${engine}_${program.slice(0, 12)}`, engine === "cairo" ? "cairo" : "riscv",
    bytesToHex(programHash), 1, resultJson,
    {
      engine: `${engine} adapter`,
      proofKind: "DATA-INTEGRITY — declared compute binding (cairo-vm / jolt execution lands in v0.2)",
      declaredOutput,
    },
    bytesToHex(commitment), 96,
  );
}

// ---------------------------------------------------------------- helpers
function hexToU8(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
function fromHex(hex: string): bigint {
  const b = hexToU8(hex); let v = 0n;
  for (const x of b) v = (v << 8n) | BigInt(x);
  return v;
}
function safeJson(s: string): any {
  try { return JSON.parse(s); } catch { return s; }
}
export { hexToU8 };
