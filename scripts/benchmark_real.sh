#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
export AIRZK_BENCH_ITERATIONS="${AIRZK_BENCH_ITERATIONS:-15}"
cargo bench --locked --bench adapter_latency
