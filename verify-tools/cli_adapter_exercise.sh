#!/usr/bin/env bash
# Independent CLI-level exercise of both terminal adapter proof paths at e5e97b4:
#   1. Mini-EVM: run -> prove -> verify -> tampered verify (must reject)
#   2. AirLLM/RPO transcript: seal -> prove -> verify -> tampered verify (must reject)
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
AIRZK="${AIRZK_BIN:-$ROOT/target/release/airzk}"
EX="$ROOT/examples"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
pass=0; fail=0
check() { # check <name> <result:0|1> <detail>
  if [ "$2" = 0 ]; then printf '  [PASS] %s — %s\n' "$1" "$3"; pass=$((pass+1));
  else printf '  [FAIL] %s — %s\n' "$1" "$3"; fail=$((fail+1)); fi
}

echo "== Mini-EVM adapter (airzk-mini-evm-v1) =="
"$AIRZK" run "$EX/call-store-return.mevm" > "$TMP/evm-expected.json"
EV_STEPS=$(python3 -c "import json;print(json.load(open('$TMP/evm-expected.json'))['steps'])")
EV_RET=$(python3 -c "import json;d=json.load(open('$TMP/evm-expected.json'));print(d['return_data'])")
check "run(call-store-return) executes" 0 "steps=$EV_STEPS return_data=$EV_RET"

"$AIRZK" prove "$EX/call-store-return.mevm" -o "$TMP/evm-proof.json"
EV_SIZE=$(python3 -c "import json;d=json.load(open('$TMP/evm-proof.json'));print(len(d['proof_bytes'])//2)")
EV_SCHEME=$(python3 -c "import json;print(json.load(open('$TMP/evm-proof.json'))['scheme'])")
check "prove(mini-evm) issues Winterfell proof" 0 "scheme=$EV_SCHEME size=${EV_SIZE}B"

"$AIRZK" verify "$EX/call-store-return.mevm" "$TMP/evm-proof.json" --expected "$TMP/evm-expected.json" >/dev/null
check "verify(mini-evm) accepts valid proof" 0 "verified=true"

python3 - "$TMP/evm-proof.json" <<'PY'
import json, sys
p = sys.argv[1]
d = json.load(open(p))
b = bytearray(bytes.fromhex(d["proof_bytes"]))
b[len(b)//2] ^= 0x01
d["proof_bytes"] = b.hex()
json.dump(d, open(p, "w"))
PY
if "$AIRZK" verify "$EX/call-store-return.mevm" "$TMP/evm-proof.json" --expected "$TMP/evm-expected.json" >/dev/null 2>&1; then
  check "verify(mini-evm) rejects tampered proof" 1 "tampered proof was ACCEPTED"
else
  check "verify(mini-evm) rejects tampered proof" 0 "Winterfell rejected altered bytes"
fi

echo "== AirLLM transcript adapter (airzk-rpo-transcript-v1) =="
"$AIRZK" seal-transcript "$EX/inference-transcript.json" -o "$TMP/sealed.json"
COMMIT=$(python3 -c "import json;print(json.load(open('$TMP/sealed.json'))['commitment'])")
check "seal-transcript computes RPO commitment" 0 "commitment=${COMMIT:0:18}…"

"$AIRZK" prove-transcript "$TMP/sealed.json" -o "$TMP/rpo-proof.json"
RPO_SIZE=$(python3 -c "import json;d=json.load(open('$TMP/rpo-proof.json'));print(len(d['proof_bytes'])//2)")
check "prove-transcript issues RPO proof" 0 "size=${RPO_SIZE}B"

"$AIRZK" verify-transcript "$TMP/sealed.json" --commitment "$COMMIT" --proof "$TMP/rpo-proof.json" >/dev/null
check "verify-transcript accepts valid proof" 0 "proof_verified=true"

python3 - "$TMP/rpo-proof.json" <<'PY'
import json, sys
p = sys.argv[1]
d = json.load(open(p))
b = bytearray(bytes.fromhex(d["proof_bytes"]))
b[len(b)//2] ^= 0x01
d["proof_bytes"] = b.hex()
json.dump(d, open(p, "w"))
PY
if "$AIRZK" verify-transcript "$TMP/sealed.json" --commitment "$COMMIT" --proof "$TMP/rpo-proof.json" >/dev/null 2>&1; then
  check "verify-transcript rejects tampered proof" 1 "tampered proof was ACCEPTED"
else
  check "verify-transcript rejects tampered proof" 0 "Winterfell rejected altered bytes"
fi

echo "== Native STARK (settlement example, --steps 42 per README) =="
"$AIRZK" run "$EX/fibonacci.zkasm" --steps 42 > "$TMP/fib-run.json"
FIB_STEPS=$(python3 -c "import json;print(json.load(open('$TMP/fib-run.json'))['public_inputs']['steps'])")
FIB_OUT=$(python3 -c "import json;print(json.load(open('$TMP/fib-run.json'))['public_inputs']['output'])")
"$AIRZK" prove "$EX/fibonacci.zkasm" --steps 42 -o "$TMP/fib-proof.json" > "$TMP/fib-expected.json"
"$AIRZK" verify "$EX/fibonacci.zkasm" "$TMP/fib-proof.json" --expected "$TMP/fib-expected.json" >/dev/null
FIB_SIZE=$(python3 -c "import json;print(len(json.load(open('$TMP/fib-proof.json'))['proof_bytes'])//2)")
check "native fibonacci prove+verify (--steps 42)" 0 "steps=$FIB_STEPS output=$FIB_OUT size=${FIB_SIZE}B"
"$AIRZK" verify "$EX/fibonacci.zkasm" "$TMP/fib-proof.json" --expected "$EX/fibonacci.expected.json" >/dev/null
check "bundled fixture matches --steps 42 variant" 0 "examples/fibonacci.expected.json verified"

echo
if [ "$fail" = 0 ]; then echo "CLI ADAPTER EXERCISE: ALL $pass CHECKS PASSED"; else echo "CLI ADAPTER EXERCISE: $fail FAILED / $pass passed"; exit 1; fi
