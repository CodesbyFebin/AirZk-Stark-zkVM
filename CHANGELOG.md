# Changelog

All notable changes to this project. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Prisma 6.16.2 → 7.10.1, both `prisma` and `@prisma/client` together. The
  datasource URL moved from `schema.prisma` to `prisma.config.ts`, and the client
  is constructed with `@prisma/adapter-libsql` instead of reading the URL from
  the schema.
- TypeScript 5.9.3 → 7.1.2, tsx, postcss, viem, lucide-react, tokio, base64,
  miden-crypto, sha3 and the GitHub Actions bumps.

## [0.1.0] — 2026-12-10

First published release.

### Added

- Rust zkVM: a bounded 6-opcode ISA (`MOV`, `ADD`, `SUB`, `MUL`, `JMP`, `NOP`,
  `HALT`), a 3-register VM over the Goldilocks field, and a Winterfell AIR with
  cubic extension, 40 queries and blowup 16.
- Three proof profiles: native register execution, a bounded mini-EVM, and an
  AirLLM routing transcript bound by an RPO commitment.
- `airzk` CLI: `run`, `prove`, `verify`, `wrap`, `prepare-mee`, `confirm-mee`,
  plus an HTTP host via `airzk serve`.
- SP1 settlement guest pinned to SDK 6.10.0 and Groth16 circuit 6.1.0, with the
  ELF and its `program_vkey` recorded in `integrations/gnark/guest/artifact.json`.
- `AttestedVerifier` on Sepolia at `0x20BdAaFB8Ac131229C249c2cF0eC2fe85031284f`,
  pinning the verifier runtime codehash, the Groth16 verifier hash and the guest
  program key. `attest` is permissionless and requires strictly ascending claims.
- Next.js terminal with boot, CLI, editor, proof-lab, gasless and halt scenes,
  plus MCP tools at `POST /api/mcp`.
- MEE relayer for sponsored submission over ERC-4337 v0.7.
- `web-exports/`: prebuilt marketing site and boot-terminal bundles.

### Known limits

- No sponsored transaction has been verified end to end. The relayer passes its
  local tests; the Rust CLI hit an RPC transport error during live preflight.
- The staged seal passed Sepolia simulation but was not broadcast.
- Four high-severity advisories remain in Prisma tooling and its dependencies.
- The prover mesh and sponsorship screens are simulations.
