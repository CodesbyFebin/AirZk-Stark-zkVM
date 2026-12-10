// AirZk — built-in programs (real sources, run and proved on demand)
export const PROGRAM_GCD = `; AIRZK self-test — GCD(48, 18) → 6
.init r0=48, r1=18
  SUB r0, r0, r1    ; 30
  SUB r0, r0, r1    ; 12   (48 mod 18)
  SUB r1, r1, r0    ; 6    (18 mod 12)
  SUB r0, r0, r1    ; 6    (12 mod 6)
  SUB r0, r0, r1    ; 0
  ADD r0, r1, r0    ; 6  → gcd lands in r0
  HALT`;

export const PROGRAM_INTENT = `; gasless.intent — swap 100 → 200 (user pays 0 gas)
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
  HALT`;

export const PROGRAM_BATCH = `; batch_16k — 2×8192+1 rows, JNZ loop
.init r1=8192, r2=1
loop:
  SUB r1, r1, r2
  JNZ r1, loop
  HALT`;

// EVM subset bytecode: compute swap(100) = 200, store at 0x40, return 32 bytes
// PUSH1 100 | PUSH1 2 | MUL | PUSH1 0x40 MSTORE | PUSH1 0x20 PUSH1 0x40 RETURN   (MUL = 0x03)
export const EVM_INTENT_HEX = "6064600203" + "604052" + "602060" + "40f3";

export const BUILTIN_LABELS: Record<string, { src: string; kind: string; note: string }> = {
  "gcd.airzk": { src: PROGRAM_GCD, kind: "zkasm", note: "GCD(48,18) self-test — 7 steps, r0 = 6" },
  "gasless.airzk": { src: PROGRAM_INTENT, kind: "zkasm", note: "swap 100 → 200 with a JNZ loop" },
  "batch_16k.airzk": { src: PROGRAM_BATCH, kind: "zkasm", note: "16385 trace rows via JNZ loop" },
};
