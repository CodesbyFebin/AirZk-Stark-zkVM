mod air;

use anyhow::{Result, ensure};
use miden_crypto::hash::rpo::Rpo256;
use serde::{Deserialize, Serialize};

const DOMAIN: &[u8] = b"AirZk/AirLLM/transcript/RPO256/v1";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Transcript {
    kind: String,
    model: String,
    compression: Option<String>,
    input_tokens: Vec<u32>,
    generated_tokens: Vec<u32>,
    text: String,
    proof: Option<()>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CommittedTranscript {
    transcript: Transcript,
    commitment: String,
}

impl Transcript {
    fn preimage(&self) -> Result<Vec<u8>> {
        ensure!(
            self.kind == "inference_transcript" && self.proof.is_none(),
            "expected an AirZk inference transcript"
        );
        let compression = match self.compression.as_deref() {
            None => 0,
            Some("4bit") => 4,
            Some("8bit") => 8,
            _ => anyhow::bail!("invalid transcript compression"),
        };
        let mut preimage = DOMAIN.to_vec();
        write_bytes(&mut preimage, self.model.as_bytes())?;
        preimage.push(compression);
        for tokens in [&self.input_tokens, &self.generated_tokens] {
            preimage.extend(u32::try_from(tokens.len())?.to_be_bytes());
            for token in tokens {
                preimage.extend(token.to_be_bytes());
            }
        }
        write_bytes(&mut preimage, self.text.as_bytes())?;
        Ok(preimage)
    }

    fn commitment(&self) -> Result<String> {
        Ok(format!(
            "0x{}",
            hex::encode(Rpo256::hash(&self.preimage()?).as_bytes())
        ))
    }

    pub fn seal(self) -> Result<CommittedTranscript> {
        let commitment = self.commitment()?;
        Ok(CommittedTranscript {
            transcript: self,
            commitment,
        })
    }
}

impl CommittedTranscript {
    pub fn verify(&self, trusted_commitment: &str) -> Result<()> {
        ensure!(
            self.commitment == trusted_commitment,
            "transcript differs from the trusted commitment"
        );
        ensure!(
            self.transcript.commitment()? == trusted_commitment,
            "transcript commitment mismatch"
        );
        Ok(())
    }
}

fn write_bytes(target: &mut Vec<u8>, bytes: &[u8]) -> Result<()> {
    target.extend(u32::try_from(bytes.len())?.to_be_bytes());
    target.extend(bytes);
    Ok(())
}

const SCHEME: &str = "airzk-rpo-transcript-v1";
const MAX_PREIMAGE: usize = 8192;
const MAX_PROOF_HEX: usize = 2 * 1024 * 1024;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Receipt {
    pub scheme: String,
    pub commitment: String,
    pub proof_bytes: String,
}

pub fn prove(sealed: &CommittedTranscript) -> Result<Receipt> {
    let bytes = sealed.transcript.preimage()?;
    ensure!(
        bytes.len() <= MAX_PREIMAGE,
        "inference transcript exceeds proof input limit"
    );
    sealed.verify(&sealed.commitment)?;
    let proof = air::prove(&bytes, &sealed.commitment)?;
    Ok(Receipt {
        scheme: SCHEME.into(),
        commitment: sealed.commitment.clone(),
        proof_bytes: hex::encode(proof),
    })
}

pub fn verify(sealed: &CommittedTranscript, receipt: &Receipt, expected: &str) -> Result<()> {
    ensure!(
        receipt.scheme == SCHEME,
        "unsupported inference proof scheme"
    );
    ensure!(
        sealed.commitment == expected && receipt.commitment == expected,
        "inference commitments differ"
    );
    ensure!(
        receipt.proof_bytes.len() <= MAX_PROOF_HEX,
        "inference proof exceeds size limit"
    );
    let bytes = sealed.transcript.preimage()?;
    ensure!(
        bytes.len() <= MAX_PREIMAGE,
        "inference transcript exceeds proof input limit"
    );
    air::verify(&bytes, expected, &hex::decode(&receipt.proof_bytes)?)
}

pub fn commitment(sealed: &CommittedTranscript) -> &str {
    &sealed.commitment
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcript_stark_rejects_tampering() {
        let transcript: Transcript = serde_json::from_str(include_str!(
            "../../../../examples/inference-transcript.json"
        ))
        .unwrap();
        let sealed = transcript.seal().unwrap();
        let receipt = prove(&sealed).unwrap();
        verify(&sealed, &receipt, &sealed.commitment).unwrap();

        let mut altered = sealed.clone();
        altered.transcript.generated_tokens.push(42);
        assert!(verify(&altered, &receipt, &sealed.commitment).is_err());

        let mut altered = sealed.clone();
        let mut receipt = receipt;
        // Even if the receipt metadata claims another public digest, the proof binds the original.
        let wrong = format!("0x{}", "00".repeat(32));
        altered.commitment = wrong.clone();
        receipt.commitment = wrong.clone();
        assert!(verify(&altered, &receipt, &wrong).is_err());

        let mut receipt = prove(&sealed).unwrap();
        receipt.proof_bytes.replace_range(0..2, "ff");
        assert!(verify(&sealed, &receipt, &sealed.commitment).is_err());
    }

    #[test]
    fn token_boundaries_compression_and_text_are_bound() {
        let transcript = Transcript {
            kind: "inference_transcript".into(),
            model: "local-model".into(),
            compression: Some("4bit".into()),
            input_tokens: vec![1, 2],
            generated_tokens: vec![3],
            text: "word".into(),
            proof: None,
        };
        let mut sealed = transcript.seal().unwrap();
        let expected = sealed.commitment.clone();
        sealed.verify(&expected).unwrap();
        sealed.transcript.model.push_str("-other");
        assert!(sealed.verify(&expected).is_err());
        sealed.transcript.model = "local-model".into();
        sealed.transcript.input_tokens.pop();
        sealed.transcript.generated_tokens.insert(0, 2);
        assert!(sealed.verify(&expected).is_err());
        sealed.transcript.input_tokens.push(2);
        sealed.transcript.generated_tokens.remove(0);
        sealed.transcript.compression = Some("8bit".into());
        assert!(sealed.verify(&expected).is_err());
        sealed.transcript.compression = Some("4bit".into());
        sealed.transcript.text.push('!');
        assert!(sealed.verify(&expected).is_err());
        sealed.commitment = sealed.transcript.commitment().unwrap();
        assert!(sealed.verify(&expected).is_err());
    }
}
