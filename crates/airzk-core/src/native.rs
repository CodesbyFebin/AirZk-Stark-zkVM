use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};

use crate::{attestation, hexutil, stark, vm};

pub use vm::{MAX_SOURCE_BYTES, MAX_STEPS, REGISTERS, TraceRow};

pub const BACKEND: &str = "winterfell";
pub const SCHEME: &str = "airzk-goldilocks-v1";
pub const MAX_PROOF_BYTES: usize = stark::MAX_PROOF_BYTES;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PublicInputs {
    pub steps: usize,
    pub output: [String; REGISTERS],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProofReceipt {
    pub backend_name: String,
    pub scheme: String,
    pub proof_bytes: String,
    pub public_inputs: PublicInputs,
    pub claim_id: String,
    pub is_l1_verifiable: bool,
}

#[derive(Serialize)]
pub struct Run {
    pub public_inputs: PublicInputs,
    pub halted: bool,
    pub trace: Vec<TraceRow>,
}

pub fn run(source: &str, steps: usize) -> Result<Run> {
    let execution = vm::execute(&vm::parse(source)?, steps)?;
    Ok(Run {
        public_inputs: PublicInputs {
            steps,
            output: vm::display(*execution.states.last().expect("initial state")),
        },
        halted: execution.halted,
        trace: execution.rows,
    })
}

pub fn prove(source: &str, steps: usize) -> Result<ProofReceipt> {
    let program = vm::parse(source)?;
    let execution = vm::execute(&program, steps)?;
    let output = vm::display(*execution.states.last().expect("initial state"));
    let proof = stark::prove(source, steps, &execution)?;
    stark::verify(source, &program, steps, &output, &proof)?;
    Ok(ProofReceipt {
        backend_name: BACKEND.to_owned(),
        scheme: SCHEME.to_owned(),
        proof_bytes: format!("0x{}", hex::encode(proof)),
        claim_id: attestation::native_claim(source, steps, &output)?,
        public_inputs: PublicInputs { steps, output },
        is_l1_verifiable: false,
    })
}

pub fn verify(source: &str, receipt: &ProofReceipt, expected: &PublicInputs) -> Result<()> {
    ensure!(
        receipt.backend_name == BACKEND && receipt.scheme == SCHEME && !receipt.is_l1_verifiable,
        "receipt does not describe the supported Winterfell STARK"
    );
    let statement = &receipt.public_inputs;
    ensure!(
        expected.steps == statement.steps && expected.output == statement.output,
        "receipt public inputs differ from expected statement"
    );
    ensure!(
        receipt.proof_bytes.len() <= 2 * MAX_PROOF_BYTES + 2,
        "proof exceeds size limit"
    );
    let bytes = hexutil::bytes(&receipt.proof_bytes, "STARK proof", None)?;
    stark::verify(
        source,
        &vm::parse(source)?,
        expected.steps,
        &expected.output,
        &bytes,
    )?;
    let claim = attestation::native_claim(source, expected.steps, &expected.output)?;
    ensure!(
        claim == receipt.claim_id,
        "receipt claim ID differs from verified statement"
    );
    Ok(())
}

/// Compile the native instruction path to Cairo 0 source for the Circle STARK adapter.
pub fn translate_to_cairo(source: &str, steps: usize) -> Result<String> {
    vm::cairo_source(&vm::parse(source)?, steps)
}
