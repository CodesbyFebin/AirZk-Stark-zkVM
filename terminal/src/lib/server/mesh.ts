// AirZk — prover mesh state + live telemetry (SSE source)
export interface MeshProver {
  id: string; city: string; region: string; role: string; uptime: string;
  latency: number; proofs: number; stake: string; leader?: boolean;
}

const BASE: MeshProver[] = [
  { id: "frankfurt", city: "Frankfurt", region: "EU-DE", role: "PRIMARY PROVER", uptime: "99.99%", latency: 18, proofs: 1984, stake: "1240 TAO", leader: true },
  { id: "kochi", city: "Kochi", region: "IN-KL", role: "PROVER", uptime: "99.97%", latency: 42, proofs: 1842, stake: "980 TAO" },
  { id: "singapore", city: "Singapore", region: "SG", role: "VERIFIER", uptime: "99.95%", latency: 54, proofs: 1622, stake: "820 TAO" },
  { id: "tokyo", city: "Tokyo", region: "JP", role: "PROVER", uptime: "99.96%", latency: 88, proofs: 1510, stake: "1100 TAO" },
  { id: "london", city: "London", region: "GB", role: "VERIFIER", uptime: "99.96%", latency: 22, proofs: 1760, stake: "900 TAO" },
  { id: "virginia", city: "Virginia", region: "US-VA", role: "PROVER", uptime: "99.95%", latency: 82, proofs: 1446, stake: "1020 TAO" },
  { id: "oregon", city: "Oregon", region: "US-OR", role: "PROVER", uptime: "99.93%", latency: 96, proofs: 1290, stake: "780 TAO" },
  { id: "sydney", city: "Sydney", region: "AU", role: "VERIFIER", uptime: "99.91%", latency: 148, proofs: 986, stake: "640 TAO" },
  { id: "saopaulo", city: "São Paulo", region: "BR", role: "PROVER", uptime: "99.90%", latency: 132, proofs: 1084, stake: "720 TAO" },
  { id: "dubai", city: "Dubai", region: "AE", role: "PROVER", uptime: "99.94%", latency: 68, proofs: 1428, stake: "880 TAO" },
  { id: "toronto", city: "Toronto", region: "CA", role: "VERIFIER", uptime: "99.94%", latency: 74, proofs: 1388, stake: "860 TAO" },
  { id: "capetown", city: "Cape Town", region: "ZA", role: "PROVER", uptime: "99.88%", latency: 118, proofs: 1142, stake: "700 TAO" },
];

export const BACKENDS = [
  { id: "winterfell", engine: "Winterfell-style trace demo", kind: "DATA-INTEGRITY", status: "ONLINE", note: "native .zkasm — 13 columns, 33 constraints" },
  { id: "stwo", engine: "S-Two-style trace demo", kind: "DATA-INTEGRITY", status: "ONLINE", note: "circle-domain row commitments" },
  { id: "gnark-wrapper", engine: "Gnark SNARK wrap", kind: "WRAP", status: "ONLINE", note: "Simulated Keccak digest" },
  { id: "evm-kakarot", engine: "EVM subset (Kakarot pattern)", kind: "DATA-INTEGRITY", status: "ONLINE", note: "30+ opcodes, real gas metering" },
  { id: "airllm-lagrange", engine: "AirLLM routing bind", kind: "DATA-INTEGRITY", status: "ONLINE", note: "Merkle over quantized weight shards" },
  { id: "cairo", engine: "Cairo adapter", kind: "BINDING", status: "STANDBY", note: "declared-compute binding — cairo-vm execution lands v0.2" },
  { id: "jolt", engine: "Jolt RISC-V adapter", kind: "BINDING", status: "STANDBY", note: "declared-compute binding — jolt execution lands v0.2" },
];

class MeshState {
  provers: MeshProver[] = BASE.map((p) => ({ ...p }));
  round = 4812;
  lastSync = 2;
  startedAt = Date.now();

  tick() {
    this.round += Math.random() > 0.6 ? 1 : 0;
    this.lastSync = 1 + Math.floor(Math.random() * 4);
    for (const p of this.provers) {
      p.latency = Math.max(8, Math.min(160, p.latency + Math.floor(Math.random() * 11) - 5));
      p.proofs += Math.floor(Math.random() * 3);
    }
    return this;
  }

  snapshot() {
    return {
      simulated: true,
      provers: this.provers.map((p) => ({ ...p })),
      backends: BACKENDS,
      round: this.round,
      lastSync: this.lastSync,
      links: 28,
      regions: 6,
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
    };
  }
}

const g = globalThis as any;
export const mesh: MeshState = g.__airzkMesh ?? new MeshState();
if (!g.__airzkMesh) g.__airzkMesh = mesh;
mesh.tick();
setInterval(() => mesh.tick(), 2400).unref?.();
