//! Wall-clock measurements for local proof adapters with independent verification entry points.

use std::{hint::black_box, time::Instant};

use airzk_core::{
    inference, mini_evm, native,
    settlement::{Leaf, PROTOCOL, Witness},
};
use anyhow::{Result, ensure};

struct Sample {
    prove_ms: f64,
    verify_ms: f64,
    proof_bytes: usize,
}

fn measure<T>(
    iterations: usize,
    name: &str,
    fixture: &str,
    prove: impl Fn() -> Result<T>,
    verify: impl Fn(&T) -> Result<()>,
    size: impl Fn(&T) -> usize,
) -> Result<()> {
    verify(&prove()?)?;
    let mut samples = Vec::with_capacity(iterations);
    for _ in 0..iterations {
        let start = Instant::now();
        let proof = black_box(prove()?);
        let prove_ms = start.elapsed().as_secs_f64() * 1000.0;
        let start = Instant::now();
        verify(black_box(&proof))?;
        let verify_ms = start.elapsed().as_secs_f64() * 1000.0;
        samples.push(Sample {
            prove_ms,
            verify_ms,
            proof_bytes: size(&proof),
        });
    }
    let mut prove: Vec<_> = samples.iter().map(|s| s.prove_ms).collect();
    let mut verify: Vec<_> = samples.iter().map(|s| s.verify_ms).collect();
    prove.sort_by(f64::total_cmp);
    verify.sort_by(f64::total_cmp);
    let median = |values: &[f64]| (values[(values.len() - 1) / 2] + values[values.len() / 2]) / 2.0;
    let p95 = iterations.saturating_mul(95).div_ceil(100) - 1;
    let min_bytes = samples.iter().map(|s| s.proof_bytes).min().unwrap();
    let max_bytes = samples.iter().map(|s| s.proof_bytes).max().unwrap();
    println!(
        "{name},{fixture},{iterations},{:.3},{:.3},{:.3},{:.3},{min_bytes},{max_bytes}",
        median(&prove),
        prove[p95],
        median(&verify),
        verify[p95]
    );
    Ok(())
}

fn main() -> Result<()> {
    let configured = std::env::var("AIRZK_BENCH_ITERATIONS").unwrap_or_else(|_| "10".into());
    let iterations = configured.parse::<usize>()?;
    ensure!(
        (1..=1000).contains(&iterations),
        "benchmark iterations must be in 1..=1000"
    );

    const SOURCE: &str = include_str!("../examples/fibonacci.zkasm");
    let native_public = serde_json::from_str(include_str!("../examples/fibonacci.expected.json"))?;
    const BYTECODE: &str = include_str!("../examples/call-store-return.mevm");
    let code = mini_evm::parse_hex(BYTECODE)?;
    let evm_public =
        serde_json::from_str(include_str!("../examples/call-store-return.expected.json"))?;

    println!(
        "adapter,fixture,samples,prove_operation_p50_ms,prove_operation_p95_ms,verify_p50_ms,verify_p95_ms,proof_min_bytes,proof_max_bytes"
    );
    measure(
        iterations,
        "native",
        "fibonacci_42",
        || native::prove(black_box(SOURCE), 42),
        |receipt| native::verify(SOURCE, receipt, &native_public),
        |receipt| (receipt.proof_bytes.len() - 2) / 2,
    )?;
    measure(
        iterations,
        "mini-evm",
        "call_store_return",
        || mini_evm::prove(black_box(&code)),
        |receipt| mini_evm::verify(&code, receipt, &evm_public),
        |receipt| receipt.proof_bytes.len() / 2,
    )?;
    let transcript: inference::Transcript =
        serde_json::from_str(include_str!("../examples/inference-transcript.json"))?;
    let sealed = transcript.seal()?;
    let commitment = inference::commitment(&sealed);
    measure(
        iterations,
        "inference",
        "rpo_transcript",
        || inference::prove(black_box(&sealed)),
        |receipt| inference::verify(&sealed, receipt, commitment),
        |receipt| receipt.proof_bytes.len() / 2,
    )?;
    let fixture = [
        Leaf::Native {
            source: SOURCE.into(),
            receipt: native::prove(SOURCE, 42)?,
        },
        Leaf::MiniEvm {
            bytecode: BYTECODE.into(),
            receipt: mini_evm::prove(&code)?,
        },
        Leaf::Inference {
            transcript: sealed.clone(),
            receipt: inference::prove(&sealed)?,
        },
    ];
    let mut ordering = fixture
        .iter()
        .enumerate()
        .map(|(index, leaf)| Ok((leaf.verified_claim()?, index)))
        .collect::<Result<Vec<_>>>()?;
    ordering.sort_unstable();
    let mut order = [0; 3];
    for (rank, (_, index)) in ordering.into_iter().enumerate() {
        order[index] = rank;
    }
    measure(
        iterations,
        "mixed",
        "one_receipt_per_domain",
        || {
            let native = native::prove(SOURCE, 42)?;
            let evm = mini_evm::prove(&code)?;
            let rpo = inference::prove(&sealed)?;
            let bytes =
                (native.proof_bytes.len() - 2 + evm.proof_bytes.len() + rpo.proof_bytes.len()) / 2;
            let mut leaves = [
                Leaf::Native {
                    source: SOURCE.into(),
                    receipt: native,
                },
                Leaf::MiniEvm {
                    bytecode: BYTECODE.into(),
                    receipt: evm,
                },
                Leaf::Inference {
                    transcript: sealed.clone(),
                    receipt: rpo,
                },
            ];
            // Claim order is constant across samples, so its derivation is measured once
            // outside the per-sample proof timings below.
            leaves.sort_by_cached_key(|leaf| match leaf {
                Leaf::Native { .. } => order[0],
                Leaf::MiniEvm { .. } => order[1],
                Leaf::Inference { .. } => order[2],
            });
            Ok((
                Witness {
                    protocol: PROTOCOL.into(),
                    chain: "0xaa36a7".into(),
                    registry: "0x1111111111111111111111111111111111111111".into(),
                    leaves: Vec::from(leaves),
                },
                bytes,
            ))
        },
        |(witness, _)| witness.verify().map(|_| ()),
        |(_, bytes)| *bytes,
    )?;
    Ok(())
}
