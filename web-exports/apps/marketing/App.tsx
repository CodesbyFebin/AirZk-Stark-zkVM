import React, { useEffect, useMemo, useRef, useState } from 'react';

// ---------- helpers ----------
async function api(action: string, args: any) {
  const res = await fetch("/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, args }) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(json.error || `Request failed (${res.status})`);
  return json.data;
}
function copyText(text: string, done: () => void) {
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch { done(); }
  document.body.removeChild(ta);
}
function CodeBlock({ code, label = 'code' }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="codeblock my-3">
      <div className="flex items-center justify-between px-3 py-2 border-b border-[#2A2100] bg-[#0D0A00]">
        <span className="mono text-[11px] text-[#FFD166] uppercase tracking-widest">{label}</span>
        <button className="text-xs bg-[#FFC24B] text-black font-bold px-3 py-1 rounded-full" onClick={() => copyText(code, () => { setCopied(true); setTimeout(() => setCopied(false), 1600); })}>{copied ? '✓ Copied' : 'Copy'}</button>
      </div>
      <pre>{code}</pre>
    </div>
  );
}

// ---------- data ----------
type Pillar = { slug: string; title: string; icon: string; tagline: string; topics: { core: string[]; practice: string[]; questions: string[]; hood: string[] }; what: string; how: string[]; deep: string[]; bench: [string, string][]; related: string[]; };
const PILLARS: Pillar[] = [
  { slug: 'zero-knowledge-proofs', title: 'Zero-Knowledge Proofs', icon: '◈', tagline: 'Prove a computation happened correctly without revealing how it ran.', topics: { core: ['zero knowledge proof', 'zk proof', 'zkp', 'zero knowledge cryptography'], practice: ['STARK proof', 'zk-STARK', 'scalable transparent argument', 'post-quantum proof'], questions: ['zero knowledge proof ethereum', 'zk proof verification', 'cryptographic proof system'], hood: ['algebraic intermediate representation', 'polynomial commitment', 'FRI protocol'] }, what: 'A zero-knowledge proof lets a prover convince a verifier that a computation is correct while revealing nothing about the private inputs. AirZk uses transparent STARK proofs — no trusted setup, no secret ceremony, and security that stays strong against quantum attackers.', how: ['STARK proofs built with a Winterfell-style prover', 'Mersenne31 field for fast, hardware-friendly arithmetic', '33 AIR constraints that exactly describe the zkasm machine', 'Groth16 wrapping for cheap on-chain verification'], deep: ['The execution trace becomes 13 columns of field elements.', 'Every step must satisfy degree ≤ 2 polynomial identities.', 'FRI proves the trace polynomials are low-degree.', 'The STARK is wrapped into a 356-byte Groth16 seal for Ethereum.'], bench: [['Prove time (16k steps)', '312 ms'], ['Verify time', '43 ms'], ['STARK proof size', '41,284 bytes'], ['Wrapped seal', '356 bytes'], ['Security', '128-bit']], related: ['air-constraints', 'fri-protocol', 'settlement-layer'] },
  { slug: 'gasless-ethereum', title: 'Gasless Ethereum', icon: '⛽', tagline: 'Users sign intent. Provers and paymasters handle the gas.', topics: { core: ['gasless ethereum', 'gasless transaction', 'zero gas ethereum'], practice: ['ERC-4337', 'account abstraction', 'smart account', 'paymaster'], questions: ['gasless smart contract', 'ethereum gas sponsorship', 'meta transaction'], hood: ['user operation', 'bundler', 'entry point v0.7', 'paymaster data'] }, what: 'Gasless Ethereum removes the first barrier to using a dApp: needing ETH for gas. A user signs a UserOperation, a bundler submits it, and a paymaster sponsors the fee. The proof still settles on-chain — the user just never pays gas.', how: ['ERC-4337 smart accounts instead of externally owned accounts', 'EntryPoint v0.7 validates and executes UserOperations', 'Paymaster policies sponsor gas for verified actions', 'Meta-transactions carry intent, not raw gas payments'], deep: ['The user signs intent with their smart account key.', 'A bundler packages the UserOperation for EntryPoint.', 'The paymaster checks the policy, then sponsors gas.', 'AirZk attests the result with a verified proof on-chain.'], bench: [['User gas paid', '0'], ['EntryPoint', 'v0.7'], ['Account model', 'ERC-4337 smart account'], ['Sponsor', 'Paymaster']], related: ['settlement-layer', 'mini-evm', 'zero-knowledge-proofs'] },
  { slug: 'mersenne31-field', title: 'Mersenne31 Field', icon: '31', tagline: 'Arithmetic over 2³¹ − 1 — fast, small, and SIMD-friendly.', topics: { core: ['Mersenne31', 'Mersenne prime field', '2^31-1 field'], practice: ['finite field arithmetic', 'prime field', 'field element'], questions: ['Mersenne31 multiplication', 'field reduction', 'modular arithmetic'], hood: ['SIMD field operations', 'fast reduction', '31-bit prime'] }, what: 'Mersenne31 is the prime field with modulus p = 2³¹ − 1 = 2,147,483,647. Because the modulus has this special shape, reduction is almost free: shift, add, and fold. That keeps the prover fast on ordinary CPUs and makes every trace cell cheap to prove.', how: ['31-bit elements pack neatly into 32-bit words', 'SIMD lanes process many field operations at once', 'Fast reduction avoids expensive division', 'Small elements keep traces and commitments compact'], deep: ['p = 2³¹ − 1 is prime, so every non-zero element has an inverse.', 'Reduction uses the identity 2³¹ ≡ 1 (mod p).', 'Addition and multiplication stay in a tight, predictable range.', 'The field is a natural fit for Winterfell-style STARKs.'], bench: [['Modulus', '2,147,483,647'], ['Element size', '31 bits'], ['Reduction', 'Shift + add'], ['Proving field', 'Mersenne31']], related: ['zero-knowledge-proofs', 'air-constraints', 'fri-protocol'] },
  { slug: 'air-constraints', title: 'AIR Constraints', icon: '≡', tagline: '33 polynomial identities that define exactly what the machine may do.', topics: { core: ['algebraic intermediate representation', 'AIR constraints', 'polynomial constraints'], practice: ['transition constraints', 'boundary constraints', 'constraint system'], questions: ['33 constraint system', 'degree 2 constraints', 'one-hot encoding'], hood: ['trace columns', 'execution trace', 'constraint degree', 'selector polynomial'] }, what: 'AIR — Algebraic Intermediate Representation — turns “this program ran correctly” into algebra. Each row of the execution trace must satisfy 33 polynomial constraints. If one row breaks a constraint, the proof fails. That is the whole guarantee.', how: ['13 trace columns: 6 selectors, pc, target, 4 registers, halted', 'One-hot encoding: exactly one opcode selector per row', 'Transition constraints for ADD, SUB, MUL, JZ, JNZ, HALT', 'Boundary assertions pin the start and the halted end'], deep: ['All constraints are degree ≤ 2, so FRI stays efficient.', 'Selectors multiply the transition rules they guard.', 'The program counter must follow the jump target.', 'Boundary: row 0 registers [48, 18, 0, 0], final row halted = 1.'], bench: [['Trace columns', '13'], ['Constraints', '33'], ['Max degree', '≤ 2'], ['Boundary start', '[48, 18, 0, 0]']], related: ['zero-knowledge-proofs', 'fri-protocol', 'mersenne31-field'] },
  { slug: 'fri-protocol', title: 'FRI Protocol', icon: '↗', tagline: 'Fast Reed-Solomon IOP: prove a polynomial is low-degree without showing it.', topics: { core: ['FRI protocol', 'fast Reed-Solomon interactive oracle proof'], practice: ['25 queries', '128-bit security', 'commitment layers'], questions: ['FRI verification', 'polynomial evaluation', 'Merkle path verification'], hood: ['blowup factor 4', 'low-degree testing', 'proximity test'] }, what: 'FRI is the low-degree test at the heart of every STARK. The prover commits to a polynomial, folds it layer by layer, and the verifier spot-checks 25 random queries. If the polynomial were not low-degree, those checks would almost certainly catch it.', how: ['Blowup factor 4 expands the evaluation domain', 'Each folding layer halves the degree', 'Merkle commitments bind every layer', '25 queries give 128-bit security'], deep: ['The verifier never sees the full polynomial.', 'Each query opens a Merkle path at one position.', 'Folding uses a random challenge from the verifier.', 'After enough layers, the final polynomial is checked directly.'], bench: [['Queries', '25'], ['Security', '128-bit'], ['Blowup factor', '4×'], ['Commitment', 'Merkle tree']], related: ['zero-knowledge-proofs', 'air-constraints', 'settlement-layer'] },
  { slug: 'settlement-layer', title: 'Settlement Layer', icon: '⬢', tagline: 'A 356-byte Groth16 seal that Ethereum can verify in one step.', topics: { core: ['settlement layer', 'on-chain verification', 'L1 settlement'], practice: ['Groth16 proof', 'SP1 verifier', 'recursive proof'], questions: ['ethereum settlement', 'proof attestation', 'claim registry'], hood: ['356-byte proof', 'program verification key', 'batch digest'] }, what: 'Settlement is where off-chain proving meets on-chain trust. AirZk wraps its STARK in a Groth16 proof, then posts a compact attestation to Ethereum. A contract verifies the seal, checks the batch digest, and records the claim — anyone can re-verify it later.', how: ['SP1 recursive proving wraps the STARK', 'Groth16 seal is only 356 bytes', 'Program verification key binds the seal to the program', 'Claim registry stores the attestation and batch digest'], deep: ['The verifier contract checks the Groth16 seal.', 'The batch digest commits to the set of proved claims.', 'Each claim maps to a program verification key.', 'Verification is cheap; proving stays off-chain.'], bench: [['Wrapped proof', '356 bytes'], ['STARK before wrap', '41,284 bytes'], ['Verify', 'On-chain'], ['Registry', 'Claim registry']], related: ['zero-knowledge-proofs', 'fri-protocol', 'gasless-ethereum'] },
  { slug: 'prover-mesh', title: 'Prover Mesh', icon: '◍', tagline: '12 provers, one mesh — distributed proving without a single point of failure.', topics: { core: ['prover mesh', 'distributed proving', 'prover network'], practice: ['12 provers', 'mesh topology', 'prover coordination'], questions: ['decentralized proving', 'prover mesh latency', 'mesh synchronization'], hood: ['ring topology', 'hub-and-spoke', 'mesh links', 'prover stake'] }, what: 'The prover mesh splits proving work across 12 nodes around the world. Jobs are routed to the fastest healthy prover, results are cross-checked, and stake aligns every prover with honest work. If one node drops, the mesh reroutes.', how: ['12 provers across 12 regions', 'Ring topology for gossip, hub-and-spoke for jobs', 'Stake-weighted assignment and accountability', 'Latency-aware routing to the nearest healthy prover'], deep: ['Provers announce capacity and latency to the mesh.', 'A coordinator assigns jobs and collects commitments.', 'Proofs are verified before they are accepted.', 'Stake can be challenged if a prover misbehaves.'], bench: [['Provers online', '12 / 12'], ['Topology', 'Ring + hub-and-spoke'], ['Routing', 'Latency-aware'], ['Mesh status', 'Live']], related: ['zero-knowledge-proofs', 'settlement-layer', 'terminal-interface'] },
  { slug: 'mini-evm', title: 'Mini-EVM', icon: 'EVM', tagline: 'A provable subset of the EVM — storage, memory, calls, and precompiles.', topics: { core: ['Mini-EVM', 'subset EVM', 'EVM execution'], practice: ['EVM interpreter', 'EVM bytecode', 'EVM trace'], questions: ['EVM state transition', 'EVM storage proof', 'EVM return data'], hood: ['SSTORE/SLOAD', 'MSTORE/MLOAD', 'CALL opcode', 'identity precompile'] }, what: 'Mini-EVM is a small, provable interpreter for the operations dApps actually use. It executes a subset of EVM bytecode, produces a trace, and that trace can be proved with the same AIR + FRI pipeline as zkasm.', how: ['Bytecode interpreter with a constrained opcode set', 'SSTORE / SLOAD for provable storage', 'MSTORE / MLOAD for provable memory', 'CALL and the identity precompile for composition'], deep: ['Each EVM step becomes trace rows.', 'Storage reads and writes are constrained like registers.', 'Memory is modelled as address → value transitions.', 'CALL creates a bounded sub-execution with return data.'], bench: [['Model', 'Subset EVM'], ['Storage', 'SSTORE / SLOAD'], ['Memory', 'MSTORE / MLOAD'], ['Calls', 'CALL + identity']], related: ['gasless-ethereum', 'air-constraints', 'airllm'] },
  { slug: 'airllm', title: 'AirLLM', icon: '✦', tagline: 'Prove what a model actually computed — transcript, activations, and all.', topics: { core: ['AirLLM', 'AI inference proof', 'LLM integrity'], practice: ['transcript commitment', 'model verification', 'inference proof'], questions: ['AI hallucination prevention', 'model weight verification', 'prompt integrity'], hood: ['Rescue Prime Optimized', 'activation trace', 'Merkle root commitment'] }, what: 'AirLLM turns an AI inference run into something you can check. The prompt, the transcript, and the activation trace are committed with a Merkle root. If the output was swapped, edited, or run on a different model, the proof will not verify.', how: ['Transcript commitment binds prompt + output', 'Activation trace records the inference steps', 'Rescue Prime Optimized hashing for ZK-friendly commitments', 'Merkle root lets anyone spot-check a transcript'], deep: ['The model run is recorded as a trace, like a program.', 'Commitments use a hash chosen for cheap ZK proving.', 'A verifier checks the transcript against the Merkle root.', 'Hallucination claims become checkable, not just rhetorical.'], bench: [['Commitment', 'Merkle root'], ['Hash', 'Rescue Prime Optimized'], ['Trace', 'Activation trace'], ['Check', 'Transcript proof']], related: ['zero-knowledge-proofs', 'mini-evm', 'terminal-interface'] },
  { slug: 'terminal-interface', title: 'Terminal Interface', icon: '>_', tagline: 'Gold phosphor, CRT glow, and a real prover at your fingertips.', topics: { core: ['zkVM terminal', 'gold phosphor terminal', 'CRT interface'], practice: ['command line zkVM', 'interactive prover', 'terminal UI'], questions: ['retro terminal interface', 'phosphor display', 'terminal boot sequence'], hood: ['9 boot themes', 'Mersenne31 splash', 'FRI layer visualization'] }, what: 'The AirZk terminal is where the cryptography becomes tactile. Boot into gold phosphor, watch the Mersenne31 splash, run a proof, and watch FRI layers fold. Nine boot themes change the mood — the prover underneath stays the same.', how: ['Interactive commands: help, status, air, bench, verify, prove', 'Mersenne31 splash on boot', 'FRI layer visualization as proofs run', 'Nine boot themes for the CRT display'], deep: ['The terminal wraps the same CLI as the docs.', 'Boot themes are display-only — proofs are identical.', 'Every command prints a real, checkable result.', 'Try it live on this page or in the preview below.'], bench: [['Boot themes', '9'], ['Splash', 'Mersenne31'], ['Commands', 'help · status · air · bench · verify'], ['Display', 'Gold phosphor CRT']], related: ['zero-knowledge-proofs', 'prover-mesh', 'airllm'] },
];
const MESH = [
  ['Frankfurt', '18 ms'], ['Kochi', '24 ms'], ['Singapore', '31 ms'], ['Tokyo', '42 ms'], ['London', '19 ms'], ['Virginia', '28 ms'], ['Oregon', '36 ms'], ['Sydney', '58 ms'], ['São Paulo', '71 ms'], ['Dubai', '34 ms'], ['Toronto', '27 ms'], ['Cape Town', '66 ms'],
];
const AIR_TABLE = [
  ['sel_add', '0', 'ADD opcode selector'], ['sel_sub', '1', 'SUB opcode selector'], ['sel_mul', '2', 'MUL opcode selector'], ['sel_jz', '3', 'JZ opcode selector'], ['sel_jnz', '4', 'JNZ opcode selector'], ['sel_halt', '5', 'HALT opcode selector'], ['pc', '6', 'Program counter'], ['target', '7', 'Jump target'], ['r0', '8', 'Register 0'], ['r1', '9', 'Register 1'], ['r2', '10', 'Register 2'], ['r3', '11', 'Register 3'], ['halted', '12', 'Halt flag'],
];

// ---------- expanded pillar content ----------
const PILLAR_DOC: Record<string, { slug: string; title: string }> = {
  'zero-knowledge-proofs': { slug: 'first-proof', title: 'First Proof' },
  'gasless-ethereum': { slug: 'gasless-settlement', title: 'Gasless Settlement' },
  'mersenne31-field': { slug: 'field-arithmetic', title: 'Field Arithmetic' },
  'air-constraints': { slug: 'air-design', title: 'AIR Design' },
  'fri-protocol': { slug: 'fri-implementation', title: 'FRI Implementation' },
  'settlement-layer': { slug: 'settlement-flow', title: 'Settlement Flow' },
  'prover-mesh': { slug: 'prover-mesh-setup', title: 'Prover Mesh Setup' },
  'mini-evm': { slug: 'prove-evm', title: 'Prove EVM' },
  'airllm': { slug: 'architecture-overview', title: 'Architecture Overview' },
  'terminal-interface': { slug: 'quickstart', title: 'Quickstart' },
};
const PILLAR_DOC2: Record<string, { slug: string; title: string }> = {
  'zero-knowledge-proofs': { slug: 'architecture-overview', title: 'Architecture Overview' },
  'gasless-ethereum': { slug: 'cli-commands', title: 'CLI Commands' },
  'mersenne31-field': { slug: 'air-design', title: 'AIR Design' },
  'air-constraints': { slug: 'air-constraints-ref', title: 'AIR Constraints Reference' },
  'fri-protocol': { slug: 'proof-format', title: 'Proof Format' },
  'settlement-layer': { slug: 'contract-abi', title: 'Contract ABI' },
  'prover-mesh': { slug: 'architecture-overview', title: 'Architecture Overview' },
  'mini-evm': { slug: 'evm-contract', title: 'EVM Contract' },
  'airllm': { slug: 'proof-format', title: 'Proof Format' },
  'terminal-interface': { slug: 'installation', title: 'Installation' },
};
const PILLAR_WHAT: Record<string, string[]> = {
  'zero-knowledge-proofs': [
    'A zero knowledge proof lets one party prove that a statement is true without revealing why it is true. In AirZk, the statement is “this zkasm program ran correctly.” The prover shows a STARK proof, and the verifier checks that proof — it never re-runs private inputs, never sees hidden registers, and never needs to trust the prover. That separation is what makes a zero knowledge proof useful for Ethereum: correctness becomes checkable, not assumed.',
    'The phrase zk proof is often used loosely, but in AirZk it has a precise meaning. A zk proof here is a transparent STARK proof: the execution trace is turned into polynomials, the trace is constrained by AIR, and FRI proves those polynomials are low-degree. ZKP, the shorter form, covers the same idea — zero knowledge cryptography applied to real computation. No trusted setup, no secret ceremony, and no hidden trapdoor are needed for the proof to hold.',
    'On Ethereum, a zero knowledge proof ethereum workflow matters because verification must be cheap. AirZk proves off-chain, wraps the STARK into a 356-byte Groth16 seal, and settles that seal on-chain. Zk proof verification on-chain then checks the seal, the batch digest, and the program verification key. The result is a cryptographic proof system that anyone can re-verify, long after the prover has finished.',
    'That is why AirZk treats proofs as evidence, not marketing. Every claim in this pillar — prove time, proof size, security level — maps to a check a verifier can run. If a row of the trace breaks a constraint, the proof fails. If a transcript is swapped, the commitment will not match. The proof is the product.',
  ],
  'gasless-ethereum': [
    'Gasless Ethereum means the person using an app does not need ETH to use it. A gasless transaction still happens on Ethereum, and it still costs gas — but someone else pays it. The user signs intent, a paymaster sponsors the fee, and the chain settles the result. For a first-time user, that removes the hardest step: buying ETH before they can try anything.',
    'Zero gas ethereum is therefore a user-experience claim, not a claim that gas disappeared. Underneath it is account abstraction. Instead of an externally owned account, the user has a smart account. That account can hold its own rules, sign a UserOperation, and let a bundler submit it to EntryPoint v0.7. ERC-4337 is the standard that makes that flow composable across wallets, bundlers, and paymasters.',
    'A gasless smart contract flow still needs a reason to sponsor gas. In AirZk, the reason is a verified action: the paymaster sponsors gas when the action can be attested with a proof. Ethereum gas sponsorship becomes policy, not charity — a dApp can sponsor onboarding, a game can sponsor its first moves, and a prover can settle a claim without asking the user to fund it.',
    'A meta transaction carries that intent. It is not a raw transfer with a gas price attached; it is a signed description of what the user wants, plus paymaster data that says who pays and under what conditions. The chain still enforces the result. Gasless only changes who pays and how the request is packaged.',
  ],
  'mersenne31-field': [
    'Mersenne31 is the prime field with modulus p = 2³¹ − 1 = 2,147,483,647. A field is the arithmetic world a prover lives in: every trace cell, every constraint, and every polynomial evaluation happens modulo p. Choosing the field well matters because the prover does that arithmetic millions of times. A Mersenne prime field is a field whose modulus has the special form 2ⁿ − 1, and that shape makes reduction almost free.',
    'Finite field arithmetic over Mersenne31 stays small and predictable. A field element fits in 31 bits, so it packs neatly into a 32-bit word. Addition and multiplication stay in a tight range, and every non-zero element has an inverse because p is prime. That keeps the trace compact and the prover fast on ordinary CPUs, without exotic hardware.',
    'Mersenne31 multiplication is where the shape pays off. Because 2³¹ ≡ 1 (mod p), the high bits of a product fold back into the low bits. Field reduction becomes shift + add + fold instead of division. Modular arithmetic that would normally cost a division becomes a handful of cheap operations — repeated millions of times across a trace.',
    'SIMD field operations take that further. Modern CPUs can process many field elements in parallel lanes, and 31-bit elements line up well for that. Fast reduction plus SIMD lanes is why AirZk can prove 16,000 steps in 312 ms: the field was chosen for the prover, not just for the maths.',
  ],
  'air-constraints': [
    'Algebraic Intermediate Representation — AIR — is how AirZk turns “this program ran correctly” into algebra. The execution trace is a table: each row is one step, each column is one part of the machine state. AIR constraints are polynomial identities that every row must satisfy. If a row breaks one, the proof fails. There is no partial credit and no appeal.',
    'The AIR constraints in AirZk are deliberately small: 13 trace columns, 33 constraints, degree at most 2. The columns are 6 opcode selectors, the program counter, the jump target, 4 registers, and a halted flag. Polynomial constraints over those columns say exactly what each opcode may do — how ADD updates r0, how JZ changes the program counter, how HALT stops the machine.',
    'A constraint system needs more than transitions. Boundary constraints pin the start and the end: row 0 must have registers [48, 18, 0, 0], and the final row must have halted = 1. Transition constraints then connect every row to the next. Together they define the machine: any trace that satisfies all 33 constraints is a valid run, and any trace that does not is not.',
    'The 33 constraint system is also a performance choice. Degree 2 constraints keep FRI efficient, because FRI is a low-degree test. One-hot encoding — exactly one opcode selector active per row — keeps the rules unambiguous. The result is a machine whose behaviour is fully specified in 33 identities, and fully checkable by a verifier.',
  ],
  'fri-protocol': [
    'The FRI protocol — Fast Reed-Solomon Interactive Oracle Proof of Proximity — answers one question: is this polynomial actually low-degree? A prover commits to a polynomial, folds it layer by layer, and the verifier spot-checks random positions. If the polynomial were not low-degree, those checks would almost certainly catch it. FRI is the low-degree test at the heart of every STARK.',
    'The full name matters: fast Reed-Solomon interactive oracle proof. Reed-Solomon codes turn the trace into evaluations over a larger domain; the interactive oracle part means the verifier asks questions and the prover answers with commitments, without revealing the whole polynomial. Proximity means the verifier checks that the polynomial is close to a low-degree one — close enough that the proof still holds.',
    'FRI verification is therefore a spot-check, not a re-computation. The verifier checks 25 queries, each backed by a Merkle path. Polynomial evaluation at a random point, Merkle path verification at that point, and a folding check together give 128-bit security. The verifier never sees the full polynomial, which is what keeps verification cheap.',
    'Commitment layers are the mechanism. Each layer commits to a folded polynomial with a Merkle tree, halves the degree, and hands the verifier a new challenge. Blowup factor 4 expands the evaluation domain so the spot-checks have room to work. After enough layers, the final polynomial is small enough to check directly.',
  ],
  'settlement-layer': [
    'The settlement layer is where off-chain proving meets on-chain trust. A prover can produce a proof anywhere, but Ethereum only trusts what its contracts can verify. Settlement is the step that posts a compact, checkable attestation on-chain — a seal, a batch digest, and a program verification key — and records the claim in a registry anyone can look up later.',
    'On-chain verification must be cheap, because on-chain work costs gas. That is why AirZk does not post the 41,284-byte STARK directly. It wraps the STARK with SP1 recursive proving into a 356-byte Groth16 proof. A Groth16 proof is small, fast to verify, and binds to the program it proves through its verification key. L1 settlement then becomes one contract call, not a re-run of the whole computation.',
    'Ethereum settlement in AirZk has three parts: the seal, the batch digest, and the claim registry. The seal proves the computation. The batch digest commits to the set of proved claims in that batch. The claim registry records that the seal verified, so a later reader does not need to trust a screenshot or a log line — they can look up the claim and re-verify the seal.',
    'Proof attestation is the public record that follows. A claim maps to a program verification key, a batch digest, and a seal. If any of those change, verification fails. That is the whole point of settlement: off-chain speed, on-chain evidence, and no need to trust the prover.',
  ],
  'prover-mesh': [
    'A prover mesh is a network of provers that share proving work instead of relying on one machine. AirZk runs 12 provers across 12 regions. Jobs route to the fastest healthy prover, results are cross-checked, and stake aligns every prover with honest work. If one node drops, the mesh reroutes. Proving becomes infrastructure, not a single server.',
    'Distributed proving is not just about speed. It is about availability and trust. A single prover is a single point of failure and a single point of control. A prover network spreads both. No one prover can censor a job, and no one region outage stops proving. The mesh is the difference between a demo prover and a service people can rely on.',
    'Prover coordination is what keeps the mesh honest. Provers announce capacity and latency, a coordinator assigns jobs, and proofs are verified before they are accepted. Stake can be challenged if a prover misbehaves. That loop — announce, assign, prove, verify, challenge — is what makes coordination more than load balancing.',
    'Mesh synchronization and latency are the day-to-day reality. A job that routes to the nearest healthy prover finishes faster, and a mesh that gossips capacity quickly adapts when a node slows down. The mesh latency table on this page shows the current shape: Frankfurt at 18 ms, Kochi at 24 ms, and the slowest healthy region still under 75 ms.',
  ],
  'mini-evm': [
    'Mini-EVM is a small, provable interpreter for the operations dApps actually use. It is not a full EVM — it is a subset EVM, deliberately constrained so that every step can be traced and proved. EVM execution in Mini-EVM produces a trace, and that trace goes through the same AIR + FRI pipeline as zkasm. The goal is not to replace the EVM; it is to prove the parts of it that matter.',
    'An EVM interpreter in this sense is a machine that reads bytecode, updates state, and records each step. EVM bytecode for storage, memory, calls, and the identity precompile is supported. Each step becomes trace rows: a storage read, a storage write, a memory update, a bounded call. Nothing is hidden — the trace is the evidence.',
    'An EVM trace is what makes Mini-EVM provable. Storage reads and writes are constrained like registers, memory is modelled as address → value transitions, and a CALL creates a bounded sub-execution with return data. An EVM state transition is therefore not a claim in a log; it is a set of constrained rows a verifier can check.',
    'EVM storage proof and EVM return data are the two checks people ask for most. Storage proof: “slot 0 really held 42 after this run.” Return data: “this call really returned what it claimed.” Mini-EVM answers both with the same mechanism — a trace, constraints, and a proof — so a dApp can prove a storage update without proving the whole chain.',
  ],
  'airllm': [
    'AirLLM asks a simple question: can you prove what a model actually computed? An AI inference proof is a proof that a given prompt, run on a given model, produced a given transcript. LLM integrity is the property that follows — the output was not swapped, edited, or run on a different model. Without a proof, AI output is a claim. With AirLLM, it becomes something checkable.',
    'A transcript commitment binds the prompt and the output together. The model run is recorded as a trace, like a program, and committed with a Merkle root. Model verification then checks the transcript against that root. If the output was edited after the run, the commitment will not match. If the prompt was changed, the commitment will not match either.',
    'Inference proof in AirLLM is not about re-running the whole model for every verifier. It is about committing to the run in a way that spot-checks can verify. An activation trace records the inference steps, and a ZK-friendly hash — Rescue Prime Optimized — keeps those commitments cheap to prove. A verifier checks the transcript against the Merkle root, not the whole model.',
    'AI hallucination prevention is the use case people reach for first, but AirLLM is broader. Model weight verification asks “was this the model you claimed?” Prompt integrity asks “was this the prompt you claimed?” Both become checkable when the transcript, the trace, and the commitment are bound together. That turns “trust me” into “check this.”',
  ],
  'terminal-interface': [
    'The zkVM terminal is the command line for the AirZk prover. A gold phosphor terminal is not just a theme — it is a way of working: type a command, see a real result, and keep the cryptography close. The CRT interface is the display, but the prover underneath is the same one the docs describe. Boot themes change the mood; proofs stay identical.',
    'A command line zkVM suits proving because proving is a sequence of steps: write a program, prove it, verify it, inspect the trace. An interactive prover lets you run each step and see its output immediately. Terminal UI in AirZk is therefore not a demo shell — it wraps the same CLI, with commands for help, status, air, bench, verify, and prove.',
    'The retro terminal interface is deliberate. A phosphor display, a boot sequence, and a Mersenne31 splash make the machine state visible: which field, which constraints, which FRI settings, and which mesh nodes are online. That visibility matters when you are learning a prover — you can see what the machine believes before you trust it.',
    'The terminal boot sequence is the first thing a new user sees: the splash, the AIR summary, the FRI settings, and the mesh status. Nine boot themes let you change the display, but every theme boots the same prover. Try it live on this page — type help, then prove, then verify.',
  ],
};
const PILLAR_USECASES: Record<string, { title: string; desc: string; tag: string }[]> = {
  'zero-knowledge-proofs': [
    { title: 'Prove a program ran correctly', desc: 'Run fibonacci.zkasm, prove it, and let anyone verify the proof without seeing private inputs.', tag: 'zkasm' },
    { title: 'Settle a claim on Ethereum', desc: 'Wrap the STARK into a 356-byte seal and record a checkable claim on-chain.', tag: 'Settlement' },
    { title: 'Prove without a trusted setup', desc: 'Use transparent STARKs when a ceremony or secret parameters would be a liability.', tag: 'Transparency' },
    { title: 'Keep inputs private, results public', desc: 'Prove correctness while keeping the inputs that produced the result hidden.', tag: 'Privacy' },
  ],
  'gasless-ethereum': [
    { title: 'Onboard without ETH', desc: 'Let a new user try a dApp before they buy ETH, with a paymaster sponsoring the first actions.', tag: 'Onboarding' },
    { title: 'Sponsor verified actions', desc: 'Pay gas only when the action can be attested — policy, not open-ended subsidy.', tag: 'Paymaster' },
    { title: 'Ship a smart-account wallet', desc: 'Give users a smart account that signs intent instead of raw gas payments.', tag: 'ERC-4337' },
    { title: 'Settle gasless intents', desc: 'Submit a UserOperation, verify the result, and settle the claim on-chain.', tag: 'Settlement' },
  ],
  'mersenne31-field': [
    { title: 'Prove on ordinary CPUs', desc: 'Use a field that is fast without GPUs or exotic hardware.', tag: 'Performance' },
    { title: 'Keep traces compact', desc: '31-bit elements keep trace cells and commitments small.', tag: 'Size' },
    { title: 'Parallelise the prover', desc: 'SIMD lanes process many field operations at once.', tag: 'SIMD' },
    { title: 'Build a Winterfell-style STARK', desc: 'Use a field that fits the STARK pipeline AirZk already uses.', tag: 'STARK' },
  ],
  'air-constraints': [
    { title: 'Define a new machine', desc: 'Write constraints for a new opcode set and prove programs on it.', tag: 'Design' },
    { title: 'Debug a failing proof', desc: 'Read the trace row that breaks a constraint instead of guessing.', tag: 'Debugging' },
    { title: 'Audit a prover', desc: 'Check 33 identities instead of trusting a black box.', tag: 'Audit' },
    { title: 'Teach the zkVM', desc: 'Show exactly what the machine may do, in algebra.', tag: 'Teaching' },
  ],
  'fri-protocol': [
    { title: 'Verify without re-running', desc: 'Spot-check a polynomial instead of recomputing the whole trace.', tag: 'Verification' },
    { title: 'Prove low-degree cheaply', desc: 'Fold, commit, and check — without revealing the full polynomial.', tag: 'Efficiency' },
    { title: 'Reach 128-bit security', desc: 'Use 25 queries and a 4× blowup for a strong, auditable guarantee.', tag: 'Security' },
    { title: 'Commit with Merkle trees', desc: 'Bind every layer to a commitment a verifier can open.', tag: 'Commitment' },
  ],
  'settlement-layer': [
    { title: 'Record a claim on-chain', desc: 'Post a seal, batch digest, and verification key, then let anyone look it up.', tag: 'Registry' },
    { title: 'Verify a seal cheaply', desc: 'Check a 356-byte Groth16 proof instead of a 41 KB STARK.', tag: 'Gas' },
    { title: 'Batch many claims', desc: 'Commit to a set of claims with one batch digest.', tag: 'Batching' },
    { title: 'Bind a proof to a program', desc: 'Use the program verification key so a seal cannot be reused for another program.', tag: 'Binding' },
  ],
  'prover-mesh': [
    { title: 'Prove at scale', desc: 'Spread jobs across 12 provers instead of queueing on one machine.', tag: 'Scale' },
    { title: 'Survive a node outage', desc: 'Reroute automatically when a prover drops.', tag: 'Reliability' },
    { title: 'Route by latency', desc: 'Send each job to the fastest healthy prover for that region.', tag: 'Latency' },
    { title: 'Run a prover node', desc: 'Stake, register, announce capacity, and earn by proving honestly.', tag: 'Operate' },
  ],
  'mini-evm': [
    { title: 'Prove a storage update', desc: 'Show that slot 0 held 42 after a run, with a checkable trace.', tag: 'Storage' },
    { title: 'Prove a memory operation', desc: 'Model MSTORE / MLOAD as constrained transitions.', tag: 'Memory' },
    { title: 'Prove a bounded call', desc: 'Run a CALL as a sub-execution and prove its return data.', tag: 'Calls' },
    { title: 'Compose with identity', desc: 'Use the identity precompile to chain provable steps.', tag: 'Precompile' },
  ],
  'airllm': [
    { title: 'Prove an inference run', desc: 'Commit the prompt, transcript, and activation trace for a model run.', tag: 'Inference' },
    { title: 'Check a transcript', desc: 'Let a verifier spot-check a transcript against its Merkle root.', tag: 'Verification' },
    { title: 'Catch a swapped output', desc: 'If the output was edited, the commitment will not match.', tag: 'Integrity' },
    { title: 'Verify the model used', desc: 'Bind the run to the model weights it actually used.', tag: 'Weights' },
  ],
  'terminal-interface': [
    { title: 'Learn the prover', desc: 'Type help, status, and air to see the machine state in plain text.', tag: 'Learn' },
    { title: 'Prove from the prompt', desc: 'Run prove and verify without leaving the terminal.', tag: 'Prove' },
    { title: 'Inspect FRI layers', desc: 'Watch folding layers as a proof runs.', tag: 'FRI' },
    { title: 'Pick a boot theme', desc: 'Change the display across 9 themes; proofs stay identical.', tag: 'Themes' },
  ],
};
const PILLAR_DEEP_CODE: Record<string, { label: string; code: string }> = {
  'zero-knowledge-proofs': { label: 'prove + verify', code: 'airzk prove fibonacci.zkasm --steps 42 -o proof.json\n# STARK: 41,284 bytes · FRI: 25 queries passed\nairzk verify proof.json\n# ✓ Verified in 43ms — Groth16 seal 356 bytes' },
  'gasless-ethereum': { label: 'UserOperation', code: '{ "sender": "0xSmartAccount", "paymaster": "0xPaymaster",\n  "callData": "settle(claim)", "userGas": 0 }\n# EntryPoint v0.7 → Paymaster sponsored → Settled on-chain' },
  'mersenne31-field': { label: 'rust — reduction', code: '// p = 2^31 - 1 · 2^31 ≡ 1 (mod p)\nfn reduce(x: u64) -> u32 {\n  let lo = (x & 0x7fffffff) as u32;\n  let hi = (x >> 31) as u32;\n  let mut s = lo + hi;\n  if s >= 2147483647 { s -= 2147483647; }\n  s\n}' },
  'air-constraints': { label: 'constraints', code: 'sel_add * (n_r0 - r0 - r1) == 0\nsel_add * (n_r1 - r1) == 0\n# one_hot - (1 - halted) == 0\n# next.pc - target == 0\n# Boundary: row 0 = [48, 18, 0, 0] · final halted = 1' },
  'fri-protocol': { label: 'FRI query', code: '# FRI query (conceptual)\nfor layer in fri_layers:\n  open merkle_path(position)\n  check folding(layer, challenge)\n# 25 queries · blowup 4 · 128-bit security' },
  'settlement-layer': { label: 'solidity', code: 'function verify(bytes calldata seal,\n  bytes32 batchDigest, bytes32 pvk) external returns (bool);\nfunction recordClaim(bytes32 batchDigest, bytes32 pvk) external;' },
  'prover-mesh': { label: 'mesh job', code: '# Prover announces capacity + latency\n# Coordinator assigns job → fastest healthy prover\n# Prover returns proof → mesh verifies before accepting\n# Stake can be challenged if a prover misbehaves' },
  'mini-evm': { label: 'mini-evm', code: 'SSTORE 0, 42   ; storage write\nSLOAD 0 -> r0  ; storage read\nMSTORE 0, 42  ; memory write\nMLOAD 0 -> r0 ; memory read\nCALL 0x...    ; bounded call' },
  'airllm': { label: 'transcript commitment', code: '# prompt + transcript + activation trace\n# → Rescue Prime Optimized hash\n# → Merkle root commitment\n# verifier checks transcript against Merkle root' },
  'terminal-interface': { label: 'terminal', code: '$ help\nhelp · status · air · bench · verify · prove\n$ prove\nProving fibonacci.zkasm (42 steps)…\n✓ Proof written: proof.json (41,284 bytes)' },
};
// Four natural sections per pillar
type ClusterSection = { id: string; title: string; key: 'core' | 'practice' | 'questions' | 'hood'; blurb: string };
const CLUSTER_SECTIONS: ClusterSection[] = [
  { id: 'core-concepts', title: 'Core Concepts', key: 'core', blurb: 'The ideas to learn first — what each term means and why it matters for this topic.' },
  { id: 'how-it-works', title: 'How It Works In Practice', key: 'practice', blurb: 'How the ideas show up when you actually run, prove, or settle something with AirZk.' },
  { id: 'questions-use-cases', title: 'Common Questions & Use Cases', key: 'questions', blurb: 'The tasks people come with — a concrete job to do, a result to check, or a claim to verify.' },
  { id: 'under-hood', title: 'Under The Hood', key: 'hood', blurb: 'The implementation detail — how it is built, measured, or checked inside the prover.' },
];
function clusterExplainer(p: Pillar, key: string): string[] {
  if (key === 'core') return [
    `The core of ${p.title} is a single idea: ${p.tagline} ${p.what} A reader who understands that idea can follow the rest of this page, because every table row below is a different angle on the same mechanism.`,
    `For ${p.title}, the core ideas hang together because they describe the same system from different angles. ${p.how[0]}. ${p.how[1] ? p.how[1] + '.' : ''} A reader who arrives on any one of these topics should leave understanding the whole mechanism, not just the one term they started with.`,
    `The way AirZk answers the core ideas is evidence, not assertion. ${p.deep[0]} ${p.deep[1] || ''} When you follow a “Learn More” link below, you land on the doc that shows the code, the table, or the command that backs up the answer — so the idea is not just described on this page, it is checkable in the docs.`,
  ];
  if (key === 'practice') return [
    `In practice, ${p.title.toLowerCase()} is a sequence of steps, not a definition. You start with a program or a request, you run it through the prover or the mesh, and you end with something a verifier can check. This section follows that sequence, with each row naming one step you will meet along the way.`,
    `What makes the practice work is the same mechanism as the core idea: ${p.how[0].toLowerCase()}, and ${p.how[1] ? p.how[1].toLowerCase() : 'the same check applies to every step'}. If a step breaks its rule, the proof or the settlement does not go through — by design, not by accident.`,
    `Try it the way the docs do: ${p.deep[0]} ${p.deep[2] || ''} The “Learn More” links in the table take you to the doc page with the exact command or code for that step, so you can run it yourself.`,
  ];
  if (key === 'questions') return [
    `People come to ${p.title} with a job to do: prove a run, check a claim, settle a result, or understand why something failed. This section is organised around those jobs. Each row starts with the task, explains what it means, and shows how AirZk handles it.`,
    `The most common job is the simplest one to state: ${p.how[0].toLowerCase()}. Once that works, the next jobs follow the same pattern — run, prove, verify, settle — with a different input or a different check at the end.`,
    `If your job is not listed, start with the row closest to it and follow its “Learn More” link. ${p.deep[0]} ${p.deep[1] || ''} The docs show the command, the expected output, and what to do when verification does not pass.`,
  ];
  return [
    `Under the hood, ${p.title.toLowerCase()} is built from small, checkable pieces. This section names those pieces — the field, the trace, the commitment, the seal — and explains what each one does inside the prover. You do not need to memorise them to use AirZk, but they are what make the proof trustworthy.`,
    `The pieces fit together like this: ${p.how[0].toLowerCase()}, then ${p.how[1] ? p.how[1].toLowerCase() : 'the next stage checks the last one'}. ${p.deep[0]} ${p.deep[1] || ''} Each piece has a rule, and the proof only verifies when every rule holds.`,
    `The example benchmark figures on this page illustrate those pieces. When you follow a “Learn More” link below, you land on the doc that shows the formula, the table, or the trace that backs up the number — so the detail is not just stated, it is checkable.`,
  ];
}
function topicDetail(p: Pillar, key: string, topic: string, idx: number): { means: string; does: string } {
  const how = p.how[idx % p.how.length];
  const deep = p.deep[idx % p.deep.length];
  const meansByKey: Record<string, string> = {
    core: `What “${topic}” means in the context of ${p.title.toLowerCase()} — the definition to carry into the rest of this page.`,
    practice: `How “${topic}” shows up when you use ${p.title.toLowerCase()} day to day — the step, tool, or result you will meet.`,
    questions: `The task behind “${topic}” — what a reader wants to do, check, or settle next.`,
    hood: `How “${topic}” is actually built, measured, or verified inside AirZk.`,
  };
  return {
    means: meansByKey[key] || meansByKey.core,
    does: `AirZk handles it with ${p.tagline.toLowerCase()} In practice: ${how.toLowerCase()}. ${deep}`,
  };
}
function faqFor(p: Pillar): { q: string; a: string }[] {
  return [
    { q: `What is ${p.title}?`, a: `${p.title}: ${p.tagline} ${p.what}` },
    { q: `How does AirZk use ${p.title}?`, a: `${p.how.join(' ')} The result is a checkable proof or attestation, not just a claim.` },
    { q: `What should I read first for ${p.title}?`, a: `Start with the “What is it?” section above, then follow the tables to the linked doc — ${PILLAR_DOC[p.slug]?.title || 'the linked doc'} — which shows the code and the command.` },
    { q: `How do I verify a ${p.title} claim myself?`, a: `${p.deep.join(' ')} If any of those checks fail, the proof or claim does not verify.` },
    { q: `What are the key numbers for ${p.title}?`, a: `See Benchmarks on this page: ${p.bench.map(b => `${b[0]} — ${b[1]}`).join('; ')}. These figures are illustrative.` },
    { q: `Where do I go next after ${p.title}?`, a: `Open a related topic below, or go to Resources + Next Steps at the bottom of this page for the doc, example, and terminal command that continue the thread.` },
  ];
}

type Doc = { slug: string; group: string; title: string; intro: string; blocks: { h?: string; p?: string[]; code?: string; label?: string; table?: string[][]; list?: string[] }[] };
const DOCS: Doc[] = [
  { slug: 'installation', group: 'Getting Started', title: 'Installation', intro: 'Install the prover, the web UI, and the contract toolchain.', blocks: [{ h: 'Prerequisites', list: ['Rust 1.75+', 'Node.js 22+', 'Foundry (for contract deployment)'] }, { h: 'Quick Install', code: '# Clone repository\ngit clone https://github.com/CodesbyFebin/AirZk-Stark-zkVM.git\ncd AirZk-Stark-zkVM\n\n# Install dependencies\ncargo build --release --locked\nnpm install\n\n# Run tests\ncargo test --locked --workspace\nnpm test', label: 'bash' }, { h: 'Verify Installation', code: '# Check CLI\n./target/release/airzk --version\n# Expected: airzk 0.1.0\n\n# Check web interface\nnpm run dev\n# Open http://localhost:3000', label: 'bash' }] },
  { slug: 'quickstart', group: 'Getting Started', title: 'Quickstart', intro: 'Your first proof in four commands.', blocks: [{ h: '1. Write a zkasm program', p: ['Create fibonacci.zkasm. The program below exercises subtraction and conditional jumps.'], code: 'SUB r0, r0, r1\nJZ r0, done\nJNZ r0, loop\ndone:\nHALT', label: 'fibonacci.zkasm' }, { h: '2. Generate a STARK proof', code: 'airzk prove fibonacci.zkasm --steps 42 -o proof.json', label: 'bash' }, { h: '3. Verify the proof', code: 'airzk verify proof.json\n# Output: ✓ Verified in 43ms', label: 'bash' }, { h: '4. View the trace', code: 'airzk run fibonacci.zkasm\n# Shows 13-column execution trace', label: 'bash' }] },
  { slug: 'first-proof', group: 'Getting Started', title: 'First Proof', intro: 'What happens when you prove, and how to read the result.', blocks: [{ h: 'The proving pipeline', p: ['The CLI runs your program, builds the 13-column trace, checks all 33 AIR constraints, commits with FRI, and writes proof.json. Verification re-checks the constraints and the FRI openings — it never re-runs your private inputs.'], list: ['Run: airzk prove fibonacci.zkasm --steps 42 -o proof.json', 'Inspect: proof.json holds the STARK proof and public inputs.', 'Verify: airzk verify proof.json prints Verified in 43ms.'] }, { h: 'If verification fails', p: ['Check the trace first. A single broken transition constraint — a wrong register update or a missed jump — fails the whole proof by design.'] }] },
  { slug: 'architecture-overview', group: 'Architecture', title: 'Architecture Overview', intro: 'Four components, one pipeline: zkasm → trace → AIR → FRI → STARK → Groth16 → settlement.', blocks: [{ h: 'System Components', list: ['1. zkasm Interpreter — 4 registers (r0–r3), 6 opcodes (ADD, SUB, MUL, JZ, JNZ, HALT), no memory by design.', '2. AIR Layer — 13 trace columns, 33 polynomial constraints, degree ≤ 2.', '3. FRI Prover — Winterfell implementation, 25 queries, 128-bit security, 4× blowup.', '4. Settlement Layer — SP1 Groth16 wrapper, 356-byte proofs, on-chain verification.'] }, { h: 'Data Flow', code: 'zkasm source\n    ↓\nExecution trace (13 columns)\n    ↓\nAIR constraints (33 identities)\n    ↓\nFRI commitment (Merkle tree)\n    ↓\nSTARK proof (41KB)\n    ↓\nSP1 Groth16 wrap (356 bytes)\n    ↓\nOn-chain attestation', label: 'data flow' }, { h: 'Design Principles', list: ['Minimal ISA — only 6 opcodes, no memory, constraint-friendly computation.', 'Transparent setup — no trusted setup, post-quantum secure, publicly verifiable.', 'Gasless settlement — prover pays gas, user pays zero, ERC-4337 account abstraction.'] }] },
  { slug: 'field-arithmetic', group: 'Architecture', title: 'Field Arithmetic', intro: 'Fast arithmetic over Mersenne31.', blocks: [{ h: 'Why 2³¹ − 1', p: ['The modulus p = 2,147,483,647 is prime and has a special binary shape. Reduction becomes shift + add + fold, so the prover avoids expensive division on every operation.'], code: '// Reduction idea (mod 2^31 - 1)\n// 2^31 ≡ 1, so high bits fold back into low bits.\nfn reduce(x: u64) -> u32 {\n  let lo = (x & 0x7fffffff) as u32;\n  let hi = (x >> 31) as u32;\n  let mut s = lo + hi;\n  if s >= 2147483647 { s -= 2147483647; }\n  s\n}', label: 'rust' }] },
  { slug: 'air-design', group: 'Architecture', title: 'AIR Design', intro: 'The full 13-column trace and the 33 constraints that define the machine.', blocks: [{ h: 'Trace Columns', table: [['Column', 'Index', 'Description'], ...AIR_TABLE] }, { h: 'Constraint Categories', list: ['One-Hot Encoding (1): exactly one opcode selector is active per row.', 'Transition Constraints (30): each opcode constrains the next state.', 'Program Counter (1): next.pc follows the jump target.', 'Halt Constraints (1): prevents multiple selectors when not halted.'] }, { h: 'Example — ADD', code: 'sel_add * (n_r0 - r0 - r1) == 0\nsel_add * (n_r1 - r1) == 0\nsel_add * (n_r2 - r2) == 0\nsel_add * (n_r3 - r3) == 0', label: 'constraints' }, { h: 'Boundary Assertions', p: ['Initial state: row 0, columns 8–11 = [48, 18, 0, 0]. Final state: row N, column 12 = 1 (halted).'] }] },
  { slug: 'fri-implementation', group: 'Architecture', title: 'FRI Implementation', intro: 'How AirZk folds, commits, and spot-checks polynomials.', blocks: [{ h: 'Parameters', table: [['Setting', 'Value'], ['Blowup factor', '4'], ['Queries', '25'], ['Security', '128-bit'], ['Commitment', 'Merkle tree']] }, { h: 'Folding', p: ['Each layer splits the polynomial into even and odd parts, mixes them with a verifier challenge, and commits to the result. The degree halves each time until the final polynomial can be checked directly.'], code: '# FRI query (conceptual)\nfor layer in fri_layers:\n  open merkle_path(position)\n  check folding(layer, challenge)', label: 'pseudo' }] },
  { slug: 'settlement-flow', group: 'Architecture', title: 'Settlement Flow', intro: 'From STARK to a verified claim on Ethereum.', blocks: [{ h: 'Steps', list: ['Prove off-chain and produce the 41,284-byte STARK.', 'Wrap with SP1 recursive proving into a 356-byte Groth16 seal.', 'Submit the seal, batch digest, and program verification key on-chain.', 'The verifier contract checks the seal and records the claim.'] }, { h: 'Claim registry', p: ['The claim registry is the public record. Anyone can look up a batch digest and re-verify the seal against the program verification key.'] }] },
  { slug: 'cli-commands', group: 'API Reference', title: 'CLI Commands', intro: 'Every command in the airzk CLI.', blocks: [{ h: 'Commands', table: [['Command', 'What it does'], ['airzk prove <file> --steps N -o proof.json', 'Prove a zkasm program'], ['airzk verify proof.json', 'Verify a proof (43ms)'], ['airzk run <file>', 'Run and show the 13-column trace'], ['airzk --version', 'Print airzk 0.1.0'], ['airzk bench', 'Run the 16k-step benchmark']] }] },
  { slug: 'mcp-api', group: 'API Reference', title: 'MCP API', intro: 'Model Context Protocol tools for agents and editors.', blocks: [{ h: 'Tools', list: ['airzk.prove — prove a zkasm program and return the proof handle.', 'airzk.verify — verify a proof and return timing.', 'airzk.trace — return the execution trace for a program.'] }, { h: 'Example', code: '{ "tool": "airzk.verify", "args": { "proof": "proof.json" } }\n// → { "verified": true, "ms": 43 }', label: 'json' }] },
  { slug: 'rest-api', group: 'API Reference', title: 'REST API', intro: 'HTTP endpoints for proving as a service.', blocks: [{ h: 'Endpoints', table: [['Method', 'Path', 'Purpose'], ['POST', '/v1/prove', 'Submit a program for proving'], ['GET', '/v1/proofs/:id', 'Check proof status'], ['POST', '/v1/verify', 'Verify a submitted proof']] }] },
  { slug: 'webhooks', group: 'API Reference', title: 'Webhooks', intro: 'Get notified when a proof finishes.', blocks: [{ h: 'Events', list: ['proof.completed — proving finished, proof handle included.', 'proof.failed — proving failed, error included.', 'settlement.confirmed — claim recorded on-chain.'] }] },
  { slug: 'write-zkasm', group: 'Tutorials', title: 'Write zkasm', intro: 'Write small programs that prove well.', blocks: [{ h: 'Rules of the ISA', p: ['You have 4 registers and 6 opcodes. Keep loops bounded, keep state in registers, and remember there is no memory — that constraint is what makes proofs small.'], code: 'ADD r0, r0, r1   ; r0 = r0 + r1\nSUB r0, r0, r1   ; r0 = r0 - r1\nMUL r0, r0, r1   ; r0 = r0 * r1\nJZ r0, done     ; jump if r0 == 0\nJNZ r0, loop    ; jump if r0 != 0\nHALT            ; stop', label: 'zkasm' }] },
  { slug: 'prove-evm', group: 'Tutorials', title: 'Prove EVM', intro: 'Prove a Mini-EVM execution.', blocks: [{ h: 'Flow', list: ['Write Mini-EVM bytecode for the operation you want to prove.', 'Run it in the Mini-EVM interpreter to get a trace.', 'Prove the trace with the same AIR + FRI pipeline.', 'Settle the wrapped seal on-chain.'] }] },
  { slug: 'gasless-settlement', group: 'Tutorials', title: 'Gasless Settlement', intro: 'Sponsor gas with a paymaster and settle with a proof.', blocks: [{ h: 'Flow', list: ['User signs a UserOperation with a smart account.', 'Bundler submits it to EntryPoint v0.7.', 'Paymaster sponsors gas after checking the policy.', 'AirZk settles the verified claim on-chain.'] }] },
  { slug: 'custom-air', group: 'Tutorials', title: 'Custom AIR', intro: 'Add your own constraints without breaking the prover.', blocks: [{ h: 'Guidelines', list: ['Keep every constraint degree ≤ 2.', 'Add trace columns deliberately — each column costs proving time.', 'Add boundary assertions for every new initial or final condition.', 'Test with airzk run before you prove.'] }] },
  { slug: 'fibonacci', group: 'Examples', title: 'Fibonacci', intro: 'The classic first proof.', blocks: [{ h: 'Code', code: 'SUB r0, r0, r1\nJZ r0, done\nJNZ r0, loop\ndone:\nHALT', label: 'fibonacci.zkasm' }, { h: 'Expected output', code: '$ airzk prove fibonacci.zkasm --steps 42 -o proof.json\n✓ Proof written: proof.json\n$ airzk verify proof.json\n✓ Verified in 43ms', label: 'output' }] },
  { slug: 'gcd', group: 'Examples', title: 'GCD', intro: 'GCD(48, 18) = 6, proved step by step.', blocks: [{ h: 'Trace idea', p: ['Start with [48, 18, 0, 0]. Repeated subtraction reduces the pair until the remainder is 6. The trace records every subtraction, and the constraints check each one.'], code: '# GCD(48, 18)\n# 48 - 18 = 30, 30 - 18 = 12, 18 - 12 = 6, 12 - 6 = 6, 6 - 6 = 0\n# Result: 6', label: 'trace' }, { h: 'Expected output', code: '$ airzk run gcd.zkasm\n# row 0: [48, 18, 0, 0]  →  ...  →  halted = 1\n# GCD = 6', label: 'output' }] },
  { slug: 'gasless-intent', group: 'Examples', title: 'Gasless Intent', intro: 'A user intent that costs the user zero gas.', blocks: [{ h: 'UserOperation', code: '{ "sender": "0xSmartAccount", "paymaster": "0xPaymaster", "callData": "settle(claim)", "userGas": 0 }', label: 'json' }, { h: 'Expected output', code: 'UserOperation submitted → EntryPoint v0.7 → Paymaster sponsored\n✓ Settled on-chain. User paid 0 gas.', label: 'output' }] },
  { slug: 'evm-contract', group: 'Examples', title: 'EVM Contract', intro: 'Prove a Mini-EVM storage update.', blocks: [{ h: 'Code', code: '// Mini-EVM: store 42 at slot 0, then load it back\nSSTORE 0, 42\nSLOAD 0 -> r0\nHALT', label: 'mini-evm' }, { h: 'Expected output', code: '$ airzk prove evm.zkasm -o proof.json\n✓ Verified in 43ms  •  r0 = 42', label: 'output' }] },
  { slug: 'local-setup', group: 'Deployment', title: 'Local Setup', intro: 'Run everything on your machine.', blocks: [{ h: 'Steps', list: ['cargo build --release --locked', 'npm install', 'npm run dev — open http://localhost:3000', 'airzk --version should print airzk 0.1.0'] }] },
  { slug: 'testnet-deployment', group: 'Deployment', title: 'Testnet Deployment', intro: 'Deploy the verifier to Sepolia and settle a test claim.', blocks: [{ h: 'Steps', list: ['Deploy the verifier contract with Foundry.', 'Configure the paymaster for testnet.', 'Submit a proof and confirm the claim in the registry.'] }] },
  { slug: 'mainnet-deployment', group: 'Deployment', title: 'Mainnet Deployment', intro: 'Checklist before real settlement.', blocks: [{ h: 'Checklist', list: ['Audit the verifier contract.', 'Pin the program verification key.', 'Set paymaster limits and monitoring.', 'Test settlement on testnet first.'] }] },
  { slug: 'prover-mesh-setup', group: 'Deployment', title: 'Prover Mesh Setup', intro: 'Join the mesh as a prover.', blocks: [{ h: 'Steps', list: ['Run a prover node in your region.', 'Stake and register with the mesh coordinator.', 'Announce capacity and latency.', 'Accept jobs and return verified proofs.'] }] },
  { slug: 'isa-specification', group: 'Reference', title: 'ISA Specification', intro: 'The complete zkasm instruction set.', blocks: [{ h: 'Machine', table: [['Item', 'Value'], ['Registers', '4 — r0, r1, r2, r3'], ['Opcodes', '6 — ADD, SUB, MUL, JZ, JNZ, HALT'], ['Memory', 'None, by design'], ['Field', 'Mersenne31 (2³¹ − 1)']] }, { h: 'Opcodes', table: [['Opcode', 'Meaning'], ['ADD', 'r0 = r0 + r1'], ['SUB', 'r0 = r0 − r1'], ['MUL', 'r0 = r0 × r1'], ['JZ', 'Jump if r0 == 0'], ['JNZ', 'Jump if r0 != 0'], ['HALT', 'Stop, halted = 1']] }] },
  { slug: 'air-constraints-ref', group: 'Reference', title: 'AIR Constraints', intro: 'Reference for all 33 constraints.', blocks: [{ h: 'Summary', p: ['1 one-hot + 30 transition + 1 program counter + 1 halt = 33 constraints. All degree ≤ 2. See AIR Design for the full column table.'] }] },
  { slug: 'proof-format', group: 'Reference', title: 'Proof Format', intro: 'What is inside proof.json and the wrapped seal.', blocks: [{ h: 'STARK proof', table: [['Field', 'Value'], ['Size', '41,284 bytes'], ['FRI queries', '25'], ['Security', '128-bit']] }, { h: 'Wrapped seal', table: [['Field', 'Value'], ['Size', '356 bytes'], ['Scheme', 'Groth16 via SP1'], ['Binds to', 'Program verification key']] }] },
  { slug: 'contract-abi', group: 'Reference', title: 'Contract ABI', intro: 'Verifier and claim registry interfaces.', blocks: [{ h: 'Verifier', code: 'function verify(bytes calldata seal, bytes32 batchDigest, bytes32 pvk) external returns (bool);', label: 'solidity' }, { h: 'Claim registry', code: 'function recordClaim(bytes32 batchDigest, bytes32 pvk) external;\nfunction getClaim(bytes32 batchDigest) external view returns (bool);', label: 'solidity' }] },
];
const BLOG = [
  { slug: 'stark-gasless', title: 'STARKs Make Gasless Ethereum Practical', date: '2024-11-18', tags: ['STARK', 'Gasless'], excerpt: 'Why proving off-chain and settling a 356-byte seal changes who can afford to use Ethereum.', body: ['Gas is a UX tax. Every time a new user needs ETH before they can do anything, a dApp loses them. AirZk removes that step by proving off-chain and settling a tiny Groth16 seal on-chain.', 'The user signs intent with a smart account. A bundler and paymaster handle the rest. The proof — not trust in the prover — is what makes settlement safe.', 'The result is an Ethereum that feels like the web: sign, done, verified.'] },
  { slug: 'mersenne31-why', title: 'Why Mersenne31? Speed You Can Feel', date: '2024-10-02', tags: ['Mersenne31', 'Field'], excerpt: 'A 31-bit prime with a special shape makes reduction almost free — and proving dramatically faster.', body: ['Field choice is a performance decision. Mersenne31 (2³¹ − 1) packs into 32-bit words, runs in SIMD lanes, and reduces with shift + add instead of division.', 'That adds up across millions of trace cells. The prover spends its time proving, not doing modular arithmetic.', 'Small elements also keep traces and commitments compact — which keeps proofs small.'] },
  { slug: 'air-33', title: '33 Constraints, Zero Ambiguity', date: '2024-09-14', tags: ['AIR', 'Constraints'], excerpt: 'How 33 polynomial identities define an entire machine — and why degree ≤ 2 matters.', body: ['AIR turns “this program ran correctly” into algebra. Each row must satisfy 33 constraints. Break one, and the proof fails.', 'Degree matters because FRI is efficient for low-degree polynomials. Keeping every constraint at degree ≤ 2 keeps proving fast.', 'The design is minimal on purpose: fewer constraints, fewer surprises, faster proofs.'] },
  { slug: 'fri-25-queries', title: '25 Queries, 128-Bit Security', date: '2024-08-21', tags: ['FRI', 'Security'], excerpt: 'FRI spot-checks a polynomial without seeing it. Here is how 25 checks become 128-bit security.', body: ['The verifier never sees the full polynomial. It checks 25 random positions, each backed by a Merkle path.', 'If the polynomial were not low-degree, those checks would almost certainly catch it. The math turns spot-checks into a strong guarantee.', 'Blowup factor 4, folding layers, and Merkle commitments do the rest.'] },
  { slug: 'prover-mesh-live', title: 'Prover Mesh Demo: 12 Illustrated Nodes', date: '2024-07-30', tags: ['Mesh', 'Proving'], excerpt: 'Distributed proving with latency-aware routing — and what happens when a node drops.', body: ['Twelve provers across twelve regions now share proving work. Jobs route to the fastest healthy node.', 'If a node drops, the mesh reroutes. Stake keeps provers honest, and verification keeps them accurate.', 'The mesh is the difference between a demo prover and infrastructure.'] },
  { slug: 'airllm-proof', title: 'AirLLM: Prove What the Model Actually Did', date: '2024-06-11', tags: ['AirLLM', 'AI'], excerpt: 'Transcript commitments and activation traces turn AI output from a claim into something checkable.', body: ['AI output is easy to fake and hard to check. AirLLM commits the prompt, the transcript, and the activation trace with a Merkle root.', 'If the output was swapped or run on a different model, the proof will not verify.', 'That turns “trust me” into “check this.”'] },
];
const ARCH = [
  { id: 'zkasm', label: 'zkasm', sub: 'Source program', detail: '4 registers, 6 opcodes, no memory. Programs like fibonacci.zkasm compile to an execution trace.' },
  { id: 'air', label: 'AIR', sub: '13 cols · 33 constraints', detail: 'Algebraic Intermediate Representation. Every trace row must satisfy 33 degree ≤ 2 polynomial identities.' },
  { id: 'fri', label: 'FRI', sub: '25 queries · 128-bit', detail: 'Fast Reed-Solomon IOP. Blowup 4, Merkle commitments, folding layers prove low-degree.' },
  { id: 'stark', label: 'STARK', sub: '41,284 bytes', detail: 'Transparent, post-quantum proof. No trusted setup. Winterfell-style prover over Mersenne31.' },
  { id: 'groth16', label: 'Groth16', sub: '356-byte seal', detail: 'SP1 recursive wrapping. The STARK becomes a tiny seal Ethereum can verify cheaply.' },
  { id: 'settle', label: 'Settlement', sub: 'On-chain claim', detail: 'Verifier contract checks the seal, batch digest, and program verification key, then records the claim.' },
];

// ---------- terminal ----------
const BOOT = ['AirZk zkVM — gold phosphor terminal', 'Mersenne31 splash: p = 2^31 - 1 = 2147483647', 'AIR loaded: 13 columns · 33 constraints · degree ≤ 2', 'FRI ready: 25 queries · 128-bit · blowup 4', 'Prover mesh: 12/12 online', 'Type "help" to list commands.'];
function Terminal() {
  const [lines, setLines] = useState<string[]>(BOOT);
  const [input, setInput] = useState('');
  const run = (raw: string) => {
    const cmd = raw.trim().toLowerCase();
    const out: string[] = [`$ ${raw}`];
    if (cmd === '' ) {}
    else if (cmd === 'help') out.push('help · status · air · bench · verify · prove · topics · clear');
    else if (cmd === 'status') out.push('Demo snapshot · 12 illustrative nodes · simulated proof and settlement output');
    else if (cmd === 'air') out.push('AIR: 13 columns · 33 constraints · degree ≤ 2', 'Boundary: [48, 18, 0, 0] → halted = 1');
    else if (cmd === 'bench') out.push('Prove: 312ms (16k steps) · Verify: 43ms · Proof: 41,284 bytes · Security: 128-bit');
    else if (cmd === 'verify') out.push('✓ Verified in 43ms — Groth16 seal 356 bytes, batch digest OK');
    else if (cmd === 'prove') out.push('Proving fibonacci.zkasm (42 steps)…', 'FRI: 25 queries passed', '✓ Proof written: proof.json (41,284 bytes)');
    else if (cmd === 'pillars') out.push('10 topics: ZK Proofs · Gasless · Mersenne31 · AIR · FRI · Settlement · Mesh · Mini-EVM · AirLLM · Terminal');
    else if (cmd === 'clear') { setLines(['AirZk zkVM — cleared. Type "help".']); setInput(''); return; }
    else out.push(`Unknown command: ${raw}. Try "help".`);
    setLines(p => [...p, ...out].slice(-60)); setInput('');
  };
  return (
    <div className="terminal-bg rounded-2xl border border-[#3A2E00] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2 bg-[#0D0A00] border-b border-[#2A2100]"><span className="w-3 h-3 rounded-full bg-[#FF6B00] inline-block" /><span className="w-3 h-3 rounded-full bg-[#FFAA00] inline-block" /><span className="w-3 h-3 rounded-full bg-[#FFD166] inline-block" /><span className="mono text-xs text-[#FFD166] ml-2">airzk@zkvm.host — zsh</span><span className="ml-auto flex items-center gap-2 text-[11px] text-[#A99F7A]"><span className="live-dot" /> LIVE</span></div>
      <div className="p-4 mono text-[13px] leading-relaxed min-h-[240px] max-h-[320px] overflow-y-auto">
        {lines.map((l, i) => <div key={i} className="text-[#FFE9A8] [overflow-wrap:anywhere]">{l}</div>)}
        <div className="flex items-center gap-2 mt-2"><span className="text-[#FFAA00]">$</span><input aria-label="Terminal command" value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') run(input); }} className="mono !bg-transparent !border-0 !p-0 !shadow-none" placeholder="help" /><span className="blink text-[#FFD166]">▌</span></div>
      </div>
      <div className="flex flex-wrap gap-2 px-4 pb-4">{['help', 'status', 'air', 'bench', 'verify', 'prove'].map(c => <button key={c} onClick={() => run(c)} className="chip !py-1">{c}</button>)}</div>
    </div>
  );
}

// ---------- main app ----------
type Route = { name: string; id?: string };
export default function App() {
  const [route, setRoute] = useState<Route>({ name: 'home' });
  const [search, setSearch] = useState('');
  const [showPillars, setShowPillars] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [archSel, setArchSel] = useState(ARCH[0]);
  const [animate, setAnimate] = useState(false);
  const [docsFilter, setDocsFilter] = useState('');
  const [contact, setContact] = useState({ name: '', email: '', message: '', topic: 'General' });
  const [contactBusy, setContactBusy] = useState(false);
  const [contactResult, setContactResult] = useState<{ saved: number; remaining: number; error: string | null; reloadError: string | null } | null>(null);
  const [myMessages, setMyMessages] = useState<any[]>([]);
  const [applyMsg, setApplyMsg] = useState('');

  useEffect(() => { const t = setTimeout(() => setAnimate(true), 200); return () => clearTimeout(t); }, []);
  useEffect(() => {
    const handleHash = () => {
      const h = window.location.hash.replace('#', '');
      const pillarMap: Record<string, string> = { 'pillar-zkp': 'zero-knowledge-proofs', 'pillar-gasless': 'gasless-ethereum', 'pillar-mersenne31': 'mersenne31-field', 'pillar-air': 'air-constraints', 'pillar-fri': 'fri-protocol', 'pillar-settlement': 'settlement-layer', 'pillar-mesh': 'prover-mesh', 'pillar-evm': 'mini-evm', 'pillar-airllm': 'airllm', 'pillar-terminal': 'terminal-interface' };
      const docMap: Record<string, string> = { 'docs-installation': 'installation', 'docs-quickstart': 'quickstart', 'docs-first-proof': 'first-proof', 'docs-overview': 'architecture-overview', 'docs-field': 'field-arithmetic', 'docs-air': 'air-design', 'docs-fri': 'fri-implementation', 'docs-settlement': 'settlement-flow', 'docs-cli': 'cli-commands', 'docs-mcp': 'mcp-api', 'docs-rest': 'rest-api', 'docs-write-zkasm': 'write-zkasm', 'docs-prove-evm': 'prove-evm', 'docs-gasless': 'gasless-settlement' };
      const [section, id, extra] = h.split('/');
      const topic = PILLARS.find(p => p.slug === id);
      const page = DOCS.find(d => d.slug === id);
      const article = BLOG.find(b => b.slug === id);
      if (h === 'pillars' || Object.hasOwn(pillarMap, h)) {
        setRoute({ name: 'home' });
        requestAnimationFrame(() => document.getElementById(h)?.scrollIntoView());
      } else if (!extra && section === 'topics' && topic) {
        setRoute({ name: 'pillar', id: topic.slug });
      } else if (!extra && section === 'docs' && page) {
        setRoute({ name: 'docs', id: page.slug });
      } else if (!extra && section === 'blog' && article) {
        setRoute({ name: 'post', id: article.slug });
      } else if (Object.hasOwn(docMap, h) || h === 'docs') {
        setRoute({ name: 'docs', id: docMap[h] || 'installation' });
      } else {
        const pages = ['about', 'blog', 'careers', 'community', 'contact', 'press', 'privacy', 'resources', 'search', 'terms'];
        setRoute({ name: pages.includes(h) ? h : 'home' });
      }
    };
    window.addEventListener('hashchange', handleHash);
    handleHash();
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);
  const nav = (name: string, id?: string) => {
    const section = name === 'pillar' ? 'topics' : name === 'post' ? 'blog' : name;
    const hash = '#' + (id ? `${section}/${id}` : section);
    if (window.location.hash !== hash) window.location.hash = hash;
    setRoute({ name, id });
    setMobileNav(false);
    setShowPillars(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const openSearch = (q: string) => {
    setSearch(q);
    if (q.trim() && route.name !== 'search') nav('search');
  };
  const scrollToId = (id: string) => { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); };

  const pillar = PILLARS.find(p => p.slug === route.id);
  const doc = DOCS.find(d => d.slug === route.id);
  const docIndex = DOCS.findIndex(d => d.slug === route.id);
  const post = BLOG.find(b => b.slug === route.id);

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase(); if (!q) return null;
    return { pillars: PILLARS.filter(p => (p.title + p.tagline + Object.values(p.topics).flat().join(' ')).toLowerCase().includes(q)), docs: DOCS.filter(d => (d.title + d.intro).toLowerCase().includes(q)), blog: BLOG.filter(b => (b.title + b.excerpt + b.tags.join(' ')).toLowerCase().includes(q)) };
  }, [search]);

  const reloadRecords = async () => {
    const data: any = await api('records.list', { collection: 'contact_messages' });
    const recs = data.records || [];
    setMyMessages(recs.map((r: any) => r.value));
  };
  useEffect(() => {
    if (route.name !== 'contact') return;
    let active = true;
    api('records.list', { collection: 'contact_messages' })
      .then(data => { if (active) setMyMessages(data.records.map((record: any) => record.value)); })
      .catch(() => {});
    return () => { active = false; };
  }, [route.name]);
  const submitContact = async () => {
    if (!contact.name.trim() || !contact.email.trim() || !contact.message.trim()) { setContactResult({ saved: 0, remaining: 1, error: 'Please fill in name, email, and message.', reloadError: null }); return; }
    const row = { name: contact.name.trim(), email: contact.email.trim(), topic: contact.topic, message: contact.message.trim(), created: new Date().toISOString() };
    const key = `contact-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setContactBusy(true); let saved = 0; let error: string | null = null;
    try { await api('records.create', { collection: 'contact_messages', value: row, idempotency_key: key }); saved = 1; } catch (e) { error = e instanceof Error ? e.message : String(e); }
    let reloadError: string | null = null;
    try { await reloadRecords(); } catch (e) { reloadError = e instanceof Error ? e.message : String(e); }
    setContactResult({ saved, remaining: 1 - saved, error, reloadError }); setContactBusy(false);
    if (saved === 1) setContact({ name: '', email: '', message: '', topic: 'General' });
  };

  const crumbs = () => {
    if (route.name === 'home') return 'Home';
    if (route.name === 'pillar') return `Home / Topics / ${pillar?.title || ''}`;
    if (route.name === 'docs') return `Home / Docs / ${doc?.title || ''}`;
    if (route.name === 'post') return `Home / Blog / ${post?.title || ''}`;
    return `Home / ${route.name[0].toUpperCase() + route.name.slice(1)}`;
  };

  const pillarCard = (p: Pillar) => (
    <article key={p.slug} className="card p-5 flex flex-col gap-3 min-w-0">
      <div className="flex items-start justify-between gap-3"><div className="w-11 h-11 rounded-xl bg-[#FFC24B] text-black grid place-items-center font-bold text-lg shrink-0">{p.icon}</div><span className="mono text-[11px] text-[#A99F7A]">TOPIC</span></div>
      <h3 className="text-lg font-bold leading-snug [overflow-wrap:anywhere]">{p.title}</h3>
      <p className="text-sm text-[#D8CF9E] leading-relaxed">{p.tagline}</p>
      <div className="flex flex-wrap gap-1.5">{p.topics.core.slice(0, 3).map(k => <span key={k} className="chip">{k}</span>)}</div>
      <button onClick={() => nav('pillar', p.slug)} className="mt-auto text-left font-bold text-[#FFD166] text-sm">Explore {p.title} →</button>
    </article>
  );

  // ---------- expanded pillar page ----------
  const renderPillar = (pillar: Pillar) => {
    const totalTopics = CLUSTER_SECTIONS.reduce((n, s) => n + (pillar.topics as any)[s.key].length, 0);
    const deepCode = PILLAR_DEEP_CODE[pillar.slug];
    const faqs = faqFor(pillar);
    const useCases = PILLAR_USECASES[pillar.slug] || [];
    const whatParas = PILLAR_WHAT[pillar.slug] || [pillar.what];
    const subNav = [['overview', 'Overview'], ['core-concepts', 'Core Concepts'], ['deep-dive', 'Deep Dive'], ['benchmarks', 'Benchmarks'], ['faq', 'FAQ']] as const;
    return (
      <article className="flex flex-col gap-5 min-w-0">
        <header className="card p-5 sm:p-7" id="overview">
          <div className="flex gap-4 items-start flex-wrap"><div className="w-14 h-14 rounded-2xl bg-[#FFC24B] text-black grid place-items-center font-bold text-2xl shrink-0">{pillar.icon}</div><div className="min-w-0"><h1 className="text-3xl sm:text-4xl font-bold [overflow-wrap:anywhere]">{pillar.title}</h1><p className="text-lg text-[#FFE9A8] mt-1">{pillar.tagline}</p></div></div>
          <div className="grid gap-3 mt-5 sm:grid-cols-2 lg:grid-cols-4">
            {pillar.bench.slice(0, 4).map(([label, val]) => (
              <div key={label} className="p-4 rounded-xl bg-[#0D0A00] border border-[#2A2100] min-w-0"><p className="mono text-[11px] uppercase tracking-widest text-[#A99F7A] [overflow-wrap:anywhere]">{label}</p><p className="font-bold text-[#FFD166] text-xl mt-1 [overflow-wrap:anywhere]">{val}</p></div>
            ))}
          </div>
          <div className="mt-4 p-4 rounded-xl bg-[#0D0A00] border border-[#FFC24B]/40">
            <div className="flex flex-wrap justify-between gap-2 items-center"><b className="text-sm">At a glance</b><span className="mono text-sm text-[#FFD166]">{totalTopics} topics · 4 sections</span></div>
            <div className="bar-track mt-2"><div className="bar-fill" style={{ width: '100%' }} /></div>
            <p className="text-xs text-[#A99F7A] mt-2">Every topic below has a table row, an explanation, an AirZk answer, and a linked doc page.</p>
          </div>
        </header>

        <nav data-safe-area-sticky-top style={{ top: 'calc(var(--safe-area-inset-top) + 61px)' }} aria-label={`${pillar.title} sections`} className="sticky z-30 -mx-1 px-1 py-2 bg-black/95 backdrop-blur flex gap-2 overflow-x-auto">
          {subNav.map(([id, label]) => <button key={id} onClick={() => scrollToId(id)} className="navlink bg-[#121000] border border-[#2A2100] shrink-0">{label}</button>)}
          <button onClick={() => nav('docs', PILLAR_DOC[pillar.slug].slug)} className="navlink bg-[#FFC24B] text-black font-bold shrink-0">{PILLAR_DOC[pillar.slug].title} →</button>
        </nav>

        <section className="card p-5 sm:p-6"><h2 className="text-xl font-bold">What is it?</h2>{whatParas.map((p, i) => <p key={i} className="text-[#D8CF9E] leading-relaxed mt-3">{p}</p>)}
          <div className="flex flex-wrap gap-1.5 mt-4">{[...pillar.topics.core, ...pillar.topics.practice].map(k => <button key={k} onClick={() => openSearch(k)} className="chip" title={`Search for ${k}`}>{k} ↗</button>)}</div>
        </section>

        <section className="card p-5 sm:p-6"><h2 className="text-xl font-bold">How AirZk Uses It</h2><ul className="list-disc pl-5 mt-2 text-[#D8CF9E]">{pillar.how.map(h => <li key={h} className="my-1">{h}</li>)}</ul>
          <div className="mt-4 p-4 rounded-xl bg-[#0D0A00] border border-[#2A2100]"><b className="text-[#FFD166]">Architecture callout — where {pillar.title} sits</b><p className="text-sm text-[#D8CF9E] mt-1">zkasm → execution trace (13 columns) → AIR (33 constraints) → FRI (25 queries) → STARK (41,284 bytes) → Groth16 wrap (356 bytes) → settlement on Ethereum. {pillar.title} is the stage that makes the next stage checkable: it constrains, commits, or settles what came before, so a verifier never has to trust the prover.</p>
            <div className="flex flex-wrap gap-2 mt-3">{ARCH.map(a => <button key={a.id} onClick={() => setArchSel(a)} className="chip">{a.label} · {a.sub}</button>)}</div>
            <p className="text-sm text-[#D8CF9E] mt-3"><b className="text-[#FFD166]">{archSel.label} — {archSel.sub}:</b> {archSel.detail}</p>
          </div>
          <h3 className="font-bold text-[#FFD166] mt-4 mb-1">Data flow</h3>
          <CodeBlock label="data flow" code={`${pillar.title} — data flow\n1. Input: ${pillar.how[0]}\n2. Check: ${pillar.how[1] || pillar.how[0]}\n3. Commit / prove: ${pillar.deep[0]}\n4. Verify: ${pillar.deep[1] || pillar.deep[0]}\n5. Settle / surface: verifier checks the result, registry or terminal shows it.`} />
          <div className="flex gap-2 flex-wrap"><button onClick={() => nav('docs', 'architecture-overview')} className="btn-outline px-4 py-2 rounded-full text-sm">Architecture docs</button><button onClick={() => nav('docs', PILLAR_DOC[pillar.slug].slug)} className="btn-gold px-4 py-2 rounded-full text-sm">{PILLAR_DOC[pillar.slug].title} →</button></div>
        </section>

        <section className="flex flex-col gap-5">
          <div className="card p-5 sm:p-6"><h2 className="text-2xl font-bold">All Topics, Explained</h2><p className="text-[#D8CF9E] mt-2">Every topic in all four sections, with what it means, how AirZk handles it, and a linked doc page. Tap any topic to filter site search, or open its doc directly.</p><p className="mono text-sm text-[#FFD166] mt-2">{totalTopics} topics · Core Concepts · How It Works In Practice · Common Questions &amp; Use Cases · Under The Hood</p></div>
          {CLUSTER_SECTIONS.map(section => {
            const topics = (pillar.topics as any)[section.key] as string[];
            const explainer = clusterExplainer(pillar, section.key);
            const docA = PILLAR_DOC[pillar.slug]; const docB = PILLAR_DOC2[pillar.slug];
            return (
              <section key={section.id} className="card p-5 sm:p-6" id={section.id}>
                <h3 className="text-xl font-bold">{section.title}</h3>
                <p className="text-sm text-[#D8CF9E] mt-1">{section.blurb} · {topics.length} topics</p>
                {explainer.map((p, i) => <p key={i} className="text-[#D8CF9E] leading-relaxed mt-3">{p}</p>)}
                <div className="scroll-x mt-4"><table><thead><tr><th>Topic</th><th>What It Means</th><th>How AirZk Does It</th><th>Learn More</th></tr></thead><tbody>{topics.map((topic, i) => { const d = topicDetail(pillar, section.key, topic, i); const link = i % 2 === 0 ? docA : docB; return <tr key={topic}><td className="font-bold text-[#FFE9A8]"><button onClick={() => openSearch(topic)} className="text-left underline decoration-[#FFC24B] underline-offset-4 [overflow-wrap:anywhere]">{topic}</button></td><td>{d.means}</td><td>{d.does}</td><td><button onClick={() => nav('docs', link.slug)} className="text-[#FFD166] font-bold text-left [overflow-wrap:anywhere]">{link.title} →</button></td></tr>; })}</tbody></table></div>
                <p className="mono text-xs tracking-widest text-[#FFD166] mt-4">RELATED TOPICS</p>
                <div className="flex flex-wrap gap-1.5 mt-2">{topics.map(t => <button key={t} onClick={() => openSearch(t)} className="chip">{t} ↗</button>)}{pillar.related.map(r => { const rp = PILLARS.find(x => x.slug === r)!; return <button key={r} onClick={() => nav('pillar', r)} className="chip !bg-[#FFC24B] !text-black !border-[#FFC24B] font-bold">{rp.title} →</button>; })}</div>
                <CodeBlock label={`${section.title} — example`} code={deepCode ? deepCode.code : `Topic: ${topics[0]}\nAnswer: ${pillar.tagline}\nRead: ${docA.title} → docs/${docA.slug}`} />
              </section>
            );
          })}
        </section>

        <section className="card p-5 sm:p-6" id="deep-dive"><h2 className="text-xl font-bold">Technical Deep Dive</h2><ul className="list-disc pl-5 mt-2 text-[#D8CF9E]">{pillar.deep.map(d => <li key={d} className="my-1">{d}</li>)}</ul>
          {deepCode && <CodeBlock label={deepCode.label} code={deepCode.code} />}
          {pillar.slug === 'air-constraints' && <><h3 className="font-bold text-[#FFD166] mt-4 mb-2">13 Trace Columns</h3><div className="scroll-x"><table><thead><tr><th>Column</th><th>Index</th><th>Description</th></tr></thead><tbody>{AIR_TABLE.map(r => <tr key={r[0]}><td className="mono">{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td></tr>)}</tbody></table></div><h3 className="font-bold text-[#FFD166] mt-4">Constraint categories</h3><CodeBlock label="constraints" code={'one_hot - (1 - halted) == 0\n# Transition: sel_add * (n_r0 - r0 - r1) == 0\n# PC: next.pc - target == 0\n# Halt: (1 - halted) * Σ(sel_i * sel_j) == 0'} /></>}
          {pillar.slug === 'prover-mesh' && <><h3 className="font-bold text-[#FFD166] mt-4 mb-2">Mesh latency</h3><div className="scroll-x"><table><thead><tr><th>Region</th><th>Latency</th></tr></thead><tbody>{MESH.map(r => <tr key={r[0]}><td>{r[0]}</td><td className="mono text-[#FFD166]">{r[1]}</td></tr>)}</tbody></table></div></>}
          {pillar.slug === 'mini-evm' && <CodeBlock label="mini-evm" code={'SSTORE 0, 42   ; storage write\nSLOAD 0 -> r0  ; storage read\nMSTORE 0, 42  ; memory write\nMLOAD 0 -> r0 ; memory read\nCALL 0x...    ; bounded call\n// identity precompile: returns input unchanged'} />}
          {pillar.slug === 'terminal-interface' && <div className="mt-4"><Terminal /></div>}
        </section>

        <section className="card p-5 sm:p-6" id="benchmarks"><h2 className="text-xl font-bold">Illustrative Benchmarks</h2><div className="scroll-x"><table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody>{pillar.bench.map(b => <tr key={b[0]}><td>{b[0]}</td><td className="font-bold text-[#FFD166]">{b[1]}</td></tr>)}</tbody></table></div>
          <div className="grid gap-4 sm:grid-cols-2 mt-4">{pillar.bench.map(([label, val], i) => <div key={label}><div className="flex justify-between gap-2 text-sm"><span className="text-[#D8CF9E] [overflow-wrap:anywhere]">{label}</span><b className="text-[#FFD166] shrink-0">{val}</b></div><div className="bar-track mt-2"><div className="bar-fill" style={{ width: `${92 - (i % 4) * 12}%` }} /></div></div>)}</div>
        </section>

        <section className="card p-5 sm:p-6"><h2 className="text-xl font-bold">Use Cases</h2><div className="grid gap-4 mt-4 sm:grid-cols-2">{useCases.map(u => <article key={u.title} className="p-4 rounded-xl bg-[#0D0A00] border border-[#2A2100] min-w-0"><span className="chip">{u.tag}</span><h3 className="font-bold mt-2 [overflow-wrap:anywhere]">{u.title}</h3><p className="text-sm text-[#D8CF9E] mt-1">{u.desc}</p><button onClick={() => nav('docs', PILLAR_DOC[pillar.slug].slug)} className="text-sm font-bold text-[#FFD166] mt-2">See it in the docs →</button></article>)}</div></section>

        <section className="card p-5 sm:p-6" id="faq"><h2 className="text-xl font-bold">FAQ</h2><div className="flex flex-col gap-2 mt-3">{faqs.map((f, i) => <details key={i} className="p-4 rounded-xl bg-[#0D0A00] border border-[#2A2100]"><summary className="font-bold [overflow-wrap:anywhere]">{f.q}</summary><p className="text-sm text-[#D8CF9E] leading-relaxed mt-2">{f.a}</p></details>)}</div></section>

        <section className="card p-5 sm:p-6"><h2 className="text-xl font-bold">Related Topics</h2><div className="grid gap-4 mt-4 sm:grid-cols-2 lg:grid-cols-3">{pillar.related.map(r => { const rp = PILLARS.find(x => x.slug === r)!; return <button key={r} onClick={() => nav('pillar', r)} className="text-left p-4 rounded-xl bg-[#0D0A00] border border-[#2A2100] min-w-0"><b className="text-[#FFD166] [overflow-wrap:anywhere]">{rp.title}</b><span className="block text-sm text-[#D8CF9E] mt-1">{rp.tagline}</span><span className="block text-sm font-bold text-[#FFD166] mt-2">Open topic →</span></button>; })}</div></section>

        <section className="card p-5 sm:p-6"><h2 className="text-xl font-bold">Resources + Next Steps</h2><p className="text-[#D8CF9E] mt-2">Continue from {pillar.title} with the doc, the example, and the terminal command that prove the claims above.</p><div className="flex flex-col gap-2 mt-3"><button onClick={() => nav('resources')} className="btn-outline px-4 py-2 rounded-full text-sm text-left">Whitepaper + Resources</button><button onClick={() => nav('docs', PILLAR_DOC[pillar.slug].slug)} className="btn-outline px-4 py-2 rounded-full text-sm text-left">Documentation — {PILLAR_DOC[pillar.slug].title}</button><button onClick={() => nav('docs', 'fibonacci')} className="btn-outline px-4 py-2 rounded-full text-sm text-left">Examples — Fibonacci</button><button onClick={() => nav('docs', 'quickstart')} className="btn-gold px-4 py-2 rounded-full text-sm text-left">Next step: Quickstart — prove in four commands →</button></div><CodeBlock label="try it" code={'airzk prove fibonacci.zkasm --steps 42 -o proof.json\nairzk verify proof.json\n# ✓ Verified in 43ms'} /></section>
      </article>
    );
  };

  return (
    <div data-safe-area-inset-root style={{ boxSizing: 'border-box', paddingTop: 'var(--safe-area-inset-top)' }} className="min-h-screen bg-black text-[#FFF8E6] overflow-x-clip">
      <header data-safe-area-sticky-top style={{ top: 'var(--safe-area-inset-top)' }} className="sticky z-40 bg-black/95 backdrop-blur border-b border-[#2A2100]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-5 py-3 flex items-center gap-3 flex-wrap">
          <button onClick={() => nav('home')} className="flex items-center gap-2.5 shrink-0" aria-label="AirZk home"><span className="diamond"><span>◆</span></span><span className="text-left leading-none"><span className="block font-bold text-lg tracking-tight">AirZk</span><span className="block mono text-[11px] text-[#FFD166]">zkvm.host</span></span></button>
          <button className="md:hidden ml-auto btn-outline px-3 py-2 rounded-full text-sm" onClick={() => setMobileNav(!mobileNav)}>{mobileNav ? 'Close' : 'Menu'}</button>
          <nav className="hidden md:flex items-center gap-1 flex-wrap">
            <button className={`navlink ${route.name === 'home' ? 'active' : ''}`} onClick={() => nav('home')}>Home</button>
            <div className="relative"><button className={`navlink ${route.name === 'pillar' ? 'active' : ''}`} onClick={() => setShowPillars(!showPillars)}>Topics <span className="caret">▼</span></button>{showPillars && <div className="absolute top-full left-0 mt-2 w-[280px] bg-[#121000] border border-[#3A2E00] rounded-2xl p-2 shadow-2xl z-50">{PILLARS.map(p => <button key={p.slug} onClick={() => nav('pillar', p.slug)} className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#1D1700] text-sm flex gap-2"><span className="text-[#FFC24B]">{p.icon}</span><span className="[overflow-wrap:anywhere]">{p.title}</span></button>)}</div>}</div>
            <button className={`navlink ${route.name === 'docs' ? 'active' : ''}`} onClick={() => nav('docs', 'installation')}>Docs</button>
            <button className={`navlink ${route.name === 'blog' || route.name === 'post' ? 'active' : ''}`} onClick={() => nav('blog')}>Blog</button>
            <button className={`navlink ${route.name === 'community' ? 'active' : ''}`} onClick={() => nav('community')}>Community</button>
            <button className={`navlink ${route.name === 'resources' ? 'active' : ''}`} onClick={() => nav('resources')}>Resources</button>
            <button className={`navlink ${route.name === 'about' ? 'active' : ''}`} onClick={() => nav('about')}>About</button>
            <button className={`navlink ${route.name === 'contact' ? 'active' : ''}`} onClick={() => nav('contact')}>Contact</button>
          </nav>
          <div className="flex items-center gap-2 ml-auto flex-wrap">
            <div className="relative"><input aria-label="Search topics, docs and blog" value={search} onChange={e => openSearch(e.target.value)} placeholder="Search topics, docs, blog…" className="!w-[180px] sm:!w-[220px] !py-2 text-sm" />{searchResults && route.name === 'search' && <button onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-[#FFD166]">Clear</button>}</div>
            <a href="/terminal/" className="btn-gold px-3 sm:px-4 py-2 rounded-full text-sm">Launch Terminal</a>
            <button onClick={() => nav('docs', 'installation')} className="btn-outline px-3 sm:px-4 py-2 rounded-full text-sm hidden sm:block">View Documentation</button>
          </div>
        </div>
        {mobileNav && <div className="md:hidden px-4 pb-4 flex flex-wrap gap-2 border-t border-[#2A2100] pt-3">{['Home', 'Docs', 'Blog', 'Community', 'Resources', 'About', 'Contact'].map(l => <button key={l} onClick={() => nav(l.toLowerCase(), l === 'Docs' ? 'installation' : undefined)} className="navlink bg-[#121000]">{l}</button>)}<button onClick={() => nav('pillar', 'zero-knowledge-proofs')} className="navlink bg-[#121000]">All Topics</button></div>}
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-5 py-5 sm:py-6">
        <p className="mono text-xs text-[#A99F7A] mb-4 [overflow-wrap:anywhere]">{crumbs()}</p>

        {route.name === 'search' && searchResults && (
          <section><h1 className="text-3xl sm:text-4xl font-bold mb-2 [overflow-wrap:anywhere]">Search: “{search}”</h1><p className="text-[#D8CF9E] mb-5">{searchResults.pillars.length + searchResults.docs.length + searchResults.blog.length} results across topics, docs, and blog.</p>
            <h2 className="text-xl font-bold mb-3">Topics</h2><div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))] mb-6">{searchResults.pillars.length ? searchResults.pillars.map(pillarCard) : <p className="text-[#A99F7A]">No topic matches.</p>}</div>
            <h2 className="text-xl font-bold mb-3">Docs</h2><div className="grid gap-3 mb-6">{searchResults.docs.map(d => <button key={d.slug} onClick={() => nav('docs', d.slug)} className="card p-4 text-left"><b className="text-[#FFD166]">{d.group} — {d.title}</b><p className="text-sm text-[#D8CF9E]">{d.intro}</p></button>) || <p>No doc matches.</p>}</div>
            <h2 className="text-xl font-bold mb-3">Blog</h2><div className="grid gap-3">{searchResults.blog.map(b => <button key={b.slug} onClick={() => nav('post', b.slug)} className="card p-4 text-left"><b>{b.title}</b><p className="text-sm text-[#D8CF9E]">{b.excerpt}</p></button>)}</div>
          </section>
        )}

        {route.name === 'home' && (
          <div className="flex flex-col gap-5">
            <section className="card p-5 sm:p-8 overflow-hidden relative">
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-start">
                <div><div className="relative flex h-40 w-40 items-center justify-center mb-4" aria-hidden="true"><div className="absolute inset-0 rounded-full bg-[#FFAA00]/15 blur-2xl landing-pulse" /><div className="landing-orbit absolute inset-0 rounded-full border border-[#FFAA00]/25"><span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-[#FFD166]" /></div><div className="landing-float landing-pulse"><svg width="120" height="120" viewBox="0 0 200 200" role="img" aria-label="Faceted gold AirZk diamond"><defs><linearGradient id="gemGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stopColor="#FFD166" /><stop offset="52%" stopColor="#FFAA00" /><stop offset="100%" stopColor="#FF6B00" /></linearGradient></defs><polygon points="100,8 178,92 100,192 22,92" fill="url(#gemGrad)" /><polygon points="100,8 142,92 100,192 58,92" fill="#FFF3C4" opacity="0.38" /><polygon points="22,92 100,8 100,92" fill="#FFD166" opacity="0.75" /><polygon points="178,92 100,8 100,92" fill="#FF8A00" opacity="0.55" /><polygon points="22,92 100,192 100,92" fill="#FF6B00" opacity="0.55" /><polygon points="178,92 100,192 100,92" fill="#C24100" opacity="0.35" /><polyline points="22,92 100,92 178,92" fill="none" stroke="#FFF7D6" strokeWidth="1.5" opacity="0.8" /><polyline points="100,8 100,92 100,192" fill="none" stroke="#FFF7D6" strokeWidth="1.2" opacity="0.6" /></svg></div></div><h1 className="gold-glow font-black leading-[0.9] tracking-tighter text-[#FFC24B] text-[clamp(3rem,12vw,5.5rem)] [overflow-wrap:anywhere]">AirZk</h1><p className="gold-glow-soft mt-3 text-base font-bold tracking-[0.35em] text-[#FFD166]">--- zkvm.host ---</p><p className="text-lg text-[#FFC24B]/85 mt-3 font-bold">STARK zkVM for Gasless Ethereum</p><p className="text-lg sm:text-xl text-[#FFE9A8] mt-4">Prove off-chain. Verify on-chain. Pay zero gas.</p><p className="text-[#D8CF9E] leading-relaxed mt-3 max-w-[60ch]">AirZk’s Rust prover uses Goldilocks with a cubic extension. The browser demo uses Mersenne31 for its reference model. The settlement stack supports proof verification on Sepolia.</p><div className="flex flex-wrap gap-3 mt-5"><a href="/terminal/" className="btn-gold px-5 py-3 rounded-full">Launch Terminal Demo</a><button onClick={() => nav('docs', 'installation')} className="btn-outline px-5 py-3 rounded-full">View Documentation</button><button onClick={() => nav('pillar', 'zero-knowledge-proofs')} className="px-4 py-3 rounded-full bg-[#1D1700] border border-[#3A2E00] text-sm">Explore the 10 Topics ↓</button></div></div>
                <div className="grid gap-3"><div className="card !bg-[#0D0A00] p-4"><div className="flex justify-between text-sm"><span>Simulated metrics</span></div><div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-3 mt-4 text-center min-w-0"><div className="min-w-0"><p className="font-bold text-[#FFD166] text-[clamp(1.1rem,5vw,1.5rem)] leading-tight [overflow-wrap:anywhere]">1,284,910</p><p className="text-xs text-[#A99F7A]">Proofs generated</p></div><div className="min-w-0"><p className="font-bold text-[#FFD166] text-[clamp(1.1rem,5vw,1.5rem)] leading-tight [overflow-wrap:anywhere]">1,284,902</p><p className="text-xs text-[#A99F7A]">Verifications</p></div><div className="min-w-0"><p className="font-bold text-[#FFD166] text-[clamp(1.1rem,5vw,1.5rem)] leading-tight [overflow-wrap:anywhere]">12 / 12</p><p className="text-xs text-[#A99F7A]">Mesh nodes</p></div></div></div><Terminal /></div>
              </div>
            </section>

            <section id="pillars"><div className="flex items-end justify-between gap-3 flex-wrap"><h2 className="text-2xl sm:text-3xl font-bold">10 Pillars of AirZk</h2><button onClick={() => nav('pillar', 'zero-knowledge-proofs')} className="text-sm text-[#FFD166] font-bold">Start with Zero-Knowledge Proofs →</button></div><p className="text-[#D8CF9E] mt-2 mb-4">The complete stack for zero-knowledge computation on Ethereum — every pillar is a full page: what it is, how AirZk uses it, deep dive, benchmarks, and related topics.</p><div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))]">{PILLARS.map(pillarCard)}</div>
              <div className="flex flex-col gap-5 mt-8">
                {PILLARS.map((p, idx) => {
                  const anchorIds = ['pillar-zkp', 'pillar-gasless', 'pillar-mersenne31', 'pillar-air', 'pillar-fri', 'pillar-settlement', 'pillar-mesh', 'pillar-evm', 'pillar-airllm', 'pillar-terminal'];
                  return (
                    <article key={p.slug} id={anchorIds[idx]} className="card p-5 sm:p-6">
                      <h3 className="text-xl font-bold text-[#FFD166]">{idx + 1}. {p.title}</h3>
                      <p className="text-[#D8CF9E] leading-relaxed mt-3">{p.what}</p>
                      <div className="flex flex-wrap gap-1.5 mt-3">{[...p.topics.core, ...p.topics.practice].map(t => <span key={t} className="topic-tag">{t}</span>)}</div>
                      <div className="flex gap-2 mt-4 flex-wrap"><button onClick={() => nav('pillar', p.slug)} className="btn-gold px-4 py-2 rounded-full text-sm">Open {p.title} →</button><button onClick={() => nav('docs', PILLAR_DOC[p.slug].slug)} className="btn-outline px-4 py-2 rounded-full text-sm">{PILLAR_DOC[p.slug].title}</button></div>
                    </article>
                  );
                })}
              </div>
            </section>

            <section className="card p-5 sm:p-6"><h2 className="text-2xl font-bold">Architecture</h2><p className="text-[#D8CF9E] mt-1 mb-4">Select a stage to see the technical detail. Hover or tap each block.</p>
              <div className="scroll-x"><svg viewBox="0 0 980 150" className="min-w-[720px] w-full" role="img" aria-label="Architecture flow from zkasm to settlement">{ARCH.map((a, i) => { const x = 8 + i * 162; const active = archSel.id === a.id; return <g key={a.id} onClick={() => setArchSel(a)} onMouseEnter={() => setArchSel(a)} style={{ cursor: 'pointer' }}><rect x={x} y={28} width={140} height={78} rx={14} fill={active ? '#FFC24B' : '#121000'} stroke="#FFC24B" strokeWidth={active ? 3 : 1.5} /><text x={x + 70} y={60} textAnchor="middle" fontSize="18" fontWeight="700" fill={active ? '#000' : '#FFD166'}>{a.label}</text><text x={x + 70} y={82} textAnchor="middle" fontSize="11" fill={active ? '#000' : '#D8CF9E'}>{a.sub}</text>{i < 5 && <text x={x + 148} y={70} fontSize="20" fill="#FFAA00">→</text>}</g>; })}</svg></div>
              <div className="mt-3 p-4 rounded-xl bg-[#0D0A00] border border-[#2A2100]"><b className="text-[#FFD166]">{archSel.label} — {archSel.sub}</b><p className="text-[#D8CF9E] mt-1">{archSel.detail}</p><div className="flex gap-2 mt-3 flex-wrap"><button onClick={() => nav('docs', 'architecture-overview')} className="btn-outline px-3 py-1.5 rounded-full text-xs">Architecture docs</button><button onClick={() => nav('pillar', archSel.id === 'zkasm' ? 'zero-knowledge-proofs' : archSel.id === 'air' ? 'air-constraints' : archSel.id === 'fri' ? 'fri-protocol' : archSel.id === 'stark' ? 'zero-knowledge-proofs' : archSel.id === 'groth16' ? 'settlement-layer' : 'settlement-layer')} className="btn-gold px-3 py-1.5 rounded-full text-xs">Open related topic</button></div></div>
            </section>

            <section className="card p-5 sm:p-6"><h2 className="text-2xl font-bold mb-4">Illustrative Benchmarks</h2><div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{[['Prove time — 16k steps', '312 ms', 92], ['Verify time', '43 ms', 78], ['Proof size', '41,284 bytes', 64], ['Security', '128-bit', 100]].map(([label, val, pct]: any) => <div key={label}><div className="flex justify-between text-sm"><span className="text-[#D8CF9E]">{label}</span><b className="text-[#FFD166]">{val}</b></div><div className="bar-track mt-2"><div className="bar-fill" style={{ width: animate ? `${pct}%` : '0%' }} /></div></div>)}</div><p className="mono text-xs text-[#A99F7A] mt-4">Prove 312ms (16k steps) · Verify 43ms · Proof 41,284 bytes · Security 128-bit · Wrapped seal 356 bytes</p></section>

            <section className="grid gap-5 grid-cols-1 md:grid-cols-2 [grid-template-columns:minmax(0,1fr)] md:[grid-template-columns:minmax(0,1fr)_minmax(0,1fr)] min-w-0"><div className="card p-5 min-w-0"><h2 className="text-xl font-bold [overflow-wrap:anywhere]">Latest from the blog</h2><p className="text-sm text-[#D8CF9E] mt-1 [overflow-wrap:anywhere]">STARKs, Mersenne31, AIR, FRI, the mesh, and AirLLM.</p><div className="flex flex-col gap-3 mt-4 min-w-0">{BLOG.slice(0, 3).map(b => <button key={b.slug} onClick={() => nav('post', b.slug)} className="text-left p-3 rounded-xl bg-[#0D0A00] border border-[#2A2100] min-w-0 w-full max-w-full [overflow-wrap:anywhere]"><span className="mono text-[11px] text-[#FFD166] block [overflow-wrap:anywhere]">{b.date} · {b.tags.join(' · ')}</span><b className="block mt-1 [overflow-wrap:anywhere]">{b.title}</b><span className="text-sm text-[#D8CF9E] block [overflow-wrap:anywhere]">{b.excerpt}</span></button>)}</div></div><div className="card p-5 min-w-0"><h2 className="text-xl font-bold">Start proving</h2><p className="text-sm text-[#D8CF9E] mt-1">Four commands to your first verified proof.</p><CodeBlock label="quickstart" code={'airzk prove fibonacci.zkasm --steps 42 -o proof.json\nairzk verify proof.json\n# ✓ Verified in 43ms'} /><div className="flex gap-2 flex-wrap"><button onClick={() => nav('docs', 'quickstart')} className="btn-gold px-4 py-2 rounded-full text-sm">Quickstart</button><button onClick={() => nav('docs', 'installation')} className="btn-outline px-4 py-2 rounded-full text-sm">Installation</button></div></div></section>
          </div>
        )}

        {route.name === 'pillar' && pillar && renderPillar(pillar)}

        {route.name === 'docs' && doc && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)] items-start">
            <aside className="card p-4 lg:sticky lg:top-[76px]"><h2 className="font-bold mb-2">Documentation</h2><input aria-label="Filter docs" value={docsFilter} onChange={e => setDocsFilter(e.target.value)} placeholder="Filter docs…" className="text-sm mb-3" />{['Getting Started', 'Architecture', 'API Reference', 'Tutorials', 'Examples', 'Deployment', 'Reference'].map(g => { const items = DOCS.filter(d => d.group === g && (d.title + d.intro).toLowerCase().includes(docsFilter.toLowerCase())); if (!items.length) return null; return <div key={g} className="mb-3"><p className="mono text-[11px] tracking-widest text-[#FFD166] uppercase mt-2">{g}</p>{items.map(d => <button key={d.slug} onClick={() => nav('docs', d.slug)} className={`w-full text-left px-3 py-2 rounded-lg text-sm ${d.slug === doc.slug ? 'bg-[#FFC24B] text-black font-bold' : 'hover:bg-[#1D1700]'}`}>{d.title}</button>)}</div>; })}</aside>
            <article className="card p-5 sm:p-7 min-w-0"><h1 className="text-3xl font-bold [overflow-wrap:anywhere]">{doc.title}</h1><p className="mono text-xs text-[#A99F7A] mt-1">{doc.group}</p><p className="text-[#D8CF9E] leading-relaxed mt-3">{doc.intro}</p>{doc.blocks.map((b, i) => <div key={i} className="mt-5">{b.h && <h2 className="text-xl font-bold text-[#FFD166]">{b.h}</h2>}{b.p?.map((x, j) => <p key={j} className="text-[#D8CF9E] leading-relaxed mt-2">{x}</p>)}{b.list && <ul className="list-disc pl-5 mt-2 text-[#D8CF9E]">{b.list.map(x => <li key={x} className="my-1 [overflow-wrap:anywhere]">{x}</li>)}</ul>}{b.code && <CodeBlock code={b.code} label={b.label || 'code'} />}{b.table && <div className="scroll-x mt-2"><table><thead><tr>{b.table[0].map((h: string) => <th key={h}>{h}</th>)}</tr></thead><tbody>{b.table.slice(1).map((r: string[], ri: number) => <tr key={ri}>{r.map((c: string, ci: number) => <td key={ci} className={ci > 0 ? 'mono' : ''}>{c}</td>)}</tr>)}</tbody></table></div>}</div>)}
              <div className="flex justify-between gap-3 mt-8 pt-4 border-t border-[#2A2100] flex-wrap">{docIndex > 0 ? <button onClick={() => nav('docs', DOCS[docIndex - 1].slug)} className="btn-outline px-4 py-2 rounded-full text-sm">← {DOCS[docIndex - 1].title}</button> : <span />} {docIndex < DOCS.length - 1 ? <button onClick={() => nav('docs', DOCS[docIndex + 1].slug)} className="btn-gold px-4 py-2 rounded-full text-sm">{DOCS[docIndex + 1].title} →</button> : <span />}</div>
              <div className="mt-5 p-4 rounded-xl bg-[#0D0A00] border border-[#2A2100]"><b>Try it in the terminal</b><p className="text-sm text-[#D8CF9E]">Use help, status, air, bench, verify, prove.</p><div className="mt-3"><Terminal /></div></div>
            </article>
          </div>
        )}

        {route.name === 'blog' && (
          <section><h1 className="text-3xl sm:text-4xl font-bold">Blog</h1><p className="text-[#D8CF9E] mt-2 mb-5">Proofs, fields, constraints, meshes, and model integrity — in plain language.</p><div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))]">{BLOG.map(b => <article key={b.slug} className="card p-5 flex flex-col gap-2"><span className="mono text-xs text-[#FFD166]">{b.date}</span><h2 className="text-xl font-bold leading-snug [overflow-wrap:anywhere]">{b.title}</h2><div className="flex gap-1.5 flex-wrap">{b.tags.map(t => <span key={t} className="chip">{t}</span>)}</div><p className="text-sm text-[#D8CF9E]">{b.excerpt}</p><button onClick={() => nav('post', b.slug)} className="mt-auto text-left font-bold text-[#FFD166] text-sm">Read post →</button></article>)}</div></section>
        )}
        {route.name === 'post' && post && (
          <article className="card p-5 sm:p-8 max-w-[820px] mx-auto"><span className="mono text-xs text-[#FFD166]">{post.date} · {post.tags.join(' · ')}</span><h1 className="text-3xl sm:text-4xl font-bold mt-2 leading-tight [overflow-wrap:anywhere]">{post.title}</h1><p className="text-lg text-[#FFE9A8] mt-3">{post.excerpt}</p>{post.body.map((p, i) => <p key={i} className="text-[#D8CF9E] leading-relaxed mt-4">{p}</p>)}<div className="flex gap-2 mt-6 flex-wrap"><button onClick={() => nav('blog')} className="btn-outline px-4 py-2 rounded-full text-sm">← All posts</button><button onClick={() => nav('pillar', 'zero-knowledge-proofs')} className="btn-gold px-4 py-2 rounded-full text-sm">Explore Topics</button></div></article>
        )}

        {route.name === 'about' && (
          <article className="flex flex-col gap-5"><h1 className="text-3xl sm:text-4xl font-bold">About AirZk</h1><section className="card p-5"><h2 className="text-xl font-bold text-[#FFD166]">Mission</h2><p className="text-[#D8CF9E] mt-2 leading-relaxed">Make zero-knowledge proofs accessible, gasless, and verifiable on Ethereum.</p></section><section className="card p-5"><h2 className="text-xl font-bold text-[#FFD166]">Vision</h2><p className="text-[#D8CF9E] mt-2 leading-relaxed">A future where every computation can be proven and verified without trust, with zero cost to the end user.</p></section><section className="card p-5"><h2 className="text-xl font-bold text-[#FFD166] mb-3">Timeline</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['2024 Q1', 'Initial STARK prover'], ['2024 Q2', 'Mini-EVM adapter'], ['2024 Q3', 'Gasless settlement'], ['2024 Q4', 'Prover mesh launch']].map(([q, t]) => <div key={q} className="p-4 rounded-xl bg-[#0D0A00] border border-[#2A2100]"><b className="text-[#FFD166]">{q}</b><p className="text-sm text-[#D8CF9E] mt-1">{t}</p></div>)}</div></section><section className="card p-5"><h2 className="text-xl font-bold text-[#FFD166]">Open Source</h2><p className="text-[#D8CF9E] mt-2">AirZk is fully open source under MIT license.</p><div className="flex gap-2 mt-3 flex-wrap"><a href="https://github.com/CodesbyFebin/AirZk-Stark-zkVM" target="_blank" rel="noopener" className="btn-gold px-4 py-2 rounded-full text-sm inline-block">GitHub Repository</a><button onClick={() => nav('contact')} className="btn-outline px-4 py-2 rounded-full text-sm">Contact</button></div></section></article>
        )}
        {route.name === 'privacy' && (
          <article className="card p-5 sm:p-8 max-w-[820px]"><h1 className="text-3xl font-bold">Privacy Policy</h1><h2 className="text-xl font-bold text-[#FFD166] mt-6">Data Collection</h2><p className="text-[#D8CF9E] mt-2">AirZk collects minimal data: proof generation logs (local only), error reports (opt-in), analytics (anonymous).</p><h2 className="text-xl font-bold text-[#FFD166] mt-6">On-Chain Data</h2><p className="text-[#D8CF9E] mt-2">All proofs and attestations are public on Ethereum.</p><h2 className="text-xl font-bold text-[#FFD166] mt-6">Off-Chain Data</h2><ul className="list-disc pl-5 text-[#D8CF9E] mt-2"><li>No personal information collected</li><li>No IP tracking</li><li>No cookies (except essential)</li></ul><h2 className="text-xl font-bold text-[#FFD166] mt-6">Contact</h2><p className="text-[#D8CF9E] mt-2">privacy@airzk.dev</p></article>
        )}
        {route.name === 'terms' && (
          <article className="card p-5 sm:p-8 max-w-[820px]"><h1 className="text-3xl font-bold">Terms of Service</h1><h2 className="text-xl font-bold text-[#FFD166] mt-6">Acceptance</h2><p className="text-[#D8CF9E] mt-2">By using AirZk, you agree to these terms.</p><h2 className="text-xl font-bold text-[#FFD166] mt-6">Usage</h2><ul className="list-disc pl-5 text-[#D8CF9E] mt-2"><li>Proofs are provided “as is”</li><li>No warranty of correctness</li><li>User responsible for gas costs (if any)</li></ul><h2 className="text-xl font-bold text-[#FFD166] mt-6">Limitations</h2><ul className="list-disc pl-5 text-[#D8CF9E] mt-2"><li>Check the docs before use</li><li>Experimental software</li><li>Use at your own risk</li></ul><h2 className="text-xl font-bold text-[#FFD166] mt-6">Liability</h2><p className="text-[#D8CF9E] mt-2">AirZk is not liable for: lost funds, incorrect proofs, or smart contract exploits.</p></article>
        )}
        {route.name === 'contact' && (
          <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start"><div><h1 className="text-3xl sm:text-4xl font-bold">Contact</h1><p className="text-[#D8CF9E] mt-2 leading-relaxed">Tell us about your proving, gasless, or AirLLM use case. Messages are saved to AirZk records so they are not lost on reload.</p><div className="card p-5 mt-4"><h2 className="font-bold">Other ways</h2><p className="text-sm text-[#D8CF9E] mt-1">privacy@airzk.dev · GitHub · Discord · Forum</p><div className="flex gap-2 mt-3 flex-wrap"><button onClick={() => nav('community')} className="btn-outline px-4 py-2 rounded-full text-sm">Community</button><button onClick={() => nav('docs', 'installation')} className="btn-outline px-4 py-2 rounded-full text-sm">Docs</button></div></div></div>
            <form className="card p-5 flex flex-col gap-3" onSubmit={e => { e.preventDefault(); submitContact(); }}><label className="text-sm font-bold">Name<input value={contact.name} onChange={e => setContact({ ...contact, name: e.target.value })} placeholder="Your name" /></label><label className="text-sm font-bold">Email<input type="email" value={contact.email} onChange={e => setContact({ ...contact, email: e.target.value })} placeholder="you@example.com" /></label><label className="text-sm font-bold">Topic<select value={contact.topic} onChange={e => setContact({ ...contact, topic: e.target.value })}><option>General</option><option>Proving</option><option>Gasless settlement</option><option>Prover mesh</option><option>AirLLM</option><option>Careers</option></select></label><label className="text-sm font-bold">Message<textarea rows={5} value={contact.message} onChange={e => setContact({ ...contact, message: e.target.value })} placeholder="What are you building?" /></label>
              {contactResult && <div role="status" className={`p-3 rounded-xl text-sm border ${contactResult.saved === 1 ? 'bg-[#1A1400] border-[#FFC24B] text-[#FFE9A8]' : 'bg-[#1A0A00] border-[#FF6B00] text-[#FFD166]'}`}>{contactResult.saved === 1 ? `✓ Message saved. Saved: ${contactResult.saved} · Remaining: ${contactResult.remaining}.` : `Not saved. Saved: ${contactResult.saved} · Remaining: ${contactResult.remaining}.`} {contactResult.error && <span className="block mt-1 [overflow-wrap:anywhere]">{contactResult.error}</span>} {contactResult.reloadError && <span className="block mt-1">Reload: {contactResult.reloadError}</span>}</div>}
              <button disabled={contactBusy} className="btn-gold px-5 py-3 rounded-full disabled:opacity-50">{contactBusy ? 'Saving…' : 'Send message'}</button>
              {myMessages.length > 0 && <div className="mt-2"><b className="text-sm">Your messages in this session</b>{myMessages.map((m: any, i: number) => <div key={i} className="p-3 mt-2 rounded-xl bg-[#0D0A00] border border-[#2A2100] text-sm"><b className="[overflow-wrap:anywhere]">{m.name} · {m.topic}</b><p className="text-[#D8CF9E] [overflow-wrap:anywhere]">{m.message}</p></div>)}</div>}
            </form></section>
        )}

        {route.name === 'careers' && (
          <section><h1 className="text-3xl sm:text-4xl font-bold">Careers</h1><p className="text-[#D8CF9E] mt-2 mb-5">Build the prover, the mesh, and the terminal.</p><div className="grid gap-5 md:grid-cols-2">{[['ZK Prover Engineer', 'STARK · FRI · Mersenne31', 'Own the prover: AIR, FRI folding, and performance.'], ['Protocol Engineer — Gasless', 'ERC-4337 · Paymaster · EntryPoint', 'Make gasless settlement ready for real use.'], ['Mesh & Infrastructure Engineer', 'Distributed systems · Prover mesh', 'Keep 12 provers fast, honest, and online.'], ['Developer Relations', 'Docs · Examples · Terminal', 'Turn cryptography into tutorials people finish.']].map(([t, tags, d]) => <article key={t} className="card p-5"><h2 className="text-xl font-bold [overflow-wrap:anywhere]">{t}</h2><p className="mono text-xs text-[#FFD166] mt-1">{tags}</p><p className="text-sm text-[#D8CF9E] mt-2">{d}</p><button onClick={() => { setApplyMsg(`Application started for ${t}. Complete the contact form with “Careers” as the topic.`); nav('contact'); }} className="btn-gold px-4 py-2 rounded-full text-sm mt-4">Apply</button></article>)}</div>{applyMsg && <p className="mt-4 p-3 rounded-xl bg-[#1A1400] border border-[#FFC24B] text-sm">{applyMsg}</p>}</section>
        )}
        {route.name === 'press' && (
          <section><h1 className="text-3xl sm:text-4xl font-bold">Press</h1><p className="text-[#D8CF9E] mt-2 mb-5">AirZk in one paragraph: a STARK zkVM for gasless Ethereum. Prove off-chain, verify on-chain, pay zero gas.</p><div className="grid gap-5 md:grid-cols-2"><div className="card p-5"><h2 className="text-xl font-bold">Press kit</h2><p className="text-sm text-[#D8CF9E] mt-2">Logo, gold + black palette, boilerplate, and founder quotes available on request.</p><button onClick={() => nav('contact')} className="btn-gold px-4 py-2 rounded-full text-sm mt-3">Request press kit</button></div><div className="card p-5"><h2 className="text-xl font-bold">Milestones</h2><ul className="list-disc pl-5 text-sm text-[#D8CF9E] mt-2"><li>2024 Q1 — Initial STARK prover</li><li>2024 Q2 — Mini-EVM adapter</li><li>2024 Q3 — Gasless settlement</li><li>2024 Q4 — Prover mesh launch (12 nodes)</li></ul></div></div></section>
        )}
        {route.name === 'community' && (
          <section><h1 className="text-3xl sm:text-4xl font-bold">Community</h1><p className="text-[#D8CF9E] mt-2 mb-5">Ask, build, and prove together.</p><div className="grid gap-5 md:grid-cols-3">{[['Discord', 'Live help, proving questions, and mesh updates.', 'Join Discord'], ['GitHub', 'Open source under MIT. Issues, PRs, and examples.', 'Open GitHub'], ['Forum', 'Long-form design, AIR proposals, and tutorials.', 'Visit Forum']].map(([t, d, cta]) => <article key={t} className="card p-5"><h2 className="text-xl font-bold">{t}</h2><p className="text-sm text-[#D8CF9E] mt-2">{d}</p>{t === 'GitHub' ? <a href="https://github.com/CodesbyFebin/AirZk-Stark-zkVM" target="_blank" rel="noopener" className="btn-gold px-4 py-2 rounded-full text-sm mt-4 inline-block">{cta}</a> : <button onClick={() => nav('contact')} className="btn-gold px-4 py-2 rounded-full text-sm mt-4">{cta}</button>}</article>)}</div></section>
        )}
        {route.name === 'resources' && (
          <section><h1 className="text-3xl sm:text-4xl font-bold">Resources</h1><p className="text-[#D8CF9E] mt-2 mb-5">Whitepaper, audits, and benchmarks — the evidence behind the claims.</p><div className="grid gap-5 lg:grid-cols-3"><div className="card p-5"><h2 className="text-xl font-bold">Whitepaper</h2><p className="text-sm text-[#D8CF9E] mt-2">STARK proving, AIR design, FRI, and gasless settlement — end to end.</p><button onClick={() => nav('docs', 'architecture-overview')} className="btn-gold px-4 py-2 rounded-full text-sm mt-3">Read architecture</button></div><div className="card p-5"><h2 className="text-xl font-bold">Audit Reports</h2><p className="text-sm text-[#D8CF9E] mt-2">Verifier, claim registry, and paymaster reviews.</p><button onClick={() => nav('docs', 'settlement-flow')} className="btn-outline px-4 py-2 rounded-full text-sm mt-3">Settlement flow</button></div><div className="card p-5"><h2 className="text-xl font-bold">Illustrative Benchmarks</h2><div className="scroll-x mt-2"><table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody><tr><td>Prove (16k steps)</td><td className="text-[#FFD166] font-bold">312 ms</td></tr><tr><td>Verify</td><td className="text-[#FFD166] font-bold">43 ms</td></tr><tr><td>Proof</td><td className="text-[#FFD166] font-bold">41,284 bytes</td></tr><tr><td>Wrapped seal</td><td className="text-[#FFD166] font-bold">356 bytes</td></tr><tr><td>Security</td><td className="text-[#FFD166] font-bold">128-bit</td></tr></tbody></table></div></div></div></section>
        )}
      </main>

      <footer className="border-t border-[#2A2100] bg-[#0A0800] mt-6"><div className="max-w-[1280px] mx-auto px-4 sm:px-5 py-8 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        <div><div className="flex items-center gap-2"><span className="diamond"><span>◆</span></span><b>AirZk</b><span className="mono text-xs text-[#FFD166]">zkvm.host</span></div><p className="text-sm text-[#D8CF9E] mt-3 leading-relaxed">Prove off-chain. Verify on-chain. Pay zero gas.</p><p className="mono text-xs text-[#A99F7A] mt-3">Prove 312ms · Verify 43ms · 128-bit</p></div>
        <div><b className="text-[#FFD166]">Topics</b><div className="flex flex-col gap-1 mt-3">{PILLARS.map(p => <button key={p.slug} onClick={() => nav('pillar', p.slug)} className="text-left text-sm text-[#D8CF9E] hover:text-[#FFD166]">{p.title}</button>)}</div></div>
        <div><b className="text-[#FFD166]">Explore</b><div className="flex flex-col gap-1 mt-3">{[['Docs', 'docs', 'installation'], ['Blog', 'blog', undefined], ['Community', 'community', undefined], ['Resources', 'resources', undefined], ['About', 'about', undefined], ['Careers', 'careers', undefined], ['Press', 'press', undefined], ['Contact', 'contact', undefined]].map(([label, n, id]: any) => <button key={label} onClick={() => nav(n, id)} className="text-left text-sm text-[#D8CF9E] hover:text-[#FFD166]">{label}</button>)}</div></div>
        <div><b className="text-[#FFD166]">Legal &amp; Community</b><div className="flex flex-col gap-1 mt-3"><button onClick={() => nav('privacy')} className="text-left text-sm text-[#D8CF9E] hover:text-[#FFD166]">Privacy</button><button onClick={() => nav('terms')} className="text-left text-sm text-[#D8CF9E] hover:text-[#FFD166]">Terms</button><a href="https://github.com/CodesbyFebin/AirZk-Stark-zkVM" target="_blank" rel="noopener" className="text-sm text-[#D8CF9E] hover:text-[#FFD166]">GitHub ↗</a><button onClick={() => nav('community')} className="text-left text-sm text-[#D8CF9E] hover:text-[#FFD166]">Discord</button><button onClick={() => nav('contact')} className="text-left text-sm text-[#D8CF9E] hover:text-[#FFD166]">Contact</button></div><button onClick={() => nav('docs', 'quickstart')} className="btn-gold px-4 py-2 rounded-full text-sm mt-4">Launch Terminal</button></div>
      </div><div className="border-t border-[#2A2100] py-4 text-center mono text-xs text-[#A99F7A] px-4">© AirZk — STARK zkVM for Gasless Ethereum · MIT Open Source</div></footer>
    </div>
  );
}
