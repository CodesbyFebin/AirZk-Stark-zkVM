//! Witness format evaluated inside the Groth16 wrapping program.

use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};

use crate::{attestation, hexutil::bytes, inference, mini_evm, native};

pub const PROTOCOL: &str = "airzk-groth16-v2";
pub const MAX_WITNESS_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_LEAVES: usize = 128;

#[derive(Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Leaf {
    Native {
        source: String,
        receipt: native::ProofReceipt,
    },
    MiniEvm {
        bytecode: String,
        receipt: mini_evm::Receipt,
    },
    Inference {
        transcript: inference::CommittedTranscript,
        receipt: inference::Receipt,
    },
}

impl Leaf {
    pub fn verified_claim(&self) -> Result<String> {
        match self {
            Self::Native { source, receipt } => {
                native::verify(source, receipt, &receipt.public_inputs)?;
                Ok(receipt.claim_id.clone())
            }
            Self::MiniEvm { bytecode, receipt } => {
                let code = mini_evm::parse_hex(bytecode)?;
                let result = &receipt.public_inputs;
                mini_evm::verify(&code, receipt, result)?;
                let mut statement = b"AirZk/MiniEvm/Claim/v1".to_vec();
                statement.extend(attestation::hash(&code));
                statement.extend((result.steps as u64).to_be_bytes());
                for slot in &result.storage {
                    statement.extend(bytes(slot, "storage word", Some(32))?);
                }
                statement.push(u8::from(result.return_data.is_some()));
                if let Some(value) = &result.return_data {
                    statement.extend(bytes(value, "return word", Some(32))?);
                }
                Ok(format!("0x{}", hex::encode(attestation::hash(&statement))))
            }
            Self::Inference {
                transcript,
                receipt,
            } => {
                inference::verify(transcript, receipt, &receipt.commitment)?;
                let mut statement = b"AirZk/RpoTranscript/Claim/v1".to_vec();
                statement.extend(bytes(
                    &receipt.commitment,
                    "transcript commitment",
                    Some(32),
                )?);
                Ok(format!("0x{}", hex::encode(attestation::hash(&statement))))
            }
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Witness {
    pub protocol: String,
    pub chain: String,
    pub registry: String,
    pub leaves: Vec<Leaf>,
}

impl Witness {
    /// Return the batch commitment only after all inner proofs have verified.
    pub fn verify(&self) -> Result<[u8; 32]> {
        ensure!(self.protocol == PROTOCOL, "unsupported wrapping protocol");
        ensure!(
            (1..=MAX_LEAVES).contains(&self.leaves.len()),
            "invalid leaf count"
        );
        let claims = self
            .leaves
            .iter()
            .map(Leaf::verified_claim)
            .collect::<Result<Vec<_>>>()?;
        attestation::batch_digest(&self.chain, &self.registry, &claims)
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct WrappedBatch {
    pub chain: String,
    pub registry: String,
    pub claims: Vec<String>,
    pub digest: String,
    pub proof: String,
    pub program_vkey: String,
    pub calldata: String,
    pub verified_on_chain: bool,
}

impl WrappedBatch {
    pub fn validate(&self, chain: &str) -> Result<Vec<u8>> {
        ensure!(
            self.chain == chain,
            "batch chain differs from requested chain"
        );
        ensure!(
            self.digest == attestation::batch(chain, &self.registry, &self.claims)?.digest,
            "batch digest differs"
        );
        ensure!(
            crate::hexutil::bytes(&self.program_vkey, "program verification key", Some(32))?
                .iter()
                .any(|&byte| byte != 0),
            "program verification key must be nonzero"
        );
        ensure!(
            self.calldata == attestation::calldata(&self.registry, &self.claims, &self.proof)?,
            "account calldata differs"
        );
        attestation::registry_calldata(&self.claims, &self.proof)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn batch_guest_verifies_receipt_and_binds_chain_and_registry() {
        let source = "MOV r0, 5\nMUL r1, r0, 9\nHALT";
        let receipt = native::prove(source, 3).unwrap();
        let make_witness = |receipt| Witness {
            protocol: PROTOCOL.into(),
            chain: "0xaa36a7".into(),
            registry: "0x1111111111111111111111111111111111111111".into(),
            leaves: vec![Leaf::Native {
                source: source.into(),
                receipt,
            }],
        };
        let mut witness = make_witness(receipt.clone());
        let digest = witness.verify().unwrap();
        witness.chain = "0x1".into();
        assert_ne!(digest, witness.verify().unwrap());
        witness.chain = "0xaa36a7".into();
        witness.registry = "0x2222222222222222222222222222222222222222".into();
        assert_ne!(digest, witness.verify().unwrap());

        let mut bad = receipt.clone();
        bad.public_inputs.output[0] = "6".into();
        bad.claim_id = attestation::native_claim(source, 3, &bad.public_inputs.output).unwrap();
        assert!(make_witness(bad).verify().is_err());

        let mut duplicate = make_witness(receipt.clone());
        duplicate.leaves.push(Leaf::Native {
            source: source.into(),
            receipt: receipt.clone(),
        });
        assert!(duplicate.verify().is_err(), "duplicate claim accepted");

        let mut malformed = receipt;
        malformed.proof_bytes = "0x0000".into();
        assert!(
            make_witness(malformed).verify().is_err(),
            "malformed STARK accepted"
        );
    }
}
