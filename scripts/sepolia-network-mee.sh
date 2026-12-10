#!/usr/bin/env bash
set -euo pipefail
umask 077

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
run="${1:?Usage: scripts/sepolia-network-mee.sh RUN_DIRECTORY}"
mkdir -p -- "$run"
run="$(cd -- "$run" && pwd)"
export SP1_PROVER=network

# Resume an existing submission by checking its receipt rather than sending again.
if [[ ! -e "$run/mee-tracking.json" ]]; then
  : "${AIRZK_SETTLEMENT_RPC:?Set the Sepolia execution RPC}"
  : "${AIRZK_ATTESTED_VERIFIER:?Set the verified Sepolia AirZk registry}"
  : "${AIRZK_MEE_ACCOUNT:?Set your local Foundry account name}"
  "$root/scripts/sepolia-mee.sh" check
  if [[ ! -e "$run/batch.json" ]]; then
    : "${NETWORK_PRIVATE_KEY:?Configure the SP1 network signer locally}"
    "$root/scripts/sepolia.sh" wrap "$run"
  fi
  expected_digest="${AIRZK_EXPECTED_BATCH_DIGEST:-}"
  if [[ -n "$expected_digest" ]]; then
    jq -e --arg digest "$expected_digest" '.digest == $digest' "$run/batch.json" >/dev/null
  fi
  "$root/scripts/sepolia-mee.sh" submit "$run"
fi

for attempt in {1..30}; do
  if "$root/scripts/sepolia-mee.sh" confirm "$run"; then
    exit 0
  else
    status=$?
    if [[ "$status" != 3 ]]; then exit "$status"; fi
  fi
  if [[ "$attempt" != 30 ]]; then sleep 10; fi
done

printf '%s\n' 'Confirmation pending. Run the same command with the same run directory to resume.' >&2
exit 3
