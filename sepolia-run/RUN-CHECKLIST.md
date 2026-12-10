# AirZk Sepolia settlement

From the archive root, run `scripts/finalize-settlement.sh` for a read-only preflight. It validates the staged seal, reconstructs the registry calldata, checks the pinned program key, and calls the deployed registry.

For a direct Sepolia transaction, run `scripts/finalize-settlement.sh --broadcast` on the Mac with the `airzk_deployer_v3` Foundry account. The command asks for confirmation, checks the pending nonce and current claim state, and uses a 400,000 gas limit, 2 gwei cap, and 1 gwei tip. The hash is recorded before polling. Use `scripts/finalize-settlement.sh --confirm` to resume from the saved hash or add a transaction hash as an argument. The helper updates the evidence only after finding both exact registry events and verifying the claim state at the canonical inclusion block.

For sponsored submission see the MEE workflow in the root README. Submit either route for the first claim event. A sponsored replay after a direct settlement can emit the batch event without a new claim event.
