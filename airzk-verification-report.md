# AirZk verification report — artifacts, tests, and Sepolia state

Date: 2026-12-10, sealed & simulated 2026-12-11 · Sandbox: no Mac keystore, no SP1 network signer, 4 GB RAM · Commits under test: `e5e97b44eb2bae1238541cca1d557c6e3cace412` (+ additive seal test, final head `dbf12b521bfa32f0970728eba0212e1465162eea`)

This session re-verified the delivered AirZk artifacts end-to-end and staged everything of the first proof-bearing Sepolia settlement that does not require a secret. The SP1 network Groth16 seal for the staged batch was supplied by the operator; it was cryptographically verified here and accepted by the deployed registry in a read-only `eth_call`. Nothing was broadcast on-chain.

## 1. Bundle artifacts (what ships to GitHub)

| Artifact | Check | Result |
| --- | --- | --- |
| `airzk-full-part-00` + `airzk-full-part-01` | `cat` → 91,453,532 B (87.2 MiB as documented), `git bundle verify` | OK, complete history |
| rejoined `airzk-full.bundle` | standalone `git clone` | OK — HEAD `e5e97b4` on `main` and `airzk-settlement` |
| `airzk-src.bundle` (62 tracked files) | standalone clone | OK — snapshot commit `daece6d` |
| src snapshot tree vs full repo minus `vendor/` | `git archive` both, byte-level `diff -r` | **content-identical (86 files)** |

## 2. Rust workspace (`cargo test --locked --workspace`)

12/12 pass, including the four claims made in the handover report:

- `mini_evm::tests::call_store_and_return_proof_rejects_tampering`
- `inference::tests::transcript_stark_rejects_tampering`
- `settlement::tests::batch_guest_verifies_receipt_and_binds_chain_and_registry`
- `ethereum::tests::changed_calldata_is_rejected` + `paymaster_fields_are_whitelisted_and_signing_is_last`

`cargo build --release --locked` was already up to date (0.09 s), so the prebuilt `target/release/airzk` binary corresponds exactly to `e5e97b4`.

## 3. Adapter proof paths exercised through the real CLI

Script: `verify-tools/cli_adapter_exercise.sh` — **10/10 pass**

| Path | prove | verify valid | verify tampered |
| --- | --- | --- | --- |
| Mini-EVM (`call-store-return.mevm`, 19 steps) | 60,557 B | accepted | **rejected** |
| AirLLM RPO transcript (`inference-transcript.json`) | 20,343 B, commitment `0x52afc7c1…` | accepted | **rejected** |
| Native `fibonacci.zkasm --steps 42` | 20,634 B | accepted | — (fixture also verified) |

Tamper probe: middle proof byte XOR 1, exactly as the terminal's soundness probe does.

## 4. Terminal test suites (Next.js app, `AIRZK_BIN` = real Rust CLI)

- `test-core.ts`: **all pass** — keccak/sha256 vectors, Merkle, GCD 33/33 AIR, gasless intent, winterfell+stwo prove/verify/tamper, gnark wrap 32 B, batch 16,385 steps → prove 1,813 ms / verify 1.9 ms / 27,066 B (matches the recorded baseline), malformed programs rejected.
- `test-api.ts`: **all 39 pass** — boot session, program registry (save/load/run/prove/delete + counters), proof.verify + tamper, bench, gasless submit/status (SIMULATED-labeled, honest), EVM intent pipeline, ledger, mesh snapshot, `adapter.evm` and `adapter.airllm` real AIR-STARK receipts with verification + tamper rejection, MCP tool list and calls, records persistence, error paths.

## 5. MEE relayer (`npm test`, Node 24)

3/3 pass — quote binds calldata + operation hash + staging gas tank; receipt requires the quoted operation and a confirmed transaction; canonical confirmation rejects missing event/claim state/sponsor.

## 6. Sepolia read-only preflight (no signer; script: `verify-tools/sepolia_preflight.py`)

**6/6 pass** against `https://ethereum-sepolia-rpc.publicnode.com`:

| Check | Result |
| --- | --- |
| chain id | 11155111 |
| registry `0x20BdAaFB…31284f` bytecode | 1,902 B, codehash `0x08a768813f025b17…` recorded |
| pinned `programVKey()` | `0x00c00078c3e1d7c9…` == `artifact.json` |
| `verifier()` → `0x0edea65c…13216`, `VERSION()` | v6.1.0, 6,728 B code |
| attestation events | **0** BatchAttested / **0** ClaimAttested across blocks 11,809,361–12,309,360 (recent-window tail scan) |
| `attested(0x0b93722e…70db2d9)` | false — the claim is unattested |

## 7. Batch digest re-derivation (the strongest signer-free check)

Script: `verify-tools/rederive_digest.py` — **triple match on `0x0b93722e…70db2d9`**

1. Pure-Python reconstruction of `native_claim` (keccak of `"AirZk/Winterfell/Goldilocks/v1" ‖ keccak(source) ‖ steps ‖ outputs`) == receipt `claim_id` (`0x0a6b1f85…4ff90`).
2. Pure-Python reconstruction of the registry digest — `keccak256(abi.encode(keccak256("AirZk/AttestedVerifier/v1"), 11155111, registry, claims))` incl. the `0x80` dynamic-array offset word — == expected digest.
3. The **real SP1 settlement guest** (bundled ELF, `airzk-gnark execute`, light execution, guest output cross-checked against the witness) emitted the same digest.

Chain of custody for the verification key also closed: guest ELF sha256 `ca96235e…20107` == `artifact.json`; `airzk-gnark key` derived from that ELF == `artifact.json` == on-chain pinned `programVKey()`.

## 8. SP1 network seal — cryptographic verification

The operator-supplied seal (`seal.json`, 356 B, `4388a21c` version prefix) was verified with the official `sp1_verifier` crate:

| Check | Result |
| --- | --- |
| digest field == batch digest `0x0b93722e…70db2d9` | OK |
| vkey field == pinned `0x00c00078…6082` | OK |
| length 356 B, prefix `4388a21c` | OK |
| `Groth16Verifier::verify(seal, public_values=digest, vkey, GROTH16_VK_BYTES)` | **PASS** |

Harness: `verify-tools/seal_verify.rs`, now also committed as `integrations/gnark/host/tests/seal_verify.rs` (`AIRZK_SEAL_JSON=… cargo test --offline --release --test seal_verify`); re-confirmed green on the final head `dbf12b5` (1/1, 0.31 s).

## 9. On-chain simulation and settlement rehearsal (read-only, no signer)

- `verify-tools/settlement_rehearsal.py` — **5/5 pass**: `airzk batch` digest re-check on the staged claims; `airzk calldata` builds the SimpleAccount.execute wrapper; an independent Python rebuild of the inner `attest(claims, seal)` calldata proves the exact seal bytes are embedded; then **`eth_call attest(claims, seal)` against the deployed registry `0x20Bd…31284f` returned `0x`** — the on-chain SP1Groth16Verifier accepts this seal at today's pinned vkey. State confirmed unchanged after the simulation.
- `eth_estimateGas(attest)` = 363,465 gas (< 0.00002 ETH at current Sepolia base fee).
- `batch.json` (chain / registry / claims / digest / proof=seal / program_vkey / calldata) was assembled and validated live through the official `prepare-mee` path against Sepolia — **PASS**.
- Conclusion: the settlement is **broadcast-ready**. The only remaining input is the deployer keystore signature.

## 10. What remains (Mac only, one secret: the keystore password)

Recommended direct path — permissionless `attest()`, no MEE, no SP1 network request, no `NETWORK_PRIVATE_KEY`:

~~~sh
pip install eth-account
cd airzk-sepolia-run
python3 settle.py --keystore /path/to/airzk_deployer_v3 --broadcast
~~~

`settle.py` re-runs every preflight (chain, registry code, pinned vkey, unattested claim, balance, gas estimate) before sending, prompts for the password via getpass (never an argument), requires an interactive `yes`, waits for the receipt, and confirms the `BatchAttested`/`ClaimAttested` events plus `attested(claim) == true`. Re-running after a pending send is safe.

Fallback sponsored route (only if the deployer holds zero ETH): `scripts/sepolia-network-mee.sh ./airzk-sepolia-run` — with `batch.json` already present it skips wrap/prove entirely, so the SP1 network signer is no longer needed on any path.

Honest limits of this session: no transaction was broadcast (keystore stays on the Mac; its password was never present in this sandbox), and the prover mesh remains simulated by design until a real mesh exists. EVM/AirLLM receipts remain DATA-INTEGRITY (AIR lifting is v0.2).
