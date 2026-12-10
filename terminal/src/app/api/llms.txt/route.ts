import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  const text = `# AirZk — zkvm.host
# STARK zkVM for Gasless Ethereum — v0.1.0
# Local terminal proofs and sponsorship simulations

## Endpoints
- POST /api/actions   { action, args }  → { data } | { error }   (primary API)
- GET  /api/mesh/stream                                  (SSE telemetry)
- GET  /api/mcp                                          (MCP tool manifest)
- POST /api/mcp        { tool, args }   → { data }
- GET  /api/health

## Actions (POST /api/actions)
- boot.session            { themeId, speed }        — server self-test boot (GCD 48,18 via winterfell, measured)
- program.run             { src | name }            — assemble + execute .zkasm (inline source or registry name), return trace
- program.prove           { src | name, backend?, label? } — prove (winterfell|stwo), persist receipt
- program.save            { name?, src }            — validate (assemble · halt · 33/33 AIR) + persist a custom .zkasm program
- program.list            {}                        — builtin + operator-saved programs
- program.load            { name }                  — fetch program source
- program.delete          { name }                  — remove a saved program
- program.bench           {}                        — measured benchmarks (prove/verify ms, sizes)
- proof.verify            { receiptId, tamper? }    — verify receipt; tamper:true = soundness probe
- proof.list              { limit? }                — recent receipts
- proof.detail            { id }                    — full proof bytes (hex)
- gasless.submit          { receiptId? }            — simulate sponsored ERC-4337 submission and record it locally
- gasless.status          {}                        — paymaster treasury, settlements
- intent.submit           { a, b }                  — simulate an EVM swap and sponsorship
- adapter.evm             { bytecode? }              — prove the bounded Mini-EVM execution
- adapter.airllm          { modelId?, weights?, prompt?, routingTable? } — prove the RPO transcript commitment
- adapter.cairo / adapter.jolt                       — declared-compute bindings
- ledger.list             { limit? }                — Zero-Trust Claim Ledger
- air.constraints / air.columns                     — the 33 AIR constraints / 13 columns
- mesh.snapshot           {}                        — 12-prover mesh + backends
- status.cluster          {}                        — aggregated cluster status
- records.list/create/replace { collection: 'airzk_settings', ... } — settings persistence

## MCP tools
- airzk_status, airzk_prove, airzk_run_program, airzk_programs, airzk_save_program,
  airzk_verify, airzk_submit_gasless, airzk_ledger, airzk_bench, airzk_intent, airzk_evm, airzk_airllm

## ISA v0.1.0 (ADD SUB MUL JZ JNZ HALT, registers r0..r3, labels, .init boundary directive)
## Field: Mersenne31 (p = 2^31 - 1) · 13 trace columns · 33 AIR constraints · degree ≤ 2
## Custom programs: save via program.save or the 'run new' / 'run upload' editor, then 'run <name>' / 'prove <name>'.
`;
  return new NextResponse(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
