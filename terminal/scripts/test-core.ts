// Unit tests for AirZk server core — run: bun scripts/test-core.ts
import { keccak256, sha256, bytesToHex, merklePath, merkleRoot, concatBytes } from "../src/lib/server/crypto";
import { execute, checkAir, AIR } from "../src/lib/server/zkasm";
import { proveZkasm, verifyZkasmProof, gnarkWrap } from "../src/lib/server/stark";

let failed = 0;
const t = (name: string, cond: boolean, extra?: string) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`);
  if (!cond) failed++;
};

// keccak-256 known vectors
t("keccak256(\"\")", bytesToHex(keccak256("")) === "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470", bytesToHex(keccak256("")));
t("keccak256(\"abc\")", bytesToHex(keccak256("abc")) === "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45", bytesToHex(keccak256("abc")));
t("sha256(\"abc\")", bytesToHex(sha256("abc")) === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

// merkle path roundtrip
const leaves = [1, 2, 3, 4, 5].map((n) => sha256("leaf" + n));
const root = merkleRoot(leaves);
for (let i = 0; i < leaves.length; i++) {
  let hash = leaves[i];
  let idx = i;
  const sibs = merklePath(leaves, i);
  for (const sib of sibs) {
    const pair = idx % 2 === 0 ? concatBytes(hash, sib) : concatBytes(sib, hash);
    hash = sha256(pair);
    idx = Math.floor(idx / 2);
  }
  t(`merkle path ${i}`, bytesToHex(hash) === bytesToHex(root));
}

// GCD(48,18) → 6, 7 steps, 33/33 constraints
const GCD = `
; AIRZK self-test — GCD(48, 18) → 6
.init r0=48, r1=18
  SUB r0, r0, r1    ; 30
  SUB r0, r0, r1    ; 12   (48 mod 18)
  SUB r1, r1, r0    ; 6    (18 mod 12)
  SUB r0, r0, r1    ; 6    (12 mod 6)
  SUB r0, r0, r1    ; 0
  ADD r0, r1, r0    ; 6  → gcd lands in r0
  HALT
`;
const exec = execute(GCD);
t("gcd executes", exec.ok, exec.error);
t("gcd steps == 7", exec.steps === 7, `steps=${exec.steps}`);
t("gcd result r0 == 6", exec.result.r0 === 6, JSON.stringify(exec.result));
const checks = checkAir(exec);
const failedCs = checks.filter((c) => !c.pass);
t("gcd AIR 33/33", failedCs.length === 0 && checks.length === 33, failedCs.map((c) => `#${c.index}@${c.at}`).join(",") || `${checks.length} constraints`);

// gasless intent program
const INTENT = `
; gasless.intent — swap 100 → 200 (JNZ loop)
.init r0=100, r1=2, r2=25, r3=100
  MUL r1, r0, r1     ; r1 = 200 (intent preview)
  SUB r1, r1, r0     ; 100
  ADD r1, r1, r1     ; 200
loop:
  ADD r0, r0, r2     ; x += 25
  SUB r3, r3, r2     ; countdown
  JZ r3, done
  JNZ r1, loop
done:
  HALT
`;
const execI = execute(INTENT);
t("intent executes", execI.ok, execI.error);
t("intent result r0 == 200", execI.result.r0 === 200, JSON.stringify(execI.result));
const checksI = checkAir(execI);
t("intent AIR 33/33", checksI.filter((c) => !c.pass).length === 0, checksI.filter((c) => !c.pass).map((c) => `#${c.index}@${c.at}`).join(","));

// prove / verify / tamper (winterfell + stwo)
const hexToBytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));
for (const backend of ["winterfell", "stwo"] as const) {
  const { receipt } = proveZkasm(GCD, backend, `gcd_48_18_${backend}`);
  const v = verifyZkasmProof(hexToBytes(receipt.proofHex));
  t(`${backend} verify valid`, v.valid, v.reason);
  t(`${backend} verify constraints 33`, (v.checks?.filter((c: any) => c.pass).length ?? 0) === 33);
  t(`${backend} size sane`, receipt.sizeBytes > 200 && receipt.sizeBytes < 100000, `${receipt.sizeBytes}B`);
  t(`${backend} distinct roots`, receipt.merkleRoot !== receipt.friRoot);
  // tamper: flip one byte in the middle of the proof
  const t2 = hexToBytes(receipt.proofHex);
  t2[Math.floor(t2.length / 2)] ^= 0x01;
  const v2 = verifyZkasmProof(t2);
  t(`${backend} tamper rejected`, !v2.valid, v2.reason);
}
const w = proveZkasm(GCD, "winterfell", "gcd_wrap");
const wrapped = gnarkWrap(hexToBytes(w.receipt.proofHex), hexToBytes(w.receipt.publicInputsHex));
t("gnark wrap 32B", wrapped.length === 32, bytesToHex(wrapped));

// batch 16k (jumps + loop)
const BATCH = `
.init r1=8192, r2=1
loop:
  SUB r1, r1, r2
  JNZ r1, loop
  HALT
`;
const execB = execute(BATCH);
t("batch executes", execB.ok, execB.error);
t("batch ~16k steps", execB.steps > 16000 && execB.steps < 17000, `steps=${execB.steps}`);
const checksB = checkAir(execB);
t("batch AIR 33/33", checksB.filter((c) => !c.pass).length === 0, checksB.filter((c) => !c.pass).map((c) => `#${c.index}@${c.at}`).join(","));
const { receipt: rb } = proveZkasm(BATCH, "winterfell", "batch_16k");
const pv = verifyZkasmProof(hexToBytes(rb.proofHex));
t("batch prove+verify", pv.valid, `steps=${rb.steps} size=${rb.sizeBytes}B proveMs=${rb.proveMs} verifyMs=${pv.verifyMs}`);

// bad program rejected
const BAD = `
.init r0=5
  ADD r0, r0, r0
`;
const execBad = execute(BAD);
t("missing HALT rejected", !execBad.ok, execBad.error);

console.log(failed === 0 ? "\nALL CORE TESTS PASSED" : `\n${failed} TEST(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
