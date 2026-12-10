use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

use airzk_core::{
    attestation, inference, mini_evm, native,
    settlement::{Leaf, MAX_LEAVES, MAX_WITNESS_BYTES, PROTOCOL, Witness, WrappedBatch},
};
use anyhow::{Context, Result, ensure};
use serde::Deserialize;

const MAX_STDOUT: usize = 1024 * 1024;
const MAX_REPLY: usize = 4096;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
#[serde(rename_all = "kebab-case")]
enum ManifestKind {
    Native,
    MiniEvm,
    Inference,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LeafFile {
    #[serde(default)]
    kind: Option<ManifestKind>,
    program: PathBuf,
    receipt: PathBuf,
    expected: PathBuf,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WrapperOutput {
    digest: String,
    proof: String,
    program_vkey: String,
}

pub fn wrap(
    executable: &Path,
    manifest: &Path,
    chain: &str,
    registry: &str,
    expected_digest: Option<&str>,
    output: &Path,
) -> Result<()> {
    ensure!(!output.exists(), "wrapped batch output already exists");
    let inputs: Vec<LeafFile> = crate::read_json(manifest)?;
    ensure!(
        (1..=MAX_LEAVES).contains(&inputs.len()),
        "expected one to 128 input leaves"
    );
    let base = manifest
        .parent()
        .context("manifest has no parent directory")?;
    let mut verified = inputs
        .into_iter()
        .map(|entry| -> Result<(String, Leaf)> {
            let input = base.join(entry.program);
            let receipt = base.join(entry.receipt);
            let expected = base.join(entry.expected);
            let leaf = match entry.kind.unwrap_or(ManifestKind::Native) {
                ManifestKind::Native => {
                    let source = crate::source(&input)?;
                    let receipt: native::ProofReceipt = crate::read_json(&receipt)?;
                    let public = crate::read_json(&expected)?;
                    ensure!(
                        receipt.public_inputs == public,
                        "native public inputs differ from expected"
                    );
                    Leaf::Native { source, receipt }
                }
                ManifestKind::MiniEvm => {
                    let bytecode = crate::source(&input)?;
                    let receipt: mini_evm::Receipt = crate::read_json(&receipt)?;
                    let public = crate::read_json(&expected)?;
                    ensure!(
                        receipt.public_inputs == public,
                        "mini-EVM public inputs differ from expected"
                    );
                    Leaf::MiniEvm { bytecode, receipt }
                }
                ManifestKind::Inference => {
                    let transcript = crate::read_json(&input)?;
                    let receipt: inference::Receipt = crate::read_json(&receipt)?;
                    let commitment: String = crate::read_json(&expected)?;
                    ensure!(
                        receipt.commitment == commitment,
                        "transcript commitment differs from expected"
                    );
                    Leaf::Inference {
                        transcript,
                        receipt,
                    }
                }
            };
            Ok((leaf.verified_claim()?, leaf))
        })
        .collect::<Result<Vec<_>>>()?;
    verified.sort_unstable_by(|a, b| a.0.cmp(&b.0));
    let (claims, leaves): (Vec<_>, Vec<_>) = verified.into_iter().unzip();
    let batch = attestation::batch(chain, registry, &claims)?;
    let digest = batch.digest;
    if let Some(expected) = expected_digest {
        ensure!(
            digest == expected,
            "batch digest differs from expected digest"
        );
    }
    let request = Witness {
        protocol: PROTOCOL.into(),
        chain: chain.into(),
        registry: registry.into(),
        leaves,
    };
    let encoded = serde_json::to_vec(&request)?;
    ensure!(
        encoded.len() <= MAX_WITNESS_BYTES,
        "AirZk witness exceeds size limit"
    );

    let program = executable
        .canonicalize()
        .context("resolve the configured wrapper executable")?;
    let mut child = Command::new(program)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .context("start the configured Groth16 wrapper")?;
    let mut input = child.stdin.take().context("wrapper stdin unavailable")?;
    let mut stdout = child.stdout.take().context("wrapper stdout unavailable")?;
    // Drain stdout while supplying inputs. An early reply cannot fill the pipe and block the write.
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        (&mut stdout)
            .take(MAX_STDOUT as u64 + 1)
            .read_to_end(&mut bytes)?;
        Ok::<_, std::io::Error>(bytes)
    });
    let written = (|| -> Result<()> {
        input.write_all(&encoded)?;
        Ok(())
    })();
    drop(input);
    let reply = reader
        .join()
        .map_err(|_| anyhow::anyhow!("wrapper output reader stopped"))??;
    if written.is_err() || reply.len() > MAX_STDOUT {
        let _ = child.kill();
    }
    let status = child.wait()?;
    written?;
    ensure!(
        status.success() && reply.len() <= MAX_STDOUT,
        "wrapper failed or its reply exceeded the size limit"
    );
    // The native proving runtime can emit timing logs before the JSON reply.
    let stdout = std::str::from_utf8(&reply).context("wrapper stdout is not UTF-8")?;
    let line = stdout
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .context("wrapper returned no result")?;
    ensure!(
        line.len() <= MAX_REPLY,
        "wrapper response exceeds size limit"
    );
    let reply: WrapperOutput =
        serde_json::from_str(line).context("invalid Groth16 wrapper response")?;
    ensure!(
        reply.digest == digest,
        "wrapper output is for a different public batch"
    );
    let calldata = attestation::calldata(registry, &claims, &reply.proof)?;
    let batch = WrappedBatch {
        chain: chain.into(),
        registry: registry.into(),
        claims,
        digest,
        proof: reply.proof,
        program_vkey: reply.program_vkey,
        calldata,
        verified_on_chain: false,
    };
    batch.validate(chain)?;
    crate::write_json(output, &batch)
}
