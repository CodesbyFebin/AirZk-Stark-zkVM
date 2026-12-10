## What this changes

<!-- One paragraph. Link the issue if there is one. -->

## Why

<!-- The problem this solves. -->

## Verification

<!-- Paste the commands you ran and their result. -->

- [ ] `cargo test --locked --workspace`
- [ ] `npm run test:core` and `npm run test:api` in `terminal/`
- [ ] `forge test --root contracts` (if contracts changed)
- [ ] `npm test --prefix integrations/mee` (if the relayer changed)

## Soundness impact

<!--
Does this change the AIR, the guest program, the verifier, or the settlement path?
If the guest ELF changes, its program_vkey changes, and a registry must be redeployed
with the new key — say so here.
-->
None.

## Checklist

- [ ] No secrets, keys, or keystores in the diff
- [ ] Docs updated if behaviour changed
- [ ] I have read CONTRIBUTING.md
