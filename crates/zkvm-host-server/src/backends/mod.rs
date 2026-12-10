use airzk_core::native::{self, ProofReceipt, PublicInputs};
use anyhow::{Result, ensure};
use serde_json::Value;

pub trait ProverBackend: Send + Sync {
    fn name(&self) -> &'static str;
    fn prove(&self, source: &str, steps: usize, trace: Option<&Value>) -> Result<ProofReceipt>;
    fn verify(&self, source: &str, expected: &PublicInputs, receipt: &ProofReceipt) -> Result<()>;
}

pub struct WinterfellBackend;

impl ProverBackend for WinterfellBackend {
    fn name(&self) -> &'static str {
        native::BACKEND
    }

    fn prove(&self, source: &str, steps: usize, trace: Option<&Value>) -> Result<ProofReceipt> {
        if let Some(trace) = trace {
            let execution = native::run(source, steps)?;
            ensure!(
                serde_json::to_value(execution.trace)? == *trace,
                "supplied trace differs from native execution"
            );
        }
        native::prove(source, steps)
    }

    fn verify(&self, source: &str, expected: &PublicInputs, receipt: &ProofReceipt) -> Result<()> {
        native::verify(source, receipt, expected)
    }
}
