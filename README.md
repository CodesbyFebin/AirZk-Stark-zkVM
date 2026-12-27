# AirZk — zkvm.host

<p align="center">
  <img src="docs/assets/boot-sequence.gif" alt="AirZk boot sequence: STARK zkVM, gasless Ethereum settlement" width="800" />
</p>

<p align="center">
  <a href="https://github.com/CodesbyFebin/AirZk-Stark-zkVM">Repository</a> ·
  <a href="https://zkvm.host">zkvm.host</a> ·
  <a href="https://github.com/CodesbyFebin/AirZk-Stark-zkVM/issues">Issues</a> ·
  <a href="https://github.com/CodesbyFebin/AirZk-Stark-zkVM/pulls">Pull requests</a>
</p>

![stars](https://img.shields.io/github/stars/CodesbyFebin/AirZk-Stark-zkVM?style=flat-square&logo=github&label=stars) ![forks](https://img.shields.io/github/forks/CodesbyFebin/AirZk-Stark-zkVM?style=flat-square&logo=github&label=forks) ![issues](https://img.shields.io/github/issues/CodesbyFebin/AirZk-Stark-zkVM?style=flat-square&logo=github&label=issues) ![PRs](https://img.shields.io/github/issues-pr/CodesbyFebin/AirZk-Stark-zkVM?style=flat-square&logo=github&label=PRs) ![last commit](https://img.shields.io/github/last-commit/CodesbyFebin/AirZk-Stark-zkVM/main?style=flat-square&logo=git&label=last%20commit) ![license](https://img.shields.io/github/license/CodesbyFebin/AirZk-Stark-zkVM?style=flat-square&label=license)

[![CI](https://github.com/CodesbyFebin/AirZk-Stark-zkVM/actions/workflows/ci.yml/badge.svg)](https://github.com/CodesbyFebin/AirZk-Stark-zkVM/actions/workflows/ci.yml)
[![CodeQL](https://github.com/CodesbyFebin/AirZk-Stark-zkVM/actions/workflows/codeql.yml/badge.svg)](https://github.com/CodesbyFebin/AirZk-Stark-zkVM/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Rust 1.87+](https://img.shields.io/badge/rust-1.87%2B-orange.svg)](https://www.rust-lang.org)
[![Node 22.13+](https://img.shields.io/badge/node-22.13%2B-green.svg)](https://nodejs.org)

AirZk is a Rust zkVM. It executes a bounded ISA over the Goldilocks field, proves
the execution with a Winterfell STARK, wraps that in an SP1 Groth16 seal, and
attests the result on Ethereum Sepolia through a registry contract that pins the
guest by program key and the verifier by runtime codehash.

## TL;DR

| | |
|---|---|
| **What** | A STARK zkVM with an on-chain settlement path |
| **Field** | Goldilocks, `2^64 − 2^32 + 1`, cubic extension |
| **ISA** | 7 ops · 3 registers · trace width 4 |
| **Proof** | Winterfell STARK, 40 queries, blowup 16 |
| **Settlement** | SP1 Groth16 (SDK 6.10.0, circuit 6.1.0) → `AttestedVerifier` on Sepolia |
| **Status** | 0.1.0 · MIT · CI green · seal staged, not yet broadcast |
| **Requires** | Rust 1.87+ · Node 22.13+ (terminal only) |

## Contents

- [What AirZk is](#what-airzk-is)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Quick start](#quick-start)
- [CLI reference](#cli-reference)
- [Environment variables](#environment-variables)
- [Project structure](#project-structure)
- [Testing and CI](#testing-and-ci)
- [Security and architecture notes](#security-and-architecture-notes)
- [Release limits](#release-limits)
- [Sepolia settlement](#sepolia-settlement)
- [Troubleshooting](#troubleshooting)
- [Repository statistics](#repository-statistics)
- [Contributing](#contributing)
- [License](#license)

## What AirZk is

Most zkVM demos stop at "a proof verified locally". AirZk carries the proof all
the way to a chain: a native STARK over a bounded ISA, a RISC-V guest that
re-verifies it inside SP1, a Groth16 wrapper the EVM can check, and a Solidity
registry that records claims once the seal validates.

Three proof profiles share that pipeline:

- **Native** — the 7-op ISA below, proved directly as a Winterfell STARK.
- **Mini-EVM** — a bounded EVM subset covering the implemented opcode, memory and
  storage behaviour.
- **AirLLM** — an RPO commitment over a routing transcript. Model execution and
  inference correctness are explicitly outside that statement.

## Architecture

### The ISA

Seven opcodes, three registers, one program counter. The trace width is
`REGISTERS + 1 = 4`.

| Op | Effect |
|---|---|
| `MOV r, imm` | Load an immediate into a register |
| `ADD r, s` | `r ← r + s` in the field |
| `SUB r, s` | `r ← r − s` |
| `MUL r, s` | `r ← r × s` |
| `JMP target` | Unconditional jump |
| `NOP` | No effect, advances the counter |
| `HALT` | Stops execution; the flag is sticky |

Programs are assembled from text (`examples/fibonacci.zkasm`), from a mini-EVM
bytecode blob (`examples/call-store-return.mevm`), or from an inference
transcript (`examples/inference-transcript.json`).

### The AIR

The AIR lives in `crates/airzk-core/src/stark.rs`. It enforces three things
across each transition:

- **One-hot selectors.** Exactly one instruction is active per row.
- **Register transitions.** Each row's registers follow from the previous row's
  according to the selected opcode.
- **Counter transitions.** `pc` advances by one, or jumps to the target, or the
  halt flag stays set once set.

`proof_options()` fixes the parameters: 40 queries, blowup factor 16,
`FieldExtension::Cubic`, FRI folding 4, remainder max degree 31.

### The prover

1. Execute the program, recording a 4-column trace.
2. Commit to the trace and its low-degree extension.
3. Run the FRI protocol and emit a STARK proof.
4. `airzk verify` checks the proof against the program and expected output.

### Settlement flow

```
program ──run──> trace ──prove──> STARK receipt
                                      │
                          wrap (SP1 guest verifies it)
                                      │
                             Groth16 seal (356 B)
                                      │
                     attest(claims, seal) → AttestedVerifier
                                      │
                        ClaimAttested + BatchAttested
```

The digest the guest commits is
`keccak256(abi.encode(DOMAIN, chainid, registry, sortedClaims))`. The registry
recomputes it, checks the seal, and only then records the claims.

## Tech stack

| Layer | What |
|---|---|
| Proof system | Winterfell (Goldilocks, cubic extension) |
| Guest | SP1, SDK 6.10.0, Groth16 circuit 6.1.0 |
| Contracts | Solidity 0.8.26, Foundry |
| CLI | Rust, edition 2024, `rust-version = 1.87` |
| Terminal | Next.js, React, TypeScript, Prisma + SQLite |
| Relayer | Node, ERC-4337 v0.7 via MEE |

## Quick start

```bash
git clone https://github.com/CodesbyFebin/AirZk-Stark-zkVM.git
cd AirZk-Stark-zkVM

cargo build --release --locked
export AIRZK_BIN="$PWD/target/release/airzk"

# Run a program and print its trace
"$AIRZK_BIN" run examples/fibonacci.zkasm --steps 42

# Prove it
"$AIRZK_BIN" prove examples/fibonacci.zkasm --steps 42 -o receipt.json

# Verify against the program and expected output
"$AIRZK_BIN" verify examples/fibonacci.zkasm receipt.json --expected examples/fibonacci.expected.json
```

**Native verification.** The verifier takes the original `.zkasm` program, the proof receipt, and an
independently chosen expected-statement JSON file. In the example, that file
contains a step limit of `42` and final register values `["55", "89", "89"]`.
Keep the expected statement from a trusted source, such as the checked-in
[fixture](examples/fibonacci.expected.json), independent of the receipt you
are checking.

On success, `verify` prints `{"verified":true}` and exits with status 0. A missing
expected statement, a mismatched statement, or an invalid proof causes an error
and a nonzero exit status. This command verifies the native STARK for AirZk's
bounded instruction set. Ethereum settlement has a separate
[SP1 and registry workflow](integrations/wrapper.md).

The terminal:

```bash
(
  set -e
  cd terminal
  export DATABASE_URL="file:$PWD/prisma/airzk.db"
  npm ci
  npm run prisma:generate
  npm run db:init
  npm run build
  npm start        # http://127.0.0.1:3000
)
```

Stop the terminal server before starting the marketing site and boot-terminal bundles. Run this command from the repository root.

```bash
npm --prefix web-exports start    # http://127.0.0.1:3000 and /terminal/
```

## CLI reference

`airzk` takes a positional input; the format selects the engine.

| Command | Arguments |
|---|---|
| `run <input>` | `--backend`, `--steps N` (default 64) |
| `prove <input> -o <file>` | `--backend`, `--steps N` |
| `verify <input> <proof>` | `--backend`, `--expected <file>` |
| `seal-transcript <input> -o <file>` | RPO commitment over a transcript |
| `prove-transcript <input> -o <file>` | Prove the sealed commitment |
| `verify-transcript <input> --commitment <hex>` | `--proof` optional |
| `translate-cairo <input> -o <file>` | `--steps N` |
| `serve` | `--port` (default 7070) |
| `mcp` | MCP tool server |
| `upstream <tool> [args…]` | Delegate to a vendored upstream adapter |
| `batch --chain <id> --registry <addr> <claims>` | Build a claim batch |
| `wrap --chain --registry --wrapper <bin> <manifest> -o <file>` | `--expected-digest` |
| `calldata --registry <addr> <claims> <proof>` | Encode `attest(...)` |
| `sponsor <operation> -o <file>` | Build a sponsored UserOperation |
| `submit <operation> <signature>` | Send to a bundler |
| `confirm-sepolia <hash> <batch> <operation>` | Confirm inclusion |
| `prepare-mee <batch>` | `eth_call` dry run through MEE |
| `confirm-mee <batch> <operation>` | Confirm an MEE operation |
| `receipt <hash>` | Fetch a bundler receipt |

Every command accepts `--help`. The CLI's `--help` output is authoritative; if
this table disagrees with it, the table is wrong.

## Environment variables

| Variable | Used by | Purpose |
|---|---|---|
| `AIRZK_SETTLEMENT_RPC` | `prepare-mee`, `confirm-mee`, `confirm-sepolia`, `sponsor` | Sepolia endpoint |
| `AIRZK_SETTLEMENT_ELF` | `wrap` | Guest ELF the prover runs |
| `AIRZK_GNARK_WRAPPER` | `wrap` | Compiled `airzk-gnark` binary |
| `AIRZK_EXPECTED_BATCH_DIGEST` | `wrap` | Refuses to emit a seal with a different digest |
| `AIRZK_BUNDLER_URL` | `sponsor`, `submit`, `confirm-sepolia`, `receipt` | Bundler endpoint |
| `AIRZK_PAYMASTER_URL` | `sponsor` | Paymaster endpoint |
| `AIRZK_HOME` | CLI | State directory |
| `AIRZK_CAIRO` | `translate-cairo` | Cairo adapter binary |
| `SP1_PROVER` | SP1 host | `cpu` or `network` |

`.env.example` documents the deployed registry pins as reference values. Editing
it cannot change what the deployed contract enforces.

## Project structure

```
contracts/      AttestedVerifier.sol + SP1 v6.1.0 verifier
crates/         airzk-core (VM, AIR, STARK) · zkvm-host-server (HTTP, MCP)
src/            CLI: run, prove, verify, wrap, prepare-mee, confirm-mee, …
integrations/   gnark guest + host · MEE relayer
terminal/       Next.js app
sepolia-run/    witness, seal, batch, calldata, preflight record, settle.py
verify-tools/   independent digest rederivation and preflight scripts
web-exports/    prebuilt marketing and boot-terminal bundles
extras/         standalone React artifacts, not in the build
docs/           ARCHITECTURE.md
```

## Testing and CI

CI runs on every push to `main` and every pull request — three jobs:

| Job | What it runs |
|---|---|
| Rust + terminal + relayer | `cargo build --release --locked`, `cargo test --locked --workspace`, terminal `test:core` and `test:api` against the built binary, `next build`, relayer tests |
| Format and lints | `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings` |
| Solidity | `forge test --root contracts` |

Test inventory: **12** Rust tests, **3** Foundry tests, **3** relayer tests, plus
the terminal's core and API suites. Locally:

```bash
cargo test --locked --workspace
forge test --root contracts
cd terminal && npm run test:core && npm run test:api
AIRZK_BIN="$PWD/target/release/airzk" npm test --prefix integrations/mee
```

## Security and architecture notes

**The TypeScript reference model is not a verifier.** `terminal/src/lib/server/zkasm.ts`
is a deterministic model that illustrates trace constraints, Merkle paths and
tamper rejection for the UI. It is not a cryptographic verifier and is not a
trusted component. The real proof is Winterfell over Goldilocks.

**Two soundness assumptions, not one.** The Groth16 proof attests that the pinned
SP1 guest executed correctly and accepted the receipt. The soundness of the inner
Winterfell proof system and AIR is a *separate* assumption. The outer proof cannot
strengthen an unsound inner rule.

**Field size.** Goldilocks is a 64-bit field with a cubic extension — a 192-bit
extension field. That is a field cardinality, not a security level; the
conjectured security of the configuration depends on the query count and blowup.

**What the proofs do not cover.** Mini-EVM proofs cover the implemented opcode,
memory and storage profile. AirLLM proves an RPO commitment over a routing
transcript; model execution and inference correctness are outside the statement.

**Simulations are labelled.** The terminal's prover-mesh and sponsorship screens
generate their data. They carry `simulated: true` in the snapshot, an
`X-Data-Source: simulated` header on the stream, and a visible banner.

**The terminal is local.** It binds `127.0.0.1` by default. Treat it as a
development and demonstration interface.

## Release limits

- No sponsored transaction has been verified end to end. The relayer passes its
  local tests; the Rust CLI hit an RPC transport error during live preflight.
- The staged seal passed Sepolia simulation but has not been broadcast.
- Four high-severity advisories remain in the Prisma CLI's dependency tree
  (`prisma` 7.10.1): `mysql2` (SQL injection under `NO_BACKSLASH_ESCAPES`),
  `effect` (ReDoS, via `@prisma/config`), and the `prisma` / `@prisma/config`
  entries that aggregate them. The runtime client uses the libsql adapter and
  loads neither.

## Sepolia settlement

| Contract | Address |
|---|---|
| SP1 verifier | `0x0edEA65cc947C5E3e698ea9BC99fC91F4ca13216` |
| `AttestedVerifier` | `0x20BdAaFB8Ac131229C249c2cF0eC2fe85031284f` |
| EntryPoint v0.7 | `0x0000000071727De22E5E9d8BAf0edAc6f37da032` |

The registry pins three things: the verifier's runtime codehash, its
`VERIFIER_HASH()`, and the guest `programVKey` `0x00c00078…16082`. `attest` is
permissionless and requires strictly ascending claim IDs.

The staged seal and calldata are in `sepolia-run/`. Read-only preflight needs
Python 3.10+; signing additionally needs Foundry `cast` and a local keystore.

```bash
scripts/finalize-settlement.sh              # read-only
scripts/finalize-settlement.sh --broadcast  # confirm, sign, send
scripts/finalize-settlement.sh --confirm    # resume from the saved hash
```

The sponsored route, which must be chosen *before* a direct send if you want the
first `ClaimAttested` to come from a sponsored operation:

```bash
npm ci --prefix integrations/mee
scripts/sepolia-mee.sh check
scripts/sepolia-mee.sh submit sepolia-run
scripts/sepolia-mee.sh confirm sepolia-run
```

## Troubleshooting

**`rust-air.ts` throws about `AIRZK_BIN`.** The terminal shells out to the real
CLI and refuses to guess a path. Build it and export the absolute path:
`export AIRZK_BIN="$PWD/target/release/airzk"`.

**`npm run test:api` fails on a missing table.** The API tests write fixtures.
Give them their own database: `DATABASE_URL="file:$PWD/prisma/test.db" npm run db:init`
first. `db:init` is for fresh databases; existing ones want a Prisma migration.

**`forge test` cannot find a compiler.** `contracts/foundry.toml` pins solc
`0.8.26`. Run `foundryup` to fetch a toolchain that includes it.

**Groth16 proving runs out of memory.** Local CPU proving needs roughly 16 GB.
`airzk-gnark execute < witness.json` runs the guest and emits only the digest,
without the wrap — which tells you whether the guest or the Groth16 step is the
constraint. `airzk-gnark` is the host binary in `integrations/gnark/host`, not the
main CLI.

**`sepolia-network-mee.sh` reports an RPC transport error.** The script needs a
reachable endpoint in `AIRZK_SETTLEMENT_RPC`. A rate-limited public RPC surfaces
as a transport error rather than a clean failure.

**A settlement reverts with `InvalidProof`.** Compare `program_vkey` in the seal
with the registry's immutable key and the digest with
`AIRZK_EXPECTED_BATCH_DIGEST`. A mismatch means a different guest ELF or witness,
not broken cryptography.

## Repository statistics

| Metric | Value |
|---|---|
| Version | 0.1.0 |
| License | MIT |
| Stars / forks | 0 / 0 |
| Contributors | 1 |
| CI workflows | 2 (CI, CodeQL) |
| Rust tests | 12 |
| Foundry tests | 3 |
| Relayer tests | 3 |
| ISA | 7 ops, 3 registers |
| Trace width | 4 |
| Prover | Winterfell, 40 queries, blowup 16, cubic extension |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Formatting and lints are enforced in CI,
and changes to the SP1 guest change the program key, which requires redeploying
any registry. Security problems go through [SECURITY.md](SECURITY.md), never a
public issue.

## License

MIT — see [LICENSE](LICENSE).
