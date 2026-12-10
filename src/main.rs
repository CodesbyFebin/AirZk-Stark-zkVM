mod router;
mod sepolia;
mod wrapper;

use std::{
    ffi::OsString,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};

use airzk_core::{
    attestation,
    ethereum::{self, Endpoint, SponsoredOperation},
    inference, mini_evm, native,
};
use anyhow::{Context, Result, ensure};
use clap::{Parser, Subcommand};
use serde::{Serialize, de::DeserializeOwned};
use serde_json::{Map, Value};

use crate::router::{Backend, Tool};

#[derive(Parser)]
#[command(version, about = "AirZk — zkvm.host")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Select an execution engine from the input format.
    Run {
        input: PathBuf,
        #[arg(long)]
        backend: Option<Backend>,
        #[arg(long, default_value_t = 64)]
        steps: usize,
        #[arg(last = true)]
        backend_args: Vec<OsString>,
    },
    /// Generate a proof using the chosen backend.
    Prove {
        input: PathBuf,
        #[arg(short, long)]
        output: PathBuf,
        #[arg(long)]
        backend: Option<Backend>,
        #[arg(long, default_value_t = 64)]
        steps: usize,
        #[arg(last = true)]
        backend_args: Vec<OsString>,
    },
    /// Verify a proof against the program and expected result.
    Verify {
        input: PathBuf,
        proof: PathBuf,
        #[arg(long)]
        backend: Option<Backend>,
        /// Independently expected public inputs for a native or mini-EVM proof.
        #[arg(long)]
        expected: Option<PathBuf>,
        #[arg(last = true)]
        backend_args: Vec<OsString>,
    },
    /// Encode a transcript and compute its Rescue Prime Optimized commitment.
    SealTranscript {
        input: PathBuf,
        #[arg(short, long)]
        output: PathBuf,
    },
    /// Prove a sealed inference transcript's Rescue Prime Optimized commitment.
    ProveTranscript {
        input: PathBuf,
        #[arg(short, long)]
        output: PathBuf,
    },
    /// Verify an inference transcript against a previously recorded Rescue Prime commitment.
    VerifyTranscript {
        input: PathBuf,
        #[arg(long)]
        commitment: String,
        #[arg(long)]
        proof: Option<PathBuf>,
    },
    /// Translate bounded .zkasm execution to Cairo 0 proof-mode source.
    TranslateCairo {
        input: PathBuf,
        #[arg(short, long)]
        output: PathBuf,
        #[arg(long, default_value_t = 64)]
        steps: usize,
    },
    /// Start the loopback HTTP API and AirZk terminal.
    Serve {
        #[arg(long, default_value_t = 7070)]
        port: u16,
    },
    /// Start the AirZk MCP tools over stdio.
    Mcp,
    /// Use the original CLI of an included runtime or prover.
    Upstream {
        tool: Tool,
        #[arg(last = true)]
        args: Vec<OsString>,
    },
    /// Calculate the recursive circuit's public input for a sorted batch of claim IDs.
    Batch {
        #[arg(long)]
        chain: String,
        #[arg(long)]
        registry: String,
        claims: PathBuf,
    },
    /// Invoke a configured Groth16 wrapper for locally verified native receipts.
    Wrap {
        #[arg(long)]
        chain: String,
        #[arg(long)]
        registry: String,
        #[arg(long, env = "AIRZK_GNARK_WRAPPER")]
        wrapper: PathBuf,
        #[arg(long, env = "AIRZK_EXPECTED_BATCH_DIGEST")]
        expected_digest: Option<String>,
        manifest: PathBuf,
        #[arg(short, long)]
        output: PathBuf,
    },
    /// Calculate the smart-account calldata for an external Groth16 proof.
    Calldata {
        #[arg(long)]
        registry: String,
        claims: PathBuf,
        proof: PathBuf,
    },
    /// Estimate gas and obtain ERC-7677 sponsorship before account signing.
    Sponsor {
        #[arg(long, env = "AIRZK_BUNDLER_URL", hide_env_values = true)]
        bundler: String,
        #[arg(long, env = "AIRZK_PAYMASTER_URL", hide_env_values = true)]
        paymaster: String,
        #[arg(long)]
        chain: String,
        #[arg(long)]
        entry_point: String,
        operation: PathBuf,
        #[arg(long)]
        context: Option<PathBuf>,
        #[arg(long, conflicts_with = "wrapped_batch")]
        call_data: Option<PathBuf>,
        #[arg(long)]
        wrapped_batch: Option<PathBuf>,
        #[arg(long, env = "AIRZK_SETTLEMENT_RPC", hide_env_values = true)]
        settlement_rpc: Option<String>,
        #[arg(short, long)]
        output: PathBuf,
    },
    /// Send a prepared, sponsored operation with its wallet-generated signature.
    Submit {
        #[arg(long, env = "AIRZK_BUNDLER_URL", hide_env_values = true)]
        bundler: String,
        operation: PathBuf,
        signature: PathBuf,
    },
    /// Verify a sponsored Sepolia batch against the Ethereum receipt and registry state.
    ConfirmSepolia {
        #[arg(long, env = "AIRZK_BUNDLER_URL", hide_env_values = true)]
        bundler: String,
        #[arg(long, env = "AIRZK_SETTLEMENT_RPC", hide_env_values = true)]
        rpc: String,
        hash: String,
        wrapped_batch: PathBuf,
        operation: PathBuf,
    },
    /// Preflight a Sepolia batch and export the direct registry call for MEE.
    PrepareMee {
        #[arg(long, env = "AIRZK_SETTLEMENT_RPC", hide_env_values = true)]
        rpc: String,
        wrapped_batch: PathBuf,
    },
    /// Confirm a MEE receipt against the canonical EntryPoint and registry.
    ConfirmMee {
        #[arg(long, env = "AIRZK_SETTLEMENT_RPC", hide_env_values = true)]
        rpc: String,
        wrapped_batch: PathBuf,
        operation: PathBuf,
    },
    /// Fetch the bundler receipt, which is null while the operation is pending.
    Receipt {
        #[arg(long, env = "AIRZK_BUNDLER_URL", hide_env_values = true)]
        bundler: String,
        hash: String,
    },
}

const MAX_JSON: usize = 4 * 1024 * 1024;

fn print_json(value: &impl Serialize) -> Result<()> {
    println!("{}", serde_json::to_string_pretty(value)?);
    Ok(())
}

pub(crate) fn read(path: &Path, limit: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)
        .with_context(|| format!("open {}", path.display()))?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() <= limit,
        "{} exceeds size limit",
        path.display()
    );
    Ok(bytes)
}

pub(crate) fn read_json<T: DeserializeOwned>(path: &Path) -> Result<T> {
    serde_json::from_slice(&read(path, MAX_JSON)?)
        .with_context(|| format!("parse {}", path.display()))
}

fn text(path: &Path, limit: usize) -> Result<String> {
    String::from_utf8(read(path, limit)?).with_context(|| format!("read {}", path.display()))
}

pub(crate) fn write_json(path: &Path, data: &impl Serialize) -> Result<()> {
    let mut bytes = serde_json::to_vec_pretty(data)?;
    bytes.push(b'\n');
    write_new(path, &bytes)
}

fn write_new(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    file.write_all(bytes)?;
    file.persist_noclobber(path)
        .with_context(|| format!("create {}", path.display()))?;
    Ok(())
}

fn source(path: &Path) -> Result<String> {
    text(path, native::MAX_SOURCE_BYTES)
}

#[tokio::main]
async fn main() -> Result<()> {
    match Cli::parse().command {
        Commands::Run {
            input,
            backend,
            steps,
            backend_args,
        } => match router::resolve(&input, backend, false)? {
            Backend::Native => {
                ensure!(
                    backend_args.is_empty(),
                    "native execution does not take upstream arguments"
                );
                print_json(&native::run(&source(&input)?, steps)?)
            }
            Backend::MiniEvm => {
                ensure!(
                    backend_args.is_empty(),
                    "mini-EVM execution does not take upstream arguments"
                );
                print_json(&mini_evm::run(&mini_evm::parse_hex(&source(&input)?)?)?)
            }
            backend => router::run(backend, &input, &backend_args),
        },
        Commands::Prove {
            input,
            output,
            backend,
            steps,
            backend_args,
        } => match router::resolve(&input, backend, true)? {
            Backend::Native => {
                ensure!(
                    backend_args.is_empty(),
                    "native proving does not take upstream arguments"
                );
                let receipt = native::prove(&source(&input)?, steps)?;
                write_json(&output, &receipt)?;
                print_json(&receipt.public_inputs)
            }
            Backend::MiniEvm => {
                ensure!(
                    backend_args.is_empty(),
                    "mini-EVM proving does not take upstream arguments"
                );
                let receipt = mini_evm::prove(&mini_evm::parse_hex(&source(&input)?)?)?;
                write_json(&output, &receipt)?;
                print_json(&receipt.public_inputs)
            }
            Backend::Stwo
                if input
                    .extension()
                    .is_some_and(|extension| extension == "zkasm") =>
            {
                let work = tempfile::tempdir()?;
                let cairo = work.path().join("airzk.cairo");
                let compiled = work.path().join("airzk.json");
                fs::write(&cairo, native::translate_to_cairo(&source(&input)?, steps)?)?;
                router::compile_cairo0(&cairo, &compiled)?;
                let mut backend_args = backend_args;
                if !backend_args.iter().any(|argument| {
                    let argument = argument.to_string_lossy();
                    argument == "--prover_params_json"
                        || argument.starts_with("--prover_params_json=")
                }) {
                    let params = work.path().join("params.json");
                    fs::write(&params, include_str!("stwo-native-params.json"))?;
                    backend_args.extend(["--prover_params_json".into(), params.into_os_string()]);
                }
                router::prove(Backend::Stwo, &compiled, &output, &backend_args)
            }
            backend => router::prove(backend, &input, &output, &backend_args),
        },
        Commands::Verify {
            input,
            proof,
            backend,
            expected,
            backend_args,
        } => match router::resolve(&input, backend, true)? {
            Backend::Native => {
                ensure!(
                    backend_args.is_empty(),
                    "native verification does not take upstream arguments"
                );
                let expected =
                    expected.context("--expected is required for native verification")?;
                native::verify(
                    &source(&input)?,
                    &read_json(&proof)?,
                    &read_json(&expected)?,
                )?;
                print_json(&serde_json::json!({"verified":true}))
            }
            Backend::MiniEvm => {
                ensure!(
                    backend_args.is_empty(),
                    "mini-EVM verification does not take upstream arguments"
                );
                let known = expected.context("--expected is required for mini-EVM verification")?;
                mini_evm::verify(
                    &mini_evm::parse_hex(&source(&input)?)?,
                    &read_json(&proof)?,
                    &read_json(&known)?,
                )?;
                print_json(&serde_json::json!({"verified":true}))
            }
            backend => {
                ensure!(
                    expected.is_none(),
                    "supply backend-specific expected inputs after --"
                );
                router::verify(backend, &input, &proof, &backend_args)
            }
        },
        Commands::SealTranscript { input, output } => {
            let transcript: inference::Transcript = read_json(&input)?;
            write_json(&output, &transcript.seal()?)
        }
        Commands::ProveTranscript { input, output } => {
            let transcript = read_json(&input)?;
            write_json(&output, &inference::prove(&transcript)?)
        }
        Commands::VerifyTranscript {
            input,
            commitment,
            proof,
        } => {
            let sealed: inference::CommittedTranscript = read_json(&input)?;
            if let Some(path) = proof {
                inference::verify(&sealed, &read_json(&path)?, &commitment)?;
                return print_json(&serde_json::json!({"proof_verified": true}));
            }
            sealed.verify(&commitment)?;
            print_json(&serde_json::json!({"commitment_verified": true}))
        }
        Commands::TranslateCairo {
            input,
            output,
            steps,
        } => {
            let translated = native::translate_to_cairo(&source(&input)?, steps)?;
            write_new(&output, translated.as_bytes())
        }
        Commands::Serve { port } => zkvm_host_server::api::serve(port).await,
        Commands::Mcp => zkvm_host_server::mcp::serve(),
        Commands::Upstream { tool, args } => router::execute(tool, &args),
        Commands::Batch {
            chain,
            registry,
            claims,
        } => print_json(&attestation::batch(
            &chain,
            &registry,
            &read_json::<Vec<String>>(&claims)?,
        )?),
        Commands::Wrap {
            chain,
            registry,
            wrapper,
            expected_digest,
            manifest,
            output,
        } => wrapper::wrap(
            &wrapper,
            &manifest,
            &chain,
            &registry,
            expected_digest.as_deref(),
            &output,
        ),
        Commands::Calldata {
            registry,
            claims,
            proof,
        } => print_json(&attestation::calldata(
            &registry,
            &read_json::<Vec<String>>(&claims)?,
            text(&proof, 2048)?.trim(),
        )?),
        Commands::Sponsor {
            bundler,
            paymaster,
            chain,
            entry_point,
            operation,
            context,
            call_data,
            wrapped_batch,
            settlement_rpc,
            output,
        } => {
            let context = context
                .as_deref()
                .map(read_json)
                .transpose()?
                .unwrap_or_default();
            let mut operation: Map<String, Value> = read_json(&operation)?;
            if let Some(path) = call_data {
                let calldata: String = read_json(&path)?;
                operation.insert("callData".to_string(), Value::String(calldata));
            }
            if let Some(path) = wrapped_batch {
                let batch: airzk_core::settlement::WrappedBatch = read_json(&path)?;
                let rpc = settlement_rpc
                    .as_deref()
                    .context("--settlement-rpc is required for a wrapped batch")?;
                if chain == sepolia::CHAIN {
                    ensure!(
                        entry_point.eq_ignore_ascii_case(sepolia::ENTRY_POINT),
                        "expected the canonical v0.7 EntryPoint on Sepolia"
                    );
                }
                sepolia::preflight(&Endpoint::new(rpc)?, &chain, &batch)?;
                operation.insert("callData".to_owned(), Value::String(batch.calldata));
            }
            let prepared = ethereum::sponsor(
                &Endpoint::new(&bundler)?,
                &Endpoint::new(&paymaster)?,
                chain,
                entry_point,
                operation,
                context,
            )?;
            write_json(&output, &prepared)
        }
        Commands::Submit {
            bundler,
            operation,
            signature,
        } => {
            let operation: SponsoredOperation = read_json(&operation)?;
            print_json(&ethereum::submit(
                &Endpoint::new(&bundler)?,
                operation,
                text(&signature, 64 * 1024)?.trim(),
            )?)
        }
        Commands::ConfirmSepolia {
            bundler,
            rpc,
            hash,
            wrapped_batch,
            operation,
        } => {
            let operation: SponsoredOperation = read_json(&operation)?;
            ensure!(
                operation.chain_id == sepolia::CHAIN
                    && operation
                        .entry_point
                        .eq_ignore_ascii_case(sepolia::ENTRY_POINT),
                "expected a sponsored Sepolia v0.7 operation"
            );
            print_json(&sepolia::confirm(
                &Endpoint::new(&rpc)?,
                &Endpoint::new(&bundler)?,
                &hash,
                &read_json(&wrapped_batch)?,
                &operation,
            )?)
        }
        Commands::PrepareMee { rpc, wrapped_batch } => print_json(&sepolia::mee_call(
            &Endpoint::new(&rpc)?,
            &read_json(&wrapped_batch)?,
        )?),
        Commands::ConfirmMee {
            rpc,
            wrapped_batch,
            operation,
        } => print_json(&sepolia::confirm_mee(
            &Endpoint::new(&rpc)?,
            &read_json(&wrapped_batch)?,
            &read_json(&operation)?,
        )?),
        Commands::Receipt { bundler, hash } => {
            print_json(&ethereum::receipt(&Endpoint::new(&bundler)?, &hash)?)
        }
    }
}
