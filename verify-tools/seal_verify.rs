// Verification of an SP1 Groth16 seal.
// Run: cargo test --offline --manifest-path integrations/gnark/host/Cargo.toml --test seal_verify -- --nocapture
// Reads seal.json from the path in AIRZK_SEAL_JSON (default: ./seal.json).

use sp1_verifier::{GROTH16_VK_BYTES, Groth16Verifier};

#[test]
fn external_seal_verifies_against_expected_digest() {
    let path = std::env::var("AIRZK_SEAL_JSON").unwrap_or_else(|_| "seal.json".into());
    let raw = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("read {path}: {e}"));
    let seal: serde_json::Value = serde_json::from_str(&raw).expect("parse seal JSON");

    let digest = seal["digest"].as_str().expect("digest");
    let vkey = seal["program_vkey"].as_str().expect("program_vkey");
    let proof = seal["proof"].as_str().expect("proof");
    let expected_digest = "0x0b93722e3739a5249afbb1fe6cc18d884febde0f128746621e7e9ee3a70db2d9";
    let expected_vkey = "0x00c00078c3e1d7c990aff6a2bdca3501657b45f8ebd010eb4c544737ebb16082";
    assert_eq!(digest.to_lowercase(), expected_digest, "digest mismatch");
    assert_eq!(vkey.to_lowercase(), expected_vkey, "program vkey mismatch");

    let seal_bytes = hex::decode(proof.trim_start_matches("0x")).expect("seal hex");
    assert_eq!(seal_bytes.len(), 356, "seal length");
    assert_eq!(&seal_bytes[..4], &[0x43, 0x88, 0xa2, 0x1c], "seal selector");

    let public_values = hex::decode(expected_digest.trim_start_matches("0x")).unwrap();
    Groth16Verifier::verify(&seal_bytes, &public_values, vkey, &GROTH16_VK_BYTES)
        .expect("Groth16 verification of the external seal FAILED");

    println!("GROTH16 SEAL VERIFIED: 356-byte seal proves batch digest {expected_digest}");
}
