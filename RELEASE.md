> This report records the master archive build. Its Git bundle and checksum manifest are archive artifacts. The repository also includes the runnable web exports with the later navigation and launch fixes.

# AirZk — master release notes for this archive

Master build assembled and re-verified end-to-end on 2026-12-11. Source baseline is
`dbf12b521bfa32f0970728eba0212e1465162eea` (branch `airzk-settlement`, supplied in
`upstream/airzk-original.bundle`) plus the additive audit fixes: updated README /
ARCHITECTURE soundness wording, `.env.example` reference pins, `scripts/finalize-settlement.sh`,
`docs/`, `sepolia-run/`, `verify-tools/`, `terminal/`, and `extras/`. The Rust core
(`crates/`, `src/`) is byte-identical to `dbf12b5` (verified by `git archive` diff;
the only Rust delta is a comment line in `integrations/gnark/host/tests/seal_verify.rs`).

## Verified in this build (fresh run, this packaging session)

| Check | Result |
|---|---|
| Git bundle `upstream/airzk-original.bundle` | `git clone` OK — HEAD `dbf12b5` on `airzk-settlement`, `main` present, vendor reference trees retained |
| Source tree vs `git archive dbf12b5` | byte-identical for `crates/` + `src/` (diff-verified, excluding additive files) |
| `cargo build --release --locked` | clean, 32 s |
| `cargo test --locked --workspace` | **12/12 pass** (mini_evm / inference / settlement / ethereum tamper + whitelist suites) |
| `terminal` typecheck (`tsc --noEmit`) | clean |
| `terminal` production build (`next build`) | compiles — 1 page + 5 API routes emitted |
| `terminal/scripts/test-core.ts` (`AIRZK_BIN` = real CLI) | **all pass** — crypto vectors, GCD 33/33 AIR, winterfell + stwo prove/verify/tamper-reject, gnark wrap, batch 16,385 steps (prove 1,621 ms / verify 1.2 ms / 27,066 B) |
| `terminal/scripts/test-api.ts` (`AIRZK_BIN` = real CLI) | **all pass** — boot session, program registry, proof verify + tamper, bench, gasless (SIMULATED-labeled), EVM intent, ledger, mesh, adapter receipts, MCP, persistence, error paths |
| Seal Groth16 test (`AIRZK_SEAL_JSON=sepolia-run/seal.json cargo test --release --test seal_verify`) | **1/1 pass** (0.31 s) — 356 B seal, `4388a21c` prefix, digest + vkey pinned |
| Batch digest re-derivation (`verify-tools/rederive_digest.py`) | **triple MATCH** on `0x0b93722e…70db2d9` — pure-Python claim ID, pure-Python registry digest, real SP1 guest digest |
| CLI adapter exercise (`verify-tools/cli_adapter_exercise.sh`) | **10/10 pass** — Mini-EVM prove 60,557 B + tamper reject; AirLLM RPO 20,343 B, commitment `0x52afc7c1…` + tamper reject; native fibonacci `--steps 42` 20,634 B + fixture match |
| MEE relayer (`integrations/mee`, `AIRZK_BIN` set) | **3/3 pass** — quote binding, receipt confirmation, canonical confirmation rejects |
| `extras` React artifacts (`tsc --noEmit`, jsx react-jsx) | both Apps clean; one benign TS2367 note in `zkk.tsx` (vestigial `scene !== 'landing'` comparison, always true, no runtime effect) |
| `extras/marketing/AirZk.html` | structure-validated (all tags balanced after fixing one corrupted footer `</uxl>` → `</ul>`); 10 pillar anchors, 7 pages, 6 GitHub links present |
| Seal ↔ batch ↔ calldata consistency | digest `0x0b93722e…`, claim `0x0a6b1f8…`, vkey `0x00c00078…`, 356-byte proof, 548-byte calldata |
| `sepolia-run/attest-calldata.hex` | canonical 548-byte encoding, sha256 `f39f5e62…` matches the preflight record |
| `SHA256sums` over every shipped file | regenerated for this archive, all pass |

## Not verified here

- Any Sepolia write — no signer in the packaging environment. `sepolia-run/airzk-sepolia-preflight.json`
  records the earlier read-only preflight at block `12309893` (eth_call accepted, `attested(claim)` false,
  gas estimate 363,481). See `airzk-verification-report.md` §6–§9 for the full signer-free chain.

## Settlement state

Not broadcast. Preflight passed at block `12309893`; `attested(claim)` false through
block `12309975`; deployer nonce 2/2, so nothing is queued. The blocker is the
`airzk_deployer_v3` keystore password, which exists only on the operator's machine.

`sepolia-run/settle.py` performs the direct send; `scripts/sepolia-network-mee.sh`
and `scripts/finalize-settlement.sh` perform the sponsored route. All default to dry-run.

## Layout

    contracts/     AttestedVerifier + SP1 v6.1.0 verifier (Foundry)
    crates/        airzk-core (VM, AIR, STARK, Mini-EVM, AirLLM), zkvm-host-server
    src/           Rust CLI: run, prove, verify, wrap, batch, calldata, prepare-mee, confirm-mee
    integrations/  gnark guest + host (SP1 wrap), MEE relayer
    terminal/      Next.js 16 app — production build + full test suites pass (see above)
    sepolia-run/   witness, seal, batch, calldata, preflight record, settle.py
    verify-tools/  independent digest rederivation, adapter exercise, rehearsal, preflight scripts
    docs/          ARCHITECTURE.md
    extras/        standalone artifacts, not in the build (see extras/README.md)
    upstream/      airzk-original.bundle — full git history incl. vendor reference trees
    airzk-verification-report.md  the complete verification report (§1–§10)

## Reproducing the verification

~~~sh
# Rust
cargo build --release --locked && cargo test --locked --workspace

# Terminal (from terminal/)
npm ci && npm run db:init        # needs DATABASE_URL=file:/abs/path/airzk.sqlite
npx tsc --noEmit && npm run build
AIRZK_BIN=$PWD/../target/release/airzk npm run test:core
AIRZK_BIN=$PWD/../target/release/airzk npm run test:api

# Seal + digest + adapters
AIRZK_SEAL_JSON=../sepolia-run/seal.json cargo test --release --offline --test seal_verify \
  --manifest-path integrations/gnark/host/Cargo.toml
AIRZK_BIN=target/release/airzk python3 verify-tools/rederive_digest.py
AIRZK_BIN=target/release/airzk bash verify-tools/cli_adapter_exercise.sh

# Integrity of the shipped tree
sha256sum -c SHA256sums
~~~
