// AirZk server core — crypto primitives: SHA-256, Keccak-256 (Ethereum), Merkle trees, tiny ABI encoding.
import { createHash } from "crypto";

// ---------------------------------------------------------------- SHA-256
export function sha256(data: Uint8Array | string): Uint8Array {
  return createHash("sha256").update(data).digest();
}

export function sha256Hex(data: Uint8Array | string): string {
  return bytesToHex(sha256(data));
}

// ---------------------------------------------------------------- Keccak-256 (Ethereum flavour, pad 0x01)
const RC: bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

// rotation offsets r[x][y], x horizontal 0..4, y vertical 0..4
const RHO: number[][] = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
];

const MASK = (1n << 64n) - 1n;
function rotl64(v: bigint, n: number): bigint {
  if (n === 0) return v & MASK;
  return ((v << BigInt(n)) | (v >> BigInt(64 - n))) & MASK;
}

function keccakF(state: bigint[]) {
  // state[i] = lane(x=i%5, y=Math.floor(i/5)); lane index = x + 5*y
  for (let round = 0; round < 24; round++) {
    // theta
    const C: bigint[] = new Array(5).fill(0n);
    for (let x = 0; x < 5; x++)
      for (let y = 0; y < 5; y++) C[x] ^= state[x + 5 * y];
    const D: bigint[] = new Array(5).fill(0n);
    for (let x = 0; x < 5; x++) D[x] = C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) state[x + 5 * y] ^= D[x];
    // rho + pi
    const B: bigint[] = new Array(25).fill(0n);
    for (let x = 0; x < 5; x++)
      for (let y = 0; y < 5; y++)
        B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl64(state[x + 5 * y], RHO[x][y]);
    // chi
    for (let x = 0; x < 5; x++)
      for (let y = 0; y < 5; y++) {
        const i = x + 5 * y;
        state[i] = B[i] ^ (~B[(x + 1) % 5 + 5 * y] & B[(x + 2) % 5 + 5 * y]) & MASK;
      }
    // iota
    state[0] ^= RC[round];
  }
}

export function keccak256(data: Uint8Array | string): Uint8Array {
  const input = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const RATE = 136; // 1088 bits for 256-bit security
  // pad: 0x01 ... 0x80 (Keccak, not SHA3)
  const padded = new Uint8Array(Math.max(RATE, ((input.length / RATE | 0) + 1) * RATE));
  padded.set(input);
  padded[input.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const state: bigint[] = new Array(25).fill(0n);
  for (let off = 0; off < padded.length; off += RATE) {
    for (let i = 0; i < RATE / 8; i++) {
      let lane = 0n;
      for (let b = 7; b >= 0; b--) lane = (lane << 8n) | BigInt(padded[off + i * 8 + b]);
      state[i] ^= lane;
    }
    keccakF(state);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) {
    let lane = state[i];
    for (let b = 0; b < 8; b++) {
      out[i * 8 + b] = Number(lane & 0xffn);
      lane >>= 8n;
    }
  }
  return out;
}

export function keccak256Hex(data: Uint8Array | string): string {
  return bytesToHex(keccak256(data));
}

// ---------------------------------------------------------------- Merkle (binary, duplicate-last padding)
export function merkleRoot(leaves: Uint8Array[]): Uint8Array {
  if (leaves.length === 0) return sha256(new Uint8Array(0));
  let level = leaves.map((l) => l as Uint8Array);
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const a = level[i];
      const b = i + 1 < level.length ? level[i + 1] : level[i];
      next.push(sha256(concatBytes(a, b)));
    }
    level = next;
  }
  return level[0];
}

/** Merkle path (sibling hashes, bottom-up order). */
export function merklePath(leaves: Uint8Array[], index: number): Uint8Array[] {
  const siblings: Uint8Array[] = [];
  let level = leaves.map((l) => l as Uint8Array);
  let idx = index;
  while (level.length > 1) {
    // sibling: right neighbour if idx even (duplicate-last when absent), left neighbour if idx odd
    const sib = idx % 2 === 0 ? (level[idx + 1] ?? level[idx]) : level[idx - 1];
    siblings.push(sib);
    const next: Uint8Array[] = [];
    for (let k = 0; k < level.length; k += 2) {
      const a = level[k];
      const b = k + 1 < level.length ? level[k + 1] : level[k];
      next.push(sha256(concatBytes(a, b)));
    }
    level = next;
    idx = Math.floor(idx / 2);
  }
  return siblings;
}

// ---------------------------------------------------------------- utils
export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function bytesToHex(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
}

export function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

export function u32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  b[0] = n & 0xff; b[1] = (n >>> 8) & 0xff; b[2] = (n >>> 16) & 0xff; b[3] = (n >>> 24) & 0xff;
  return b;
}
export function u16(n: number): Uint8Array {
  const b = new Uint8Array(2);
  b[0] = n & 0xff; b[1] = (n >>> 8) & 0xff;
  return b;
}
export function u64be(n: bigint): Uint8Array {
  const b = new Uint8Array(8);
  let v = n;
  for (let i = 7; i >= 0; i--) {
    b[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return b;
}

// deterministic PRNG (mulberry32) — query index derivation
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- tiny ABI encoding (static types only)
export function abiEncode(args: { type: string; value: Uint8Array | bigint | number | string }[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  for (const a of args) {
    if (a.type === "uint256" || a.type === "int256") {
      chunks.push(u64be(BigInt(a.value as bigint)));
    } else if (a.type === "bytes32" || a.type === "address") {
      const v = a.value as Uint8Array;
      if (a.type === "address") {
        const padded = new Uint8Array(32);
        padded.set(v, 12);
        chunks.push(padded);
      } else chunks.push(v);
    } else if (a.type === "bytes") {
      const v = a.value as Uint8Array;
      chunks.push(u64be(BigInt(v.length))); // length
      const padded = new Uint8Array(Math.ceil((v.length + 31) / 32) * 32);
      padded.set(v);
      chunks.push(padded);
    } else throw new Error("abi: unsupported type " + a.type);
  }
  return concatBytes(...chunks);
}
