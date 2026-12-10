# extras/ — standalone artifacts, not part of the build

Single-file React/HTML artifacts kept for reference. Use [the packaged web exports](../web-exports/README.md) to run the marketing site and boot terminal. Nothing here is imported by
`terminal/` or built by `cargo`; the working stack is the tree above. All React
files below typecheck cleanly with `tsc --noEmit` (jsx: react-jsx), resolved
against `terminal/node_modules` (react, lucide-react).

## boot-terminal/

- `App.tsx` + `index.css` — the full CRT boot-sequence terminal: scenes
  (boot / cli+mesh / prooflab / halt), 9 boot themes, prover mesh map,
  archive, hex view, gold-phosphor restyle. This is the artifact from the
  "Airzk Boot Sequence Terminal" upgrade pass (Unicode restored, CSS syntax
  repaired, ASCII banner cleaned).
- `zkk.tsx` + `zk.css` — the compact single-component variant of the same
  terminal (boot / cli / halt scenes, customize + help modals).

## marketing/

- `App.tsx` + `index.css` — the expanded marketing site artifact: 10 topic
  pages (zero-knowledge proofs, gasless ethereum, Mersenne31, AIR, FRI,
  settlement, prover mesh, Mini-EVM, AirLLM, terminal) each with what/how/deep
  sections, grouped topic tables, benchmarks, use cases and FAQs; plus docs,
  community, privacy, terms and contact pages.
- `AirZk.html` — the same marketing site as a single static HTML file
  (Tailwind via CDN, no build step). Structure-validated; one corrupted footer
  closing tag (`</uxl>`) was fixed to `</ul>` in this archive.

Note: the prover mesh in these artifacts is a presentation-layer simulation of
12 nodes; EVM/AirLLM receipts attest data integrity (AIR lifting is v0.2), and
settlement remains un-broadcast until the keystore signature step.
