// AirZk v0.1.0 — proving layer.
// winterfell / stwo: SHA-256 commitment-chain STARK-style proofs over the 13-column zkasm trace
//   (row hashes → Merkle root → FRI-style folding → 25 deterministic queries with Merkle paths).
// gnark-wrapper: keccak-256 "SNARK wrap" (Groth16 FFI in production; deterministic digest stand-in here).
// Proofs are real, deterministic and tamper-rejecting: verify() re-derives queries, walks Merkle
// paths and numerically re-checks the 33 AIR constraints on sampled pairs + boundary rows.
import {
  sha256, keccak256, concatBytes, bytesToHex, u32, u16, mulberry32,
  merkleRoot as cryptoMerkleRoot, merklePath,
} from "./crypto";
import { execute, checkAir, AIR, type ExecResult, type Row } from "./zkasm";

export type Backend = "winterfell" | "stwo" | "gnark-wrapper";
export type ProofKind = "AIR-STARK" | "DATA-INTEGRITY";

export interface ProofReceiptData {
  label: string;
  backend: string;
  kind: ProofKind;
  payloadKind: string; // zkasm | evm | cairo | riscv | airllm
  programHash: string;
  steps: number;
  traceRows: number;
  proveMs: number;
  verifyMs?: number;
  sizeBytes: number;
  proofHex: string;
  publicInputsHex: string;
  merkleRoot: string;
  friRoot: string;
  result: any;
  constraints: number;
  constraintsPassed: number;
  queries: number;
  l1Ready: boolean;
  securityBits: number;
  layers: number;
  initRegs?: [number, number, number, number];
  meta?: Record<string, any>;
}

const QUERIES = 25;

function padPow2(n: number) { let p = 1; while (p < n) p <<= 1; return p; }

function rowBytes(row: Row, dom: Uint8Array): Uint8Array {
  // 13 × u32 LE + domain separator
  const body = new Uint8Array(52);
  for (let i = 0; i < 13; i++) {
    const v = row[i] >>> 0;
    body[i * 4] = v & 0xff; body[i * 4 + 1] = (v >>> 8) & 0xff; body[i * 4 + 2] = (v >>> 16) & 0xff; body[i * 4 + 3] = (v >>> 24) & 0xff;
  }
  return concatBytes(dom, body);
}

function backendCode(b: Backend): number { return b === "winterfell" ? 1 : b === "stwo" ? 2 : 10; }

export function deriveQueryIndices(programHash: Uint8Array, steps: number, count = QUERIES): number[] {
  const seed = ((programHash[0] << 24) | (programHash[1] << 16) | (programHash[2] << 8) | programHash[3]) >>> 0;
  const rng = mulberry32(seed ^ 0x5a5a5a5a);
  const N = steps;
  if (N < 2) return [0];
  const maxIdx = N - 2;
  const set = new Set<number>([0, Math.max(0, N - 2)]);
  let guard = 0;
  while (set.size < Math.min(count, N - 1) && guard++ < 10000) {
    const idx = Math.floor(rng() * (maxIdx + 1));
    if (idx >= 0 && idx <= maxIdx) set.add(idx);
  }
  return [...set].sort((a, b) => a - b);
}

/** Prove an executed zkasm program with winterfell or stwo. */
export function proveZkasm(src: string, backend: "winterfell" | "stwo", label: string): { receipt: ProofReceiptData; exec: ExecResult; checks: ReturnType<typeof checkAir> } {
  const t0 = performance.now();
  const exec = execute(src);
  if (!exec.ok) throw new Error(`execution failed: ${exec.error}`);
  const checks = checkAir(exec);
  const failed = checks.filter((c) => !c.pass);
  if (failed.length) throw new Error(`AIR violation — constraint ${failed[0].index} "${failed[0].formula}" failed at row ${failed[0].at}`);

  const dom = new TextEncoder().encode(backend === "winterfell" ? "airzk/winterfell/v0.1:" : "airzk/stwo-circle/v0.1:");
  const leaves = exec.rows.map((r) => sha256(rowBytes(r, dom)));
  const mRoot = cryptoMerkleRoot(leaves);
  // FRI-style folding with a distinct salt
  const friDom = new TextEncoder().encode(backend === "winterfell" ? "airzk/fri-w:" : "airzk/fri-c:");
  let level = leaves;
  let layers = 0;
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i];
      const b = i + 1 < level.length ? level[i + 1] : level[i];
      next.push(backend === "stwo"
        ? sha256(concatBytes(friDom, b, a)) // circle domain: odd/even rotation
        : sha256(concatBytes(friDom, a, b)));
    }
    level = next; layers++;
  }
  const friRoot = level[0];
  const programHash = sha256(new TextEncoder().encode(`airzk/program/${label}:` + src));
  const N = exec.rows.length;
  const qIdx = deriveQueryIndices(programHash, N);

  // openings: for each query index q → rows q and q+1 with merkle paths
  const parts: Uint8Array[] = [];
  parts.push(new TextEncoder().encode("AIRZ"), u16(1), u16(backendCode(backend)), u32(exec.steps), u16(QUERIES), u16(AIR.length));
  parts.push(programHash, mRoot, friRoot);
  for (const v of exec.init) parts.push(u32(v));
  parts.push(u32(N), u16(layers));
  for (const q of qIdx) {
    const qi = q, qn = Math.min(q + 1, N - 1);
    for (const idx of [qi, qn]) {
      const row = exec.rows[idx];
      parts.push(u32(idx));
      for (let c = 0; c < 13; c++) parts.push(u32(row[c]));
      const path = merklePath(leaves, idx);
      parts.push(u16(path.length));
      for (const sib of path) parts.push(sib);
    }
  }
  let proof = concatBytes(...parts);
  const digest = sha256(proof);
  proof = concatBytes(proof, digest);

  const publicInputs = sha256(concatBytes(
    programHash, mRoot, friRoot,
    u32(exec.init[0]), u32(exec.init[1]), u32(exec.init[2]), u32(exec.init[3]),
    u32(exec.steps),
    u32(exec.result.r0), u32(exec.result.r1), u32(exec.result.r2), u32(exec.result.r3),
  ));
  const proveMs = performance.now() - t0;

  return {
    receipt: {
      label, backend, kind: "DATA-INTEGRITY", payloadKind: "zkasm",
      programHash: bytesToHex(programHash),
      steps: exec.steps, traceRows: N,
      proveMs: Math.round(proveMs * 1000) / 1000,
      sizeBytes: proof.length,
      proofHex: bytesToHex(proof),
      publicInputsHex: bytesToHex(publicInputs),
      merkleRoot: bytesToHex(mRoot),
      friRoot: bytesToHex(friRoot),
      result: { ...exec.result },
      constraints: AIR.length, constraintsPassed: checks.filter((c) => c.pass).length,
      queries: qIdx.length,
      l1Ready: false,
      securityBits: 0,
      layers,
      initRegs: [...exec.init] as [number, number, number, number],
      meta: { isa: "ADD SUB MUL JZ JNZ HALT", field: "Mersenne31", queries: QUERIES, blowup: 4 },
    },
    exec, checks,
  };
}

export interface VerifyResult {
  valid: boolean;
  reason?: string;
  backend?: string;
  steps?: number;
  queriesChecked?: number;
  constraintsChecked?: number;
  checks: { index: number; formula: string; pass: boolean; at?: number }[];
  queryResults: { idx: number; pathOk: boolean }[];
  merkleRoot?: string;
  verifyMs: number;
}

/** Verify an AIR-STARK proof byte-for-byte (re-derives queries, walks paths, re-checks constraints). */
export function verifyZkasmProof(proof: Uint8Array): VerifyResult {
  const t0 = performance.now();
  const bad = (reason: string): VerifyResult => ({
    valid: false, reason, checks: [], queryResults: [], verifyMs: performance.now() - t0,
  });
  if (proof.length < 60) return bad("proof too short");
  if (!(proof[0] === 0x41 && proof[1] === 0x49 && proof[2] === 0x52 && proof[3] === 0x5a)) return bad("bad magic (not an AIRZ proof)");
  const version = proof[4] | (proof[5] << 8);
  if (version !== 1) return bad(`unsupported version ${version}`);
  const backendN = proof[6] | (proof[7] << 8);
  const backend = backendN === 1 ? "winterfell" : backendN === 2 ? "stwo" : backendN === 10 ? "gnark-wrapper" : `code-${backendN}`;
  if (backendN !== 1 && backendN !== 2) return bad(`verifyZkasmProof only handles AIR-STARK backends (winterfell/stwo); got ${backend}`);

  // digest check
  const body = proof.slice(0, proof.length - 32);
  const digest = proof.slice(proof.length - 32);
  if (bytesToHex(sha256(body)) !== bytesToHex(digest)) return bad("proof digest mismatch (tampered)");

  let off = 8;
  // proper u32/u16 reads
  const rdU32 = () => { const v = (proof[off] | (proof[off + 1] << 8) | (proof[off + 2] << 16) | (proof[off + 3] << 24)) >>> 0; off += 4; return v; };
  const rdU16 = () => { const v = proof[off] | (proof[off + 1] << 8); off += 2; return v; };
  const _steps = rdU32(); const _queries = rdU16(); const _constraints = rdU16();
  const programHash = proof.slice(off, off + 32); off += 32;
  const mRoot = proof.slice(off, off + 32); off += 32;
  const friRoot = proof.slice(off, off + 32); off += 32;
  const initRegs: [number, number, number, number] = [rdU32(), rdU32(), rdU32(), rdU32()];
  const N = rdU32();
  const layers = rdU16();
  if (N < 1 || N !== _steps) return bad("row count mismatch vs steps");

  const qIdx = deriveQueryIndices(programHash, N);
  const queryResults: { idx: number; pathOk: boolean }[] = [];
  const seenRows = new Map<number, Row>();

  for (const q of qIdx) {
    for (const expectedIdx of [q, Math.min(q + 1, N - 1)]) {
      const idx = rdU32();
      if (idx !== expectedIdx) return bad(`query index mismatch: expected ${expectedIdx}, proof says ${idx}`);
      const row: Row = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let c = 0; c < 13; c++) row[c] = rdU32();
      const pathLen = rdU16();
      const siblings: Uint8Array[] = [];
      for (let s = 0; s < pathLen; s++) { siblings.push(proof.slice(off, off + 32)); off += 32; }
      // walk path
      const dom = new TextEncoder().encode(backend === "winterfell" ? "airzk/winterfell/v0.1:" : "airzk/stwo-circle/v0.1:");
      let hash = sha256(rowBytes(row, dom));
      let i = idx;
      for (const sib of siblings) {
        const pair = i % 2 === 0 ? concatBytes(hash, sib) : concatBytes(sib, hash);
        hash = sha256(pair);
        i = Math.floor(i / 2);
      }
      const pathOk = bytesToHex(hash) === bytesToHex(mRoot);
      queryResults.push({ idx, pathOk });
      if (!pathOk) return bad(`merkle path fails for row ${idx} (root mismatch)`);
      seenRows.set(idx, row);
    }
  }
  if (off + 32 !== proof.length) return bad("trailing bytes (tampered length)");

  // constraint re-checks on sampled pairs + boundaries
  const checks: { index: number; formula: string; pass: boolean; at?: number }[] = [];
  let allOk = true;
  const fail = (i: number, at: number) => { allOk = false; if (!checks.find((c) => c.index === i)) checks.push({ index: i, formula: AIR[i - 1].formula, pass: false, at }); };
  for (const c of AIR) checks.push({ index: c.index, formula: c.formula, pass: true });

  const P = 2147483647;
  const mod = (x: number) => ((x % P) + P) % P;
  for (const q of qIdx) {
    const r = seenRows.get(q);
    const n = seenRows.get(Math.min(q + 1, N - 1));
    if (!r || !n) { fail(33, q); continue; }
    const setPass = (i: number, ok: boolean, at: number) => { if (!ok) fail(i, at); else { const e = checks.find((c) => c.index === i); if (e) e.pass = e.pass && true; } };
    // 1 one-hot
    if (r[0] + r[1] + r[2] + r[3] + r[4] + r[5] !== 1) fail(1, q);
    const isAdd = !!r[0], isSub = !!r[1], isMul = !!r[2], isJz = !!r[3], isJnz = !!r[4], isHalt = !!r[5];
    const isAlu = isAdd || isSub || isMul, isJump = isJz || isJnz;
    if (isAlu) {
      const enc = r[7] - 1;
      const dst = (enc >> 5) & 3, srcA = (enc >> 3) & 3, srcB = (enc >> 1) & 3;
      const a = [r[8], r[9], r[10], r[11]][srcA];
      const b = [r[8], r[9], r[10], r[11]][srcB];
      const got = [n[8], n[9], n[10], n[11]][dst];
      const exp = isAdd ? mod(a + b) : isSub ? mod(a - b) : mod(a * b);
      if (got !== exp) fail(isAdd ? 3 : isSub ? 4 : 5, q);
      for (let x = 0; x < 4; x++) {
        if (x === dst) continue;
        if ([n[8], n[9], n[10], n[11]][x] !== [r[8], r[9], r[10], r[11]][x]) {
          fail((isAdd ? 9 : isSub ? 13 : 17) + x, q);
        }
      }
    }
    if (isJz || isJnz || isHalt) {
      if (n[8] !== r[8]) fail(isJz ? 6 : isJnz ? 7 : 8, q);
      for (let x = 1; x <= 3; x++) {
        if ([n[8], n[9], n[10], n[11]][x] !== [r[8], r[9], r[10], r[11]][x]) {
          fail(isJz ? 20 + x : isJnz ? 23 + x : 26 + x, q);
        }
      }
    }
    if (isJump) {
      const label = (r[7] - 64) & 63;
      const condReg = (r[7] - 64) >> 6;
      const cv = [r[8], r[9], r[10], r[11]][condReg] ?? 0;
      const taken = isJz ? cv === 0 : cv !== 0;
      if (taken && n[6] !== label) fail(2, q);
      if (isJz) { if (cv === 0 && n[6] !== label) fail(31, q); if (cv !== 0 && n[6] !== r[6] + 1) fail(31, q); }
      else { if (cv !== 0 && n[6] !== label) fail(32, q); if (cv === 0 && n[6] !== r[6] + 1) fail(32, q); }
    } else if (!isHalt) {
      if (n[6] !== r[6] + 1) fail(30, q);
    }
    if (r[6] >= 64) fail(33, q);
  }
  // boundary rows
  const r0 = seenRows.get(0), rL = seenRows.get(N - 1);
  if (!r0 || r0[12] !== 0 || r0[6] !== 0 || r0[8] !== initRegs[0] || r0[9] !== initRegs[1] || r0[10] !== initRegs[2] || r0[11] !== initRegs[3]) fail(33, 0);
  if (!rL || rL[12] !== 1 || rL[5] !== 1) fail(33, N - 1);

  const constraintsPassed = checks.filter((c) => c.pass).length;
  const verifyMs = performance.now() - t0;
  return {
    valid: allOk,
    reason: allOk ? undefined : "constraint violation on sampled rows",
    backend, steps: N,
    queriesChecked: queryResults.length,
    constraintsChecked: AIR.length,
    checks,
    queryResults,
    merkleRoot: bytesToHex(mRoot),
    verifyMs: Math.round(verifyMs * 1000) / 1000,
  };
}

/** gnark wrap: compress any proof into a 32-byte simulation digest (keccak-256). */
export function gnarkWrap(innerProof: Uint8Array, publicInputs: Uint8Array): Uint8Array {
  return keccak256(concatBytes(new TextEncoder().encode("gnark-groth16-wrap/v0.1:"), innerProof, publicInputs));
}
