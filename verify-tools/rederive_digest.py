#!/usr/bin/env python3
"""AirZk — independent local re-derivation of the Sepolia batch digest.

Steps:
  1. prove examples/fibonacci.zkasm --steps 42 (the sepolia.sh prepare variant)
  2. recompute the native claim ID in pure Python (keccak256 of the statement)
  3. recompute the batch digest in pure Python (abi.encode(DOMAIN, chain, registry, claims))
  4. compare both against the Rust receipt and AIRZK_EXPECTED_BATCH_DIGEST
  5. run the REAL SP1 settlement guest via airzk-gnark execute and compare its digest
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from Crypto.Hash import keccak

REPO = Path(__file__).resolve().parents[1]
AIRZK = os.getenv("AIRZK_BIN", str(REPO / "target/release/airzk"))
GNARK = os.getenv("AIRZK_GNARK_WRAPPER", str(REPO / "integrations/gnark/host/target/release/airzk-gnark"))
EXPECTED_DIGEST = "0x0b93722e3739a5249afbb1fe6cc18d884febde0f128746621e7e9ee3a70db2d9"
REGISTRY = "0x20BdAaFB8Ac131229C249c2cF0eC2fe85031284f"
CHAIN = "0xaa36a7"
PROTOCOL = "airzk-groth16-v2"


def kec(data: bytes) -> bytes:
    k = keccak.new(digest_bits=256)
    k.update(data)
    return k.digest()


def word32(value: int) -> bytes:
    return value.to_bytes(32, "big")


def main() -> int:
    tmp = tempfile.mkdtemp(prefix="airzk-digest-")
    src = open(os.path.join(REPO, "examples/fibonacci.zkasm")).read()

    # 1. prove the prepare-variant
    out = subprocess.run(
        [AIRZK, "prove", os.path.join(REPO, "examples/fibonacci.zkasm"), "--steps", "42",
         "-o", f"{tmp}/proof.json"], capture_output=True, text=True, check=True)
    expected = json.loads(out.stdout)
    receipt = json.load(open(f"{tmp}/proof.json"))
    steps, outputs = expected["steps"], expected["output"]
    print(f"prove --steps 42: steps={steps} output={outputs}")
    print(f"receipt claim_id: {receipt['claim_id']}")

    # 2. native claim ID, pure Python
    stmt = b"AirZk/Winterfell/Goldilocks/v1"
    stmt += kec(src.encode())
    stmt += steps.to_bytes(8, "big")
    for value in outputs:
        stmt += int(value).to_bytes(8, "big")
    claim_py = "0x" + kec(stmt).hex()
    ok_claim = claim_py == receipt["claim_id"]
    print(f"python  claim_id: {claim_py}  {'MATCH' if ok_claim else 'MISMATCH'}")

    # 3. batch digest, pure Python (abi.encode(domain, chainid, address, claims))
    # abi.encode head for 3 static args + 1 dynamic bytes32[]: offset slot = 0x80 = 128
    domain = kec(b"AirZk/AttestedVerifier/v1")
    chain_id = int(CHAIN, 16)
    addr = bytes.fromhex(REGISTRY[2:].lower())
    claim_bytes = bytes.fromhex(receipt["claim_id"][2:])
    digest_py = "0x" + kec(
        domain + word32(chain_id) + addr.rjust(32, b"\0")
        + word32(128)            # offset of the dynamic claims array (Solidity abi.encode)
        + word32(1) + claim_bytes  # count + one sorted claim
    ).hex()
    ok_digest = digest_py == EXPECTED_DIGEST
    print(f"python  digest:   {digest_py}")
    print(f"expected digest:  {EXPECTED_DIGEST}  {'MATCH' if ok_digest else 'MISMATCH'}")

    # 4. run the real SP1 guest on the witness
    witness = {
        "protocol": PROTOCOL,
        "chain": CHAIN,
        "registry": REGISTRY,
        "leaves": [{"source": src, "receipt": receipt}],
    }
    env = dict(os.environ,
               AIRZK_SETTLEMENT_ELF=os.path.join(REPO, "integrations/gnark/guest/elf/airzk-settlement-guest"))
    proc = subprocess.run([GNARK, "execute"], input=json.dumps(witness),
                          capture_output=True, text=True, env=env, timeout=1800)
    if proc.returncode != 0:
        print(f"guest execute FAILED: {proc.stderr.strip()[:400]}")
        return 1
    guest = json.loads(proc.stdout.strip().splitlines()[-1])
    ok_guest = guest["digest"] == EXPECTED_DIGEST
    print(f"SP1 guest digest: {guest['digest']}  {'MATCH' if ok_guest else 'MISMATCH'}")

    verdict = ok_claim and ok_digest and ok_guest
    print("DIGEST RE-DERIVATION:", "ALL MATCH" if verdict else "MISMATCH PRESENT")
    return 0 if verdict else 1


if __name__ == "__main__":
    sys.exit(main())
