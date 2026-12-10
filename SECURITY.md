# Security policy

## Reporting a vulnerability

Report privately through GitHub's [private vulnerability reporting](https://github.com/CodesbyFebin/AirZk-Stark-zkVM/security/advisories/new).
Do not open a public issue for a security problem.

Please include the component, a reproduction, and the version. Expect an
acknowledgement within a few days.

## What counts as a vulnerability here

AirZk makes specific claims. These are the ones worth attacking:

- **Soundness of the native proof.** A Winterfell proof that verifies for a
  statement the program did not execute. The AIR lives in
  `crates/airzk-core/src/stark.rs` and the VM in `vm.rs`.
- **The settlement path.** A seal that the deployed registry accepts for a claim
  the guest did not attest, or a claim recorded twice. See
  `contracts/AttestedVerifier.sol`.
- **The verifier pin.** The registry checks the verifier's runtime codehash and
  `VERIFIER_HASH()` in its constructor. A way to deploy it against a different
  verifier is in scope.
- **Secret handling.** Any path that writes a private key or keystore password
  to disk, logs, or a subprocess argument.

## Explicitly out of scope

- The **prover mesh** and **sponsorship** screens in the terminal are labelled
  simulations. Their data is generated, not measured.
- The **TypeScript reference model** (`terminal/src/lib/server/zkasm.ts`) is a
  teaching model, not a cryptographic verifier. It is not a trusted component.
- **Model correctness** for the AirLLM adapter: it proves an RPO commitment over
  a routing transcript, not that inference is correct.
- Anything requiring the deployed Sepolia contracts to be modified.

## Supported versions

The project is at 0.1.0. Security fixes land on `main`.
