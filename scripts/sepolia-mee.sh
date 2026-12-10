#!/usr/bin/env bash
set -euo pipefail
umask 077

# Active: EntryPoint v0.7, 0x0000000071727De22E5E9d8BAf0edAc6f37da032.
# Future: EntryPoint v0.8, 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108.
# Migration requires end-to-end account, paymaster, quote and receipt tests.

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
airzk="${AIRZK_BIN:-$root/target/release/airzk}"
relayer="$root/integrations/mee/relayer.mjs"

case "${1:-}" in
  check)
    exec node "$relayer" check
    ;;
  submit|confirm)
    run="${2:?Provide a run directory containing batch.json}"
    run="$(cd -- "$run" && pwd)"
    : "${AIRZK_SETTLEMENT_RPC:?Set the Sepolia execution RPC}"
    [[ -r "$run/batch.json" ]]
    if [[ "$1" == submit ]]; then
      [[ ! -e "$run/mee-tracking.json" ]]
      "$airzk" prepare-mee "$run/batch.json" > "$run/mee-preflight.json"
      exec node "$relayer" submit "$run/mee-preflight.json" "$run/mee-tracking.json"
    fi
    jq -e --arg digest "$(jq -er '.digest' "$run/batch.json")" '.batch_digest == $digest' \
      "$run/mee-tracking.json" >/dev/null
    included="$(node "$relayer" receipt "$run/mee-tracking.json")"
    if [[ "$included" == null ]]; then
      printf '%s\n' 'MEE settlement is pending.' >&2
      exit 3
    fi
    printf '%s\n' "$included" > "$run/mee-operation.json"
    report="$("$airzk" confirm-mee "$run/batch.json" "$run/mee-operation.json")"
    if [[ "$report" == null ]]; then
      printf '%s\n' 'The Sepolia transaction receipt is pending.' >&2
      exit 3
    fi
    jq -e '.verified_on_chain == true' <<<"$report" > /dev/null
    printf '%s\n' "$report" | tee "$run/mee-confirmation.json"
    ;;
  *)
    printf '%s\n' 'Usage: scripts/sepolia-mee.sh check | {submit|confirm} RUN_DIRECTORY' >&2
    exit 2
    ;;
esac
