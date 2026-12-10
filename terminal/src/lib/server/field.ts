// AirZk — Mersenne31 base field (p = 2^31 - 1 = 2147483647)
// All arithmetic via BigInt internally (a*b can exceed 2^53 — plain Number would lose precision).
export const P = 2147483647n;
export const P_NUM = 2147483647;
export const FIELD_NAME = "Mersenne31";
export const FIELD_TAG = "p = 2^31 − 1";

export type F = number; // field element, always in [0, P)

export function fAdd(a: F, b: F): F {
  return Number((BigInt(a) + BigInt(b)) % P);
}
export function fSub(a: F, b: F): F {
  return Number((BigInt(a) - BigInt(b) + P * 2n) % P);
}
export function fMul(a: F, b: F): F {
  return Number((BigInt(a) * BigInt(b)) % P);
}
export function fNeg(a: F): F {
  return Number((P - BigInt(a)) % P);
}
export function fIsZero(a: F): boolean {
  return a === 0;
}
export function fNormalize(v: bigint | number): F {
  const b = BigInt(v) % P;
  return Number(b < 0n ? b + P : b);
}
