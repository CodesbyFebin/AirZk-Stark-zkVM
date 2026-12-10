#!/usr/bin/env bash
# AirZk Sepolia settlement — environment template for the Mac.
# Copy real values into a LOCAL, NON-COMMITTED file (e.g. ~/.airzk-sepolia.env, chmod 600).
# No secret is stored in this staged run directory.

# --- Sepolia execution RPC (public endpoint is fine) -------------------------
export AIRZK_SETTLEMENT_RPC="https://ethereum-sepolia-rpc.publicnode.com"

# --- Already-deployed contracts (verified live on 2026-12-10) ----------------
export AIRZK_ATTESTED_VERIFIER="0x20BdAaFB8Ac131229C249c2cF0eC2fe85031284f"
#   pinned programVKey on-chain: 0x00c00078c3e1d7c990aff6a2bdca3501657b45f8ebd010eb4c544737ebb16082
#   SP1 verifier:               0x0edea65cc947c5e3e698ea9bc99fc91f4ca13216 (VERSION v6.1.0)

# --- Expected batch digest (re-derived locally: Python == Rust == SP1 guest) --
export AIRZK_EXPECTED_BATCH_DIGEST="0x0b93722e3739a5249afbb1fe6cc18d884febde0f128746621e7e9ee3a70db2d9"

# --- SP1 network prover (REQUIRED for the Groth16 seal — keep private) -------
# export NETWORK_PRIVATE_KEY="<SP1 network prover signer key>"

# --- MEE relayer account (Foundry keystore on this Mac) ----------------------
export AIRZK_MEE_ACCOUNT="airzk_deployer_v3"
# export AIRZK_MEE_PASSWORD_FILE="/absolute/path/to/protected-password-file"
# export AIRZK_CAST="$(which cast)"
# export AIRZK_BIN="/absolute/path/to/airzk"

# --- Optional: sponsored ERC-4337 route instead of MEE -----------------------
# export AIRZK_BUNDLER_URL="https://api.pimlico.io/v2/11155111/rpc?apikey=…"
# export AIRZK_PAYMASTER_URL="https://api.pimlico.io/v2/11155111/rpc?apikey=…"
# export AIRZK_PAYMASTER_CONTEXT="/path/to/sponsorship-context.json"
# export AIRZK_USER_OPERATION="/path/to/wallet-drafted-useroperation.json"
# export AIRZK_SIGN_USER_OP="/path/to/signer-executable"
