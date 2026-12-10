use std::io::{self, Read};

use airzk_core::{
    attestation::{SEAL_BYTES, SEAL_SELECTOR},
    settlement::{MAX_WITNESS_BYTES, Witness},
};
use anyhow::{Context, Result, ensure};
use serde_json::json;
use sp1_sdk::{Elf, Prover, ProverClient, ProvingKey, SP1Proof, SP1Stdin, prelude::*};
use sp1_verifier::{GROTH16_VK_BYTES, Groth16Verifier};

#[tokio::main]
async fn main() -> Result<()> {
    let command = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "prove".to_owned());
    ensure!(
        matches!(command.as_str(), "key" | "execute" | "prove"),
        "expected key, execute or prove"
    );
    let elf = std::env::var_os("AIRZK_SETTLEMENT_ELF")
        .context("set AIRZK_SETTLEMENT_ELF to the compiled AirZk guest")?;
    let elf = Elf::from(std::fs::read(elf).context("read AirZk guest ELF")?);

    // Light mode executes the actual guest and derives its key without initializing a prover.
    if command == "key" {
        let light = ProverClient::builder().light().build().await;
        let key = light.setup(elf).await?;
        println!("{}", json!({"program_vkey": key.verifying_key().bytes32()}));
        return Ok(());
    }

    let mut encoded = Vec::new();
    io::stdin()
        .take((MAX_WITNESS_BYTES + 1) as u64)
        .read_to_end(&mut encoded)?;
    ensure!(
        encoded.len() <= MAX_WITNESS_BYTES,
        "AirZk witness exceeds limit"
    );
    let witness: Witness = serde_json::from_slice(&encoded)?;
    let mut stdin = SP1Stdin::new();
    stdin.write_vec(encoded);

    if command == "execute" {
        let light = ProverClient::builder().light().build().await;
        let (public, report) = light.execute(elf, stdin).await?;
        ensure!(
            report.exit_code == 0,
            "settlement guest rejected the witness (exit {})",
            report.exit_code
        );
        let expected = witness.verify()?;
        ensure!(
            public.as_slice() == expected,
            "guest digest differs from witness"
        );
        println!(
            "{}",
            json!({"digest": format!("0x{}", hex::encode(expected))})
        );
        return Ok(());
    }

    let expected = witness.verify()?;
    let mode = std::env::var("SP1_PROVER").unwrap_or_else(|_| "cpu".to_owned());
    ensure!(
        mode == "cpu" || (cfg!(feature = "network") && mode == "network"),
        "choose a real CPU or enabled network prover"
    );
    let client = ProverClient::from_env().await;
    let key = client.setup(elf).await?;
    let vkey = key.verifying_key().bytes32();
    let proof = client.prove(&key, stdin).groth16().await?;
    ensure!(
        matches!(proof.proof, SP1Proof::Groth16(_)),
        "expected a Groth16 proof"
    );
    ensure!(
        proof.public_values.as_slice() == expected,
        "Groth16 public values differ from batch digest"
    );
    let seal = proof.bytes();
    ensure!(
        seal.len() == SEAL_BYTES && seal.starts_with(&SEAL_SELECTOR),
        "unsupported Groth16 seal encoding"
    );
    Groth16Verifier::verify(&seal, &expected, &vkey, &GROTH16_VK_BYTES)
        .map_err(|e| anyhow::anyhow!("Groth16 verification failed: {e:?}"))?;

    println!(
        "{}",
        json!({
            "digest": format!("0x{}", hex::encode(expected)),
            "proof": format!("0x{}", hex::encode(seal)),
            "program_vkey": vkey,
        })
    );
    Ok(())
}
