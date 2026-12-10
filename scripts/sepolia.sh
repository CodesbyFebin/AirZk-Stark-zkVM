#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_dir"
chain=0xaa36a7
entry_point=0x0000000071727De22E5E9d8BAf0edAc6f37da032
airzk="${AIRZK_BIN:-$project_dir/target/release/airzk}"
wrapper="${AIRZK_GNARK_WRAPPER:-$project_dir/integrations/gnark/host/target/release/airzk-gnark}"
export AIRZK_SETTLEMENT_ELF="${AIRZK_SETTLEMENT_ELF:-$project_dir/integrations/gnark/guest/elf/airzk-settlement-guest}"

action="${1:-}"
run="${2:-}"
if [[ -z "$run" ]]; then
    printf '%s\n' 'Usage: scripts/sepolia.sh {deploy|wrap|prepare|sign|submit|confirm} RUN_DIRECTORY' >&2
    exit 2
fi
umask 077
mkdir -p -- "$run"
run="$(cd -- "$run" && pwd)"
export AIRZK_BUNDLER_URL="${AIRZK_BUNDLER_URL:-${PIMLICO_BUNDLER_URL:-}}"
export AIRZK_PAYMASTER_URL="${AIRZK_PAYMASTER_URL:-${PIMLICO_PAYMASTER_URL:-}}"
export AIRZK_SETTLEMENT_RPC="${AIRZK_SETTLEMENT_RPC:-${SEPOLIA_RPC:-}}"

case "$action" in
  deploy)
    : "${AIRZK_SETTLEMENT_RPC:?Set the Sepolia settlement RPC}"
    : "${AIRZK_DEPLOYER_ACCOUNT:?Set a funded Foundry keystore account name}"
    [[ "$(cast chain-id --rpc-url "$AIRZK_SETTLEMENT_RPC")" == 11155111 ]]
    if [[ -e "$run/deployment-started" || -e "$run/deployment.json" ]]; then
      printf '%s\n' 'Deployment already attempted. Check the chain before using another run directory.' >&2
      exit 1
    fi
    "$wrapper" key > "$run/program-key.json"
    key="$(jq -er '.program_vkey' "$run/program-key.json")"
    verifier="${AIRZK_VERIFIER_ADDRESS:-}"
    (set -o noclobber; : > "$run/deployment-started")
    if [[ -z "$verifier" ]]; then
      forge create --root contracts verifiers/v6.1.0/SP1VerifierGroth16.sol:SP1Verifier \
        --broadcast --account "$AIRZK_DEPLOYER_ACCOUNT" --rpc-url "$AIRZK_SETTLEMENT_RPC" \
        --json > "$run/verifier-deployment.json"
      verifier="$(jq -er '.deployedTo' "$run/verifier-deployment.json")"
    fi
    forge create --root contracts AttestedVerifier.sol:AttestedVerifier \
      --broadcast --account "$AIRZK_DEPLOYER_ACCOUNT" --rpc-url "$AIRZK_SETTLEMENT_RPC" \
      --json --constructor-args "$verifier" "$key" > "$run/deployment.json"
    jq -er '.deployedTo' "$run/deployment.json"
    ;;
  wrap|prepare)
    if [[ "$action" == prepare ]]; then
      : "${AIRZK_SETTLEMENT_RPC:?Set the Sepolia settlement RPC}"
      : "${AIRZK_BUNDLER_URL:?Set the bundler URL}"
      : "${AIRZK_PAYMASTER_URL:?Set the paymaster URL}"
      : "${AIRZK_USER_OPERATION:?Set a wallet-generated EntryPoint v0.7 operation JSON path}"
    fi
    registry="${AIRZK_ATTESTED_VERIFIER:-}"
    if [[ -z "$registry" ]]; then registry="$(jq -er '.deployedTo' "$run/deployment.json")"; fi
    if [[ ! -e "$run/batch.json" ]]; then
      cp -- examples/fibonacci.zkasm "$run/program.zkasm"
      if [[ ! -e "$run/proof.json" ]]; then
        "$airzk" prove "$run/program.zkasm" --steps 42 -o "$run/proof.json" > "$run/expected.json"
      fi
      jq -n '[{program:"program.zkasm",receipt:"proof.json",expected:"expected.json"}]' > "$run/leaves.json"
      "$airzk" wrap --chain "$chain" --registry "$registry" --wrapper "$wrapper" \
        "$run/leaves.json" -o "$run/batch.json"
    fi
    jq -e --arg registry "$registry" '(.registry | ascii_downcase) == ($registry | ascii_downcase)' "$run/batch.json" > /dev/null
    if [[ "$action" == wrap ]]; then
      printf '%s\n' "$run/batch.json"
      exit 0
    fi
    context=()
    if [[ -n "${AIRZK_PAYMASTER_CONTEXT:-}" ]]; then context=(--context "$AIRZK_PAYMASTER_CONTEXT"); fi
    "$airzk" sponsor --chain "$chain" --entry-point "$entry_point" --wrapped-batch "$run/batch.json" \
      "${context[@]}" "$AIRZK_USER_OPERATION" -o "$run/sponsored.json"
    ;;
  sign)
    : "${AIRZK_SIGN_USER_OP:?Set a wallet signer executable supporting prepared v0.7 operation JSON}"
    [[ -r "$run/sponsored.json" && ! -e "$run/signature.hex" ]]
    signature="$("$AIRZK_SIGN_USER_OP" "$run/sponsored.json")"
    [[ "$signature" =~ ^0x([[:xdigit:]]{2})+$ ]]
    printf '%s\n' "$signature" > "$run/signature.hex"
    ;;
  submit)
    : "${AIRZK_BUNDLER_URL:?Set the bundler URL}"
    [[ -r "$run/signature.hex" && -r "$run/sponsored.json" && ! -e "$run/submission-started" ]]
    (set -o noclobber; : > "$run/submission-started")
    "$airzk" submit "$run/sponsored.json" "$run/signature.hex" > "$run/submission.json"
    jq -er 'select(type == "string")' "$run/submission.json"
    ;;
  confirm)
    : "${AIRZK_SETTLEMENT_RPC:?Set the Sepolia settlement RPC}"
    : "${AIRZK_BUNDLER_URL:?Set the bundler URL}"
    hash="$(jq -er 'select(type == "string")' "$run/submission.json")"
    report="$("$airzk" confirm-sepolia "$hash" "$run/batch.json" "$run/sponsored.json")"
    if [[ "$report" == null ]]; then
      printf '%s\n' 'Operation pending. Run confirm again after inclusion.' >&2
      exit 3
    fi
    jq -e '.verified_on_chain == true' <<<"$report" > /dev/null
    printf '%s\n' "$report" | tee "$run/confirmation.json"
    ;;
  *)
    printf '%s\n' 'Choose deploy, wrap, prepare, sign, submit, or confirm.' >&2
    exit 2
    ;;
esac
