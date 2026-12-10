# AirZk — zkvm.host architecture

## Terminal reference model

The terminal TypeScript interpreter uses Mersenne31 arithmetic. Its full trace check evaluates the modeled constraints over the supplied execution rows. Its proof demonstration commits to trace data and checks sampled openings and constraints. Neither path implements the Rust Winterfell protocol or the Circle STARK protocol. The 33 checks displayed by the terminal describe its trace model.

For Mersenne31, `p = 2^31 - 1` and `p - 1 = 2(2^30 - 1)`. The base-field multiplicative group has 2-adicity 1, so it cannot supply a large power-of-two subgroup for conventional multiplicative-domain FRI. Circle STARKs use a different domain and protocol. The terminal's S-Two-style label identifies a demonstration.

## Native proof and settlement verifier

The Rust native VM and Winterfell AIR use the Goldilocks base field `2^64 - 2^32 + 1`. The native proof configuration selects a cubic extension for the composition polynomial and specifies 40 queries and a blowup factor of 16. Native verification binds the required execution statement to its Winterfell proof. Soundness depends on the AIR, proof parameters, and verifier together.

The SP1 settlement guest verifies the supported receipt and commits the batch digest. The deployed Ethereum registry checks the Groth16 proof for the pinned guest verification key and that digest. The Groth16 proof attests that the pinned SP1 guest executed the inner verifier correctly and accepted the receipt. The soundness of the inner Winterfell proof system and AIR is a separate assumption. A cubic extension of a roughly 64-bit field has roughly 192 bits of field cardinality. Actual proof soundness depends on the AIR, protocol parameters, and verifier; field cardinality alone does not establish a 192-bit security level.

The Sepolia registry pins the SP1 v6.1.0 Groth16 verifier's runtime and verifier hash
`0x4388a21c687fdd5f218d7e3d13190cac4c5355818d3605fd5fb811df468ee696`. It also pins the program verification key. The Rust host's SDK and verifier crates are pinned separately to 6.10.0. The environment example records the verifier hash and the deployed program key for reference. Solidity defines the hash as `GROTH16_VERIFIER_HASH` and checks it against `VERIFIER_HASH()` in the constructor. The constructor separately sets the immutable `programVKey`. The environment values do not change either pin. A prover upgrade needs a compatible seal for the pinned verifier or an explicitly coordinated new deployment.

## Claim ordering and digest

The Rust wrapper sorts the verified claim IDs before encoding. The contract walks the calldata once, rejects zero IDs and each non-increasing pair, and builds its public digest as
`keccak256(abi.encode(DOMAIN, block.chainid, address(this), claims))`. The chain ID and registry address bind the seal to its deployment. The verifier call uses a `view` interface and runs before claim state is updated. Replaying a valid batch can emit another `BatchAttested` event, while `ClaimAttested` is emitted only for claims first recorded by that call.

## Submission routes

Direct submission sends the staged call from a funded account. The sponsored path uses the dedicated MEE staging client to request a quote, validate its operation and calldata, sign, submit, and confirm the canonical receipt. The current entry point is ERC-4337 v0.7 at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`. The v0.8 entry point at `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108` is a future migration target that requires end-to-end compatibility tests. The terminal's local sponsorship simulation and the CLI's generic ERC-7677 flow are separate from MEE staging.

References: [Winterfell field extensions](https://docs.rs/winterfell/0.13.1/winterfell/enum.FieldExtension.html) and [ERC-4337 releases](https://github.com/eth-infinitism/account-abstraction/releases).
