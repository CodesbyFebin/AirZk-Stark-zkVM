# Contributing

## Before you start

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). It states which component
carries which soundness assumption, and that boundary decides most design
questions here.

## Set up

Run both command blocks from the repository root in the same shell.

```bash
cargo build --release --locked
export AIRZK_BIN="$PWD/target/release/airzk"

(
  cd terminal &&
  export DATABASE_URL="file:$PWD/prisma/airzk.db" &&
  npm ci && npm run prisma:generate && npm run db:init
)
```

Node 22.13 or later, Rust 1.87 or later.

## Run the tests

The first Rust command runs the workspace suite with default features. The
second runs AirZk Core with its default `rpc` feature disabled, matching CI.

```bash
cargo test --locked --workspace
cargo test --locked -p airzk-core --no-default-features
(
  cd terminal &&
  export DATABASE_URL="file:$PWD/prisma/airzk.db" &&
  npm run test:core && npm run test:api
)
forge test --root contracts
AIRZK_BIN="$PWD/target/release/airzk" npm test --prefix integrations/mee
```

CI runs the same commands — see `.github/workflows/ci.yml`.

## What to expect from a change

- **Formatting and lints are enforced.** `cargo fmt --all` and
  `cargo clippy --workspace --all-targets -- -D warnings` must pass.
- **Guest changes are not free.** If you modify `integrations/gnark/guest`, the
  ELF changes, `program_vkey` changes, and any deployed registry must be
  redeployed with the new key. Say so in the pull request.
- **Do not commit secrets.** Keystores, `NETWORK_PRIVATE_KEY`, RPC URLs with API
  keys, and `.env` files stay out of the tree. `.env.example` documents the names.
- **Do not reformat unrelated files.** Keep diffs to the change at hand.

## Pull requests

Use the template. The verification section is not optional — paste the commands
you ran and what they printed. A pull request that changes the proof system
without a test demonstrating the new behaviour will be asked for one.

## Reporting bugs

Use the issue templates. Security problems go through
[SECURITY.md](SECURITY.md), never a public issue.
