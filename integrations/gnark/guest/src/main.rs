#![no_main]

use airzk_core::settlement::{MAX_WITNESS_BYTES, Witness};

sp1_zkvm::entrypoint!(main);

pub fn main() {
    let encoded = sp1_zkvm::io::read_vec();
    assert!(
        encoded.len() <= MAX_WITNESS_BYTES,
        "AirZk witness exceeds limit"
    );
    let witness: Witness = serde_json::from_slice(&encoded).expect("decode AirZk witness");
    let digest = witness.verify().expect("verify all AirZk STARKs");
    sp1_zkvm::io::commit_slice(&digest);
}
