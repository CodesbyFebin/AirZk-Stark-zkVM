# AirZk — zkvm.host settlement

The pinned RISC-V settlement guest verifies each Winterfell proof before committing a batch digest. It supports native register execution, bounded mini-EVM execution, and RPO transcript integrity. The guest preserves native claim IDs and derives domain-separated claim IDs for the other two profiles. The inference claim binds public transcript bytes to a commitment. Model weights and forward-pass execution are outside that statement. It commits exactly 32 bytes, the Keccak-256 digest of the Solidity ABI encoding of the domain, chain ID, registry address and sorted claim IDs. The outer seal is the v6.1.0 Gnark Groth16 circuit envelope from the pinned v6.10.0 SDK.

The registry checks the 356-byte seal, supplies the batch digest to the matching verifier, and records claims only after that verifier succeeds. The registry also pins the verifier runtime bytecode. Deploy the bundled verifier with the same compilation settings as the registry. An existing verifier can be supplied only if its runtime bytecode matches exactly. Record the guest ELF digest and program verification key for each deployment. The registry has no attester account or mutable key. This circuit uses the proving system's published Groth16 setup.

## Build and test

Install Rust, the pinned v6.10.0 guest compiler, Protocol Buffers compiler, and either Docker or Go for local Groth16 proving. Budget at least 16 GB of RAM for local Groth16 generation. Run the following from the extracted workspace.

~~~sh
cargo build --release --locked
cargo test --locked --workspace
forge test --root contracts
(cd integrations/gnark/guest && cargo prove build --locked)
(cd integrations/gnark/host && cargo build --release --locked)
~~~

The Sepolia script defaults to the bundled guest ELF. Its checksum and program key are recorded in `integrations/gnark/guest/artifact.json`. For a locally rebuilt guest, set `AIRZK_SETTLEMENT_ELF` to the compiler's output ELF. Set `AIRZK_GNARK_WRAPPER` if the compiled `airzk-gnark` executable is outside the default release target directory. Outside the script, export the guest ELF path before running the wrapper. Run `"$AIRZK_GNARK_WRAPPER" key` to obtain the deployment key. Local proving uses CPU mode by default. For local in-process Gnark, install Clang headers and build the host with `GOFLAGS=-buildvcs=false` and `--features native-gnark`. For a configured proof service, build with `--features network`, use `SP1_PROVER=network`, and configure the service signer in the environment. The host verifies the returned Groth16 proof locally. Gasless sponsorship pays Ethereum gas and is independent of any proving service charges.

The wrapper protocol is a JSON object containing `protocol` (airzk-groth16-v2), `chain`, `registry`, and sorted `leaves`. Use `airzk wrap` to build the witness from a JSON array of manifest entries with relative `program`, `receipt`, and `expected` paths. Each entry may set `kind` as follows.

| Kind | Program | Expected JSON |
| --- | --- | --- |
| `native` or omitted | UTF-8 `.zkasm` program | Native public register outputs and step count |
| `mini-evm` | Hex bytecode in a `.mevm` file | Mini-EVM return data, storage, and step count |
| `inference` | Sealed transcript JSON | A string containing the independently recorded commitment |

The mixed-receipt guest has a new program verification key. A registry pins its key at deployment, so use a registry deployed with the updated key for the new guest. The wrapper reads the witness on stdin and returns `digest`, `proof`, and `program_vkey` as the last nonempty stdout line. Its `execute` mode executes the real guest and emits only the digest, for local verification without a Groth16 proof.

## Sepolia run

The script targets chain 11155111 and the canonical EntryPoint v0.7 at
`0x0000000071727De22E5E9d8BAf0edAc6f37da032`. It expects an ERC-4337 smart account supporting `execute(address,uint256,bytes)`. Use the account SDK to provide actual sender, factory fields when applicable, nonce, fees, and an account-specific dummy signature for estimation. Keep the signer and API credentials outside files committed or shared with the project.

- `AIRZK_SETTLEMENT_RPC` (or `SEPOLIA_RPC`) points to a Sepolia execution RPC.
- `AIRZK_BUNDLER_URL` and `AIRZK_PAYMASTER_URL` (or the corresponding `PIMLICO_…` variables) supply the ERC-4337 bundler and ERC-7677 paymaster endpoints.
- `AIRZK_PAYMASTER_CONTEXT` optionally points to a JSON context supplied by the sponsor, for example a sponsorship policy ID.
- `AIRZK_USER_OPERATION` points to the wallet-generated draft operation.
- `AIRZK_SIGN_USER_OP` is an executable that takes the prepared operation JSON path and prints its account-specific hex signature. The sponsor fields and gas values must be part of the operation being signed.
- `AIRZK_DEPLOYER_ACCOUNT` names a funded Foundry keystore account for the deployment step. If a matching registry already exists, supply its address via `AIRZK_ATTESTED_VERIFIER` and skip deployment. `AIRZK_VERIFIER_ADDRESS` optionally selects a matching direct, immutable Groth16 verifier deployment.

~~~sh
scripts/sepolia.sh deploy ./airzk-sepolia-run
scripts/sepolia.sh prepare ./airzk-sepolia-run
scripts/sepolia.sh sign ./airzk-sepolia-run
scripts/sepolia.sh submit ./airzk-sepolia-run
scripts/sepolia.sh confirm ./airzk-sepolia-run
~~~

Deployment creates the exact verifier and AirZk registry. Preparation generates the example STARK, wraps it, then simulates attestation against the settlement RPC before requesting sponsorship. The account signs only after sponsorship. Confirmation checks the Ethereum receipt, the EntryPoint and registry events, and the recorded claims at the inclusion block. Exit code 3 means the operation is pending. After an uncertain submission check with the bundler before any retry. The script leaves deposits to the paymaster operator or provider.

[Groth16 proof mode](https://docs.succinct.xyz/docs/sp1/generating-proofs/proof-types) · [ERC-7677](https://eips.ethereum.org/EIPS/eip-7677) · [Bundler receipt format](https://eips.ethereum.org/EIPS/eip-7769) · [EntryPoint versions](https://docs.pimlico.io/references/bundler/self-host)

## MEE Sepolia relayer

This route uses a Nexus account on Sepolia, a local Foundry signer, and the shared staging gas tank. The registry must already be deployed with the batch's verification key. The relayer simulates the direct registry call before requesting a quote, verifies the quoted UserOperation hash and calldata before signing, and confirms the batch event and every claim against the canonical Sepolia receipt.

Run `npm ci --ignore-scripts --prefix integrations/mee` with Node.js 22 or later. Configure `AIRZK_SETTLEMENT_RPC`, `AIRZK_MEE_ACCOUNT` with the local Foundry keystore name, and optionally `AIRZK_MEE_PASSWORD_FILE` with a protected password file. `AIRZK_CAST` and `AIRZK_BIN` override the executable paths. The relayer uses the SDK's public staging credential.

~~~sh
scripts/sepolia-mee.sh check
scripts/sepolia.sh wrap ./airzk-sepolia-run
scripts/sepolia-mee.sh submit ./airzk-sepolia-run
scripts/sepolia-mee.sh confirm ./airzk-sepolia-run
~~~

The submit step records the quote hash before sending. If sending is interrupted, check the existing operation before preparing another. Exit code 3 means confirmation is pending.

Run `AIRZK_BIN=/absolute/path/to/airzk npm test --prefix integrations/mee` to exercise quote validation and both Rust commands against a local RPC test double.

### Resume the first proof-bearing Sepolia run

Use the deployed registry and the bundled guest ELF. Build the host with the network feature and configure its `NETWORK_PRIVATE_KEY` locally before requesting a proof. The network prover signer authorizes proving. The local Foundry account separately signs the staging-sponsored operation. Use a protected `AIRZK_MEE_PASSWORD_FILE` for unattended signing or let Foundry prompt locally.

~~~sh
cargo build --release --locked
cargo build --release --locked --features network --manifest-path integrations/gnark/host/Cargo.toml
npm ci --ignore-scripts --prefix integrations/mee
export AIRZK_SETTLEMENT_RPC=https://ethereum-sepolia-rpc.publicnode.com
export AIRZK_ATTESTED_VERIFIER=0x20BdAaFB8Ac131229C249c2cF0eC2fe85031284f
export AIRZK_MEE_ACCOUNT=airzk_deployer_v3
export AIRZK_EXPECTED_BATCH_DIGEST=0x0b93722e3739a5249afbb1fe6cc18d884febde0f128746621e7e9ee3a70db2d9
scripts/sepolia-network-mee.sh ./airzk-sepolia-run
~~~

The script checks the expected digest before requesting a proof and again before sponsorship and runs the registry's read-only preflight before requesting the quote. A successful run writes `mee-confirmation.json`. If confirmation is pending, rerun against the same directory to check the existing submission.
