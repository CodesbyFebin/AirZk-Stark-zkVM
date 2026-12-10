//! ABI encoding shared with the Ethereum attestation registry.

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use sha3::{Digest, Keccak256};

use crate::{hexutil::bytes, vm::REGISTERS};

const DOMAIN: &[u8] = b"AirZk/AttestedVerifier/v1";
const MAX_BATCH: usize = 128;

pub fn hash(data: &[u8]) -> [u8; 32] {
    Keccak256::digest(data).into()
}

pub fn native_claim(source: &str, steps: usize, output: &[String; REGISTERS]) -> Result<String> {
    let mut statement = b"AirZk/Winterfell/Goldilocks/v1".to_vec();
    statement.extend(hash(source.as_bytes()));
    statement.extend((steps as u64).to_be_bytes());
    for value in output {
        statement.extend(value.parse::<u64>()?.to_be_bytes());
    }
    Ok(format!("0x{}", hex::encode(hash(&statement))))
}

fn word(value: usize) -> [u8; 32] {
    let mut word = [0; 32];
    word[24..].copy_from_slice(&(value as u64).to_be_bytes());
    word
}

fn address_word(address: &str) -> Result<[u8; 32]> {
    let mut word = [0; 32];
    word[12..].copy_from_slice(&bytes(address, "attestation contract", Some(20))?);
    ensure!(word != [0; 32], "attestation contract must be nonzero");
    Ok(word)
}

fn chain_word(chain: &str) -> Result<[u8; 32]> {
    let chain = chain
        .strip_prefix("0x")
        .context("chain ID needs a 0x prefix")?;
    ensure!(
        !chain.is_empty() && chain.len() <= 64 && !chain.starts_with('0'),
        "expected a nonzero chain ID"
    );
    let padded = format!("{chain:0>64}");
    let mut word = [0; 32];
    hex::decode_to_slice(padded, &mut word).context("invalid chain ID")?;
    Ok(word)
}

fn encode_claims(claims: &[String]) -> Result<Vec<u8>> {
    ensure!(
        (1..=MAX_BATCH).contains(&claims.len()),
        "batch must contain one to {MAX_BATCH} claims"
    );
    let claims: Vec<_> = claims
        .iter()
        .map(|claim| bytes(claim, "claim ID", Some(32)))
        .collect::<Result<_>>()?;
    ensure!(
        claims
            .iter()
            .all(|claim| claim.iter().any(|&byte| byte != 0)),
        "claim ID must be nonzero"
    );
    ensure!(
        claims.windows(2).all(|pair| pair[0] < pair[1]),
        "claim IDs must be sorted and unique"
    );
    let mut encoded = word(claims.len()).to_vec();
    encoded.extend(claims.into_iter().flatten());
    Ok(encoded)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub digest: String,
    pub public_inputs: [String; 2],
}

pub fn batch(chain: &str, registry: &str, claims: &[String]) -> Result<Batch> {
    let digest = batch_digest(chain, registry, claims)?;
    Ok(Batch {
        digest: format!("0x{}", hex::encode(digest)),
        public_inputs: [
            u128::from_be_bytes(digest[..16].try_into().unwrap()).to_string(),
            u128::from_be_bytes(digest[16..].try_into().unwrap()).to_string(),
        ],
    })
}

pub fn batch_digest(chain: &str, registry: &str, claims: &[String]) -> Result<[u8; 32]> {
    let mut encoded = hash(DOMAIN).to_vec();
    encoded.extend(chain_word(chain)?);
    encoded.extend(address_word(registry)?);
    encoded.extend(word(128));
    encoded.extend(encode_claims(claims)?);
    Ok(hash(&encoded))
}

pub const SEAL_BYTES: usize = 356;
pub const SEAL_SELECTOR: [u8; 4] = [0x43, 0x88, 0xa2, 0x1c];

pub fn seal(proof: &str) -> Result<Vec<u8>> {
    ensure!(
        proof.len() == 2 + 2 * SEAL_BYTES,
        "invalid Groth16 seal length"
    );
    let raw = bytes(proof, "Groth16 seal", Some(SEAL_BYTES))?;
    ensure!(
        raw.starts_with(&SEAL_SELECTOR),
        "unsupported Groth16 seal selector"
    );
    Ok(raw)
}

pub fn registry_calldata(claims: &[String], proof: &str) -> Result<Vec<u8>> {
    let claims = encode_claims(claims)?;
    let proof = seal(proof)?;
    let mut attest = hash(b"attest(bytes32[],bytes)")[..4].to_vec();
    attest.extend(word(64));
    attest.extend(word(64 + claims.len()));
    attest.extend(claims);
    attest.extend(word(proof.len()));
    attest.extend(proof);
    attest.resize(4 + (attest.len() - 4).next_multiple_of(32), 0);
    Ok(attest)
}

/// Encode SimpleAccount.execute(registry, 0, AttestedVerifier.attest(claims, proof)).
pub fn calldata(registry: &str, claims: &[String], proof: &str) -> Result<String> {
    let attest = registry_calldata(claims, proof)?;
    let mut execute = hash(b"execute(address,uint256,bytes)")[..4].to_vec();
    execute.extend(address_word(registry)?);
    execute.extend(word(0));
    execute.extend(word(96));
    execute.extend(word(attest.len()));
    execute.extend(attest);
    execute.resize(4 + (execute.len() - 4).next_multiple_of(32), 0);
    Ok(format!("0x{}", hex::encode(execute)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn batch_and_calldata_use_the_same_sorted_claims() {
        let registry = "0x0000000000000000000000000000000000000001";
        let claim = format!("0x{}", "11".repeat(32));
        let claims = [claim];
        let batch_a = batch("0x1", registry, &claims).unwrap();
        let batch_b = batch("0xaa36a7", registry, &claims).unwrap();
        assert_ne!(batch_a.digest, batch_b.digest);
        let proof = format!("0x4388a21c{}", "aa".repeat(SEAL_BYTES - 4));
        let encoded = calldata(registry, &claims, &proof).unwrap();
        assert!(encoded.starts_with("0xb61d27f6"));
        assert_eq!((encoded.len() - 10) % 64, 0);
        assert!(batch("0x1", registry, &[claims[0].clone(), claims[0].clone()]).is_err());
        assert!(calldata(registry, &claims, "0x00").is_err());
    }
}
