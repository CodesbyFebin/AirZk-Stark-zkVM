#!/usr/bin/env python3
"""AirZk — on-chain settlement rehearsal for the sealed batch (read-only, no signer).

1. Re-check: `airzk batch` derives the expected digest from the claim ID.
2. `airzk calldata` builds the SimpleAccount.execute calldata for the seal.
3. Independently rebuild the inner registry attest(bytes32[],bytes) calldata in
   Python (mirroring airzk-core attestation::registry_calldata) and verify it is
   embedded byte-for-byte in the CLI output.
4. eth_call the inner attest calldata against the deployed registry on Sepolia.
   No revert => the deployed SP1 Groth16 verifier + registry accept this exact
   call; inclusion would attest the claim. State is not changed (eth_call).
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import urllib.request

from Crypto.Hash import keccak

ROOT = Path(__file__).resolve().parents[1]
AIRZK = os.getenv("AIRZK_BIN", str(ROOT / "target/release/airzk"))
SEAL = ROOT / "sepolia-run/seal.json"
REGISTRY = "0x20BdAaFB8Ac131229C249c2cF0eC2fe85031284f"
CHAIN = "0xaa36a7"
EXPECTED_DIGEST = "0x0b93722e3739a5249afbb1fe6cc18d884febde0f128746621e7e9ee3a70db2d9"
RPCS = ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.drpc.org"]


def kec(data: bytes) -> bytes:
    k = keccak.new(digest_bits=256)
    k.update(data)
    return k.digest()


def word(v: int) -> bytes:
    return v.to_bytes(32, "big")


def rpc_call(method, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    last = None
    for url in RPCS:
        try:
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as resp:
                out = json.loads(resp.read().decode())
            if "error" not in out:
                return out["result"], url
            last = out["error"]
        except Exception as exc:
            last = str(exc)
    raise RuntimeError(f"RPC failed: {last}")


def main():
    results = []
    ok = True

    def check(name, passed, detail=""):
        nonlocal ok
        ok = ok and passed
        results.append((name, passed, detail))

    seal = json.load(open(SEAL))
    proof = seal["proof"][2:].lower()
    claim = "0x0a6b1f8567d3eed357822b809e2809198241a954713bcf220c55c40504e4ff90"

    import tempfile
    tmp = tempfile.mkdtemp(prefix="airzk-rehearsal-")
    claims_file = os.path.join(tmp, "claims.json")
    proof_file = os.path.join(tmp, "proof.hex")
    with open(claims_file, "w") as f:
        json.dump([claim], f)
    with open(proof_file, "w") as f:
        f.write("0x" + proof)

    # 1. batch digest re-check via CLI
    out = subprocess.run([AIRZK, "batch", "--chain", CHAIN, "--registry", REGISTRY, claims_file],
                         capture_output=True, text=True, check=True)
    batch = json.loads(out.stdout)
    check("airzk batch digest == sealed digest",
          batch["digest"].lower() == EXPECTED_DIGEST, batch["digest"])

    # 2. CLI account calldata
    out = subprocess.run([AIRZK, "calldata", "--registry", REGISTRY, claims_file, proof_file],
                         capture_output=True, text=True, check=True)
    outer = json.loads(out.stdout).lower()
    check("account calldata selector execute(address,uint256,bytes)",
          outer.removeprefix("0x").startswith(kec(b"execute(address,uint256,bytes)").hex()[:8]),
          outer[:12] + "…")

    # 3. inner attest calldata in Python (mirror of registry_calldata)
    claims_enc = word(1) + bytes.fromhex(claim[2:])          # count + one claim
    attest = kec(b"attest(bytes32[],bytes)")[:4]
    attest += word(64)                                       # claims offset
    attest += word(64 + len(claims_enc))                     # proof offset
    attest += claims_enc
    attest += word(356)
    attest += bytes.fromhex(proof)
    attest += b"\x00" * ((-len(bytes.fromhex(proof))) % 32)  # pad the proof payload
    inner = attest.hex()
    check("python attest calldata embedded in CLI calldata", inner in outer,
          f"inner={len(attest)}B")
    # sanity: the outer wrapper must point at the registry
    check("outer calldata targets registry", REGISTRY[2:].lower() in outer, "")

    # 4. read-only on-chain simulation of the inner call
    res, used = rpc_call("eth_call", [{"to": REGISTRY, "data": "0x" + inner}, "latest"])
    reverted = isinstance(res, dict) or (isinstance(res, str) and res not in ("0x", ""))
    check("eth_call attest(claims, seal) on deployed registry does not revert",
          not reverted, f"via {used} result={res if reverted else '0x (success)'}")

    # 5. post-state unchanged (still read-only)
    sel = kec(b"attested(bytes32)")[:8].hex()
    att, _ = rpc_call("eth_call", [{"to": REGISTRY, "data": "0x" + sel + claim[2:]}, "latest"])
    check("claim still unattested (eth_call changes no state)", int(att, 16) == 0,
          f"attested={bool(int(att, 16))}")

    print(f"AirZk settlement rehearsal — registry {REGISTRY}, claim {claim[:14]}…")
    for name, passed, detail in results:
        print(f"  [{'PASS' if passed else 'FAIL'}] {name}" + (f": {detail}" if detail else ""))
    print("REHEARSAL:", "ALL PASS — seal is settlement-ready" if ok else "FAILURES PRESENT")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
