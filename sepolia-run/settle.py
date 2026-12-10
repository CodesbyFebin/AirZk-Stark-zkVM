#!/usr/bin/env python3
"""Read-only by default. Broadcast via the local Foundry account using --broadcast."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

RUN = Path(__file__).resolve().parent
EVIDENCE = RUN / "airzk-sepolia-preflight.json"
HASH_FILE = RUN / "sepolia-attest-tx.hash"
REGISTRY = "0x20BdAaFB8Ac131229C249c2cF0eC2fe85031284f"
SENDER = "0x220A138847ec9ad5CF0964b7787287d27544A812"
CLAIM_EVENT = "0x93548ee55abeae8c4c7d7ef812cb59ecd404da7c69caa4ec440d305f1aba28e8"
BATCH_EVENT = "0x47b8fc3b5c5e6df876394a6d201a1862cb6674365aab02f2b55691bd7dd24ff8"
GAS_LIMIT = 400_000


def require(condition, message):
    if not condition:
        raise ValueError(message)


def rpc(url, method, params, timeout=12):
    data = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        reply = json.load(res)
    if "error" in reply:
        raise ValueError(f"{method}: {reply['error']}")
    return reply["result"]


def write_json(path, data):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as out:
        json.dump(data, out, indent=2)
        out.write("\n")
    os.replace(out.name, path)


def word(number):
    return number.to_bytes(32, "big")


def preflight_inputs():
    batch = json.loads((RUN / "batch.json").read_text())
    evidence = json.loads(EVIDENCE.read_text())
    seal = json.loads((RUN / "seal.json").read_text())
    data = (RUN / "attest-calldata.hex").read_text().strip().lower()
    require(batch["chain"] == "0xaa36a7" and batch["registry"].lower() == REGISTRY.lower(), "Wrong batch destination")
    claim, = batch["claims"]
    require(re.fullmatch(r"0x[0-9a-f]{64}", claim), "Invalid claim ID")
    proof = bytes.fromhex(seal["proof"][2:])
    require(len(proof) == 356 and proof[:4].hex() == "4388a21c", "Invalid seal encoding")
    require(all(seal[k] == batch[k] for k in ("digest", "proof", "program_vkey")), "Batch differs from seal")
    encoded = bytes.fromhex("a87c4268") + word(64) + word(128) + word(1)
    encoded += bytes.fromhex(claim[2:]) + word(len(proof)) + proof + bytes((-len(proof)) % 32)
    require(data == "0x" + encoded.hex() and hashlib.sha256(encoded).hexdigest() == evidence["calldata_sha256"]
            and evidence["claim_id"] == claim and evidence["batch_digest"] == batch["digest"]
            and evidence["program_vkey"] == batch["program_vkey"], "Calldata or seal differs from the recorded preflight")
    return batch, data, evidence


def state(url, claim, block="latest"):
    call = {"to": REGISTRY, "data": "0x849408af" + claim[2:]}
    return int(rpc(url, "eth_call", [call, block]), 16)


def verify_events(receipt, claim, digest):
    require(int(receipt["status"], 16) == 1, "Transaction reverted")
    logs = [log for log in receipt["logs"] if log["address"].lower() == REGISTRY.lower()]
    claims = [log for log in logs if log["topics"] == [CLAIM_EVENT, claim, digest] and log["data"] == "0x"]
    batches = [log for log in logs if log["topics"] == [BATCH_EVENT, digest] and log["data"] == "0x" + word(1).hex()]
    require(len(claims) == len(batches) == 1, "Expected one exact ClaimAttested and one exact BatchAttested")
    return {"claim": claims, "batch": batches}


def confirm(url, tx, batch, data, evidence, wait):
    require(re.fullmatch(r"0x[0-9a-fA-F]{64}", tx), "Invalid transaction hash")
    deadline = time.monotonic() + wait
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            print(f"Still awaiting inclusion or confirmations for {tx}; resume with --confirm {tx}")
            return 3
        receipt = rpc(url, "eth_getTransactionReceipt", [tx], min(remaining, 8))
        if receipt:
            write_json(RUN / "sepolia-attest-receipt.json", receipt)
            require(int(receipt["status"], 16) == 1, "Transaction reverted; raw receipt saved")
            block = receipt["blockNumber"]
            remaining = deadline - time.monotonic()
            if remaining > 0 and int(rpc(url, "eth_blockNumber", [], min(remaining, 8)), 16) > int(block, 16):
                break
        time.sleep(max(0, min(3, deadline - time.monotonic())))
    transaction = rpc(url, "eth_getTransactionByHash", [tx])
    require(receipt["transactionHash"].lower() == tx.lower()
            and receipt["to"].lower() == REGISTRY.lower() and transaction["input"].lower() == data,
            "Receipt differs from staged call")
    claim, = batch["claims"]
    events = verify_events(receipt, claim, batch["digest"])
    require(state(url, claim, block) == 1, "Claim state is false at inclusion")
    require(rpc(url, "eth_getBlockByNumber", [block, False])["hash"] == receipt["blockHash"],
            "Receipt block is no longer canonical")
    evidence["settlement"] = {"transaction_hash": tx, "block_number": int(block, 16),
                              "block_hash": receipt["blockHash"], "attested": True, "events": events}
    write_json(EVIDENCE, evidence)
    print(f"Verified {tx} at block {int(block, 16)} with both attestation events")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--broadcast", action="store_true")
    mode.add_argument("--confirm", nargs="?", const="", metavar="TX_HASH")
    parser.add_argument("--rpc", default=os.getenv("AIRZK_SETTLEMENT_RPC", "https://ethereum-sepolia-rpc.publicnode.com"))
    parser.add_argument("--wait", type=int, default=60)
    args = parser.parse_args()
    url = args.rpc
    batch, data, evidence = preflight_inputs()
    require(int(rpc(url, "eth_chainId", []), 16) == 11155111, "Expected Sepolia")
    require(args.wait > 0, "Receipt wait must be positive")
    if args.confirm is not None:
        return confirm(url, args.confirm or HASH_FILE.read_text().strip(), batch, data, evidence, args.wait)
    require(rpc(url, "eth_getCode", [REGISTRY, "latest"]) != "0x", "Registry has no bytecode")
    require(rpc(url, "eth_call", [{"to": REGISTRY, "data": "0x1ddb5d29"}, "latest"]) == batch["program_vkey"],
            "Registry pins a different key")
    call = {"to": REGISTRY, "from": SENDER, "data": data}
    require(rpc(url, "eth_call", [call, "latest"]) == "0x", "Attest simulation failed")
    claim, = batch["claims"]
    print(f"Seal accepted by Sepolia simulation. attested={bool(state(url, claim))}")
    if not args.broadcast:
        return 0
    require(not HASH_FILE.exists(), "A transaction hash is already saved. Use --confirm.")
    require(int(rpc(url, "eth_estimateGas", [call, "latest"]), 16) <= GAS_LIMIT, "Gas estimate exceeds cap")
    require(input("Type yes to broadcast on Sepolia with a 2 gwei cap and 1 gwei tip: ").strip() == "yes",
            "Broadcast canceled")
    with (RUN / ".settle.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        require(not HASH_FILE.exists(), "A transaction hash is already saved. Use --confirm.")
        latest = rpc(url, "eth_getTransactionCount", [SENDER, "latest"])
        pending = rpc(url, "eth_getTransactionCount", [SENDER, "pending"])
        require(latest == pending, "Pending nonce differs from latest; inspect pending transactions")
        require(state(url, claim) == 0, "Claim is already attested")
        tx = subprocess.check_output([
            "cast", "send", REGISTRY, "--data", data, "--from", SENDER, "--rpc-url", url,
            "--account", "airzk_deployer_v3", "--nonce", str(int(pending, 16)), "--gas-limit", str(GAS_LIMIT),
            "--priority-gas-price", "1gwei", "--gas-price", "2gwei", "--async",
        ], text=True).strip()
        require(re.fullmatch(r"0x[0-9a-fA-F]{64}", tx), f"Unexpected send response: {tx!r}")
        with HASH_FILE.open("x") as handle:
            handle.write(tx + "\n")
    print(f"Broadcast {tx}", flush=True)
    return confirm(url, tx, batch, data, evidence, args.wait)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
