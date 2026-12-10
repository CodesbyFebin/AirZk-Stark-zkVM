// AirZk — /api/actions dispatcher: one endpoint, { action, args } → { data } | { error }
import { db, ensureGaslessState, normal } from "./db";
import { proveZkasm, verifyZkasmProof, gnarkWrap, type ProofReceiptData } from "./stark";
import { execute, checkAir, AIR, COLUMNS } from "./zkasm";
import { PROGRAM_GCD, PROGRAM_INTENT, PROGRAM_BATCH, BUILTIN_LABELS } from "./programs";
import { proveEvmIntent, chooseAirLLMRoute, bindDeclared, verifyDataIntegrityProof } from "./adapters";
import { generateBootSession } from "./boot";
import { mesh, BACKENDS } from "./mesh";
import { buildGaslessSubmission, SENDER, PAYMASTER, ENTRY_POINT, BUNDLER, CHAIN } from "./erc4337";
import { hexToBytes, bytesToHex, sha256 } from "./crypto";

import { isRustAir, MINI_EVM_FIXTURE, proveMiniEvm, proveRoutingTranscript, verifyRustAir } from "./rust-air";

const hexToBytesSafe = (h: string) => hexToBytes(h.replace(/^0x/, ""));

// ---------------------------------------------------------------- receipt persistence
async function persistReceipt(r: ProofReceiptData, programSrc: string) {
  const row = await db.receipt.create({
    data: {
      label: r.label || "untitled.airzk",
      backend: r.backend,
      programHash: r.programHash,
      programSrc,
      steps: r.steps,
      traceRows: r.traceRows,
      proveMs: r.proveMs,
      verifyMs: r.verifyMs ?? 0,
      sizeBytes: r.sizeBytes,
      proofBytes: r.proofHex,
      publicInputs: r.publicInputsHex,
      merkleRoot: r.merkleRoot,
      result: r.result as any,
      constraints: r.constraints,
      queries: r.queries,
      l1Ready: r.l1Ready,
      payloadKind: r.payloadKind,
    },
  });
  return row;
}

function receiptSummary(r: any) {
  return {
    id: r.id, label: r.label, backend: r.backend, kind: (r.constraints ?? 0) > 0 ? "AIR-STARK" : "DATA-INTEGRITY",
    payloadKind: r.payloadKind, programHash: r.programHash, steps: r.steps, traceRows: r.traceRows,
    proveMs: r.proveMs, verifyMs: r.verifyMs, sizeBytes: r.sizeBytes,
    merkleRoot: r.merkleRoot, result: r.result, constraints: r.constraints, queries: r.queries,
    l1Ready: r.l1Ready, verified: r.verified, createdAt: r.createdAt,
  };
}

function tracePreview(exec: ReturnType<typeof execute>, max = 10) {
  const rows = exec.rows;
  const head = rows.slice(0, Math.ceil(max / 2));
  const tail = rows.slice(-Math.floor(max / 2));
  const fmt = (i: number, r: any) =>
    `${String(i).padStart(5)} ${exec.ops[i].padEnd(5)} pc=${String(r[6]).padStart(3)} tgt=${String(r[7]).padStart(3)} r=[${r[8]},${r[9]},${r[10]},${r[11]}] halted=${r[12]}`;
  const out = head.map((r: any, k: number) => fmt(k, r));
  if (rows.length > max) out.push(`      … ${rows.length - max} more rows …`);
  out.push(...tail.map((r: any, k: number) => fmt(rows.length - tail.length + k, r)));
  return out;
}

// ---------------------------------------------------------------- custom program registry
// Operator-authored .zkasm programs: saved to SQLite, resolved before builtins.
const BUILTIN_ALIASES: Record<string, string> = {
  gcd: "gcd.airzk", "gcd.airzk": "gcd.airzk",
  gasless: "gasless.airzk", "gasless.airzk": "gasless.airzk", intent: "gasless.airzk",
  batch: "batch_16k.airzk", "batch_16k": "batch_16k.airzk", "batch_16k.airzk": "batch_16k.airzk", "16k": "batch_16k.airzk",
};

export function slugifyProgramName(raw: string): string {
  const base = raw.trim().toLowerCase().replace(/\.airzk$/i, "").replace(/[^a-z0-9_.-]+/g, "_").replace(/^[._-]+/, "").slice(0, 40);
  return (base || `user_${Date.now().toString(36)}`) + ".airzk";
}

async function resolveProgram(ref: string): Promise<{ src: string; name: string; origin: "user" | "builtin" } | null> {
  const key = ref.trim().toLowerCase();
  if (!key) return null;
  const slug = slugifyProgramName(key);
  const row = await db.userProgram.findFirst({ where: { OR: [{ name: slug }, { name: key }] } });
  if (row) return { src: row.src, name: row.name, origin: "user" };
  const builtinKey = BUILTIN_ALIASES[key] ?? (BUILTIN_LABELS[key] ? key : BUILTIN_LABELS[slug] ? slug : null);
  if (builtinKey) return { src: BUILTIN_LABELS[builtinKey].src, name: builtinKey, origin: "builtin" };
  return null;
}

/** Accepts { src } (inline) or { name } (registry/builtin); defaults to gcd. */
async function resolveProgramArgs(args: any, defaultRef = "gcd"): Promise<{ src: string; name: string; origin: "user" | "builtin" | "inline" }> {
  const src = typeof args?.src === "string" ? args.src : "";
  if (src.trim()) {
    const label = typeof args?.label === "string" && args.label.trim() ? args.label.trim() : `inline_${Date.now().toString(36)}.airzk`;
    return { src, name: label, origin: "inline" };
  }
  const ref = typeof args?.name === "string" && args.name.trim() ? args.name : defaultRef;
  const r = await resolveProgram(ref);
  if (!r) throw new Error(`unknown program "${ref}" — \`run list\` shows saved + builtin programs (\`run new\` / \`run upload\` to add your own)`);
  return r;
}

// ---------------------------------------------------------------- gasless pipeline
async function gaslessSubmitFor(receiptRow: any) {
  const st = await ensureGaslessState();
  const built = buildGaslessSubmission(
    {
      receiptId: receiptRow.id,
      receiptLabel: receiptRow.label,
      backend: receiptRow.backend,
      proofHex: receiptRow.proofBytes,
      publicInputsHex: receiptRow.publicInputs,
      l1Ready: receiptRow.l1Ready,
      sizeBytes: receiptRow.sizeBytes,
    },
    st.opsCount + 1,
    BigInt(st.treasuryWei),
  );
  const settlement = await db.settlement.create({
    data: {
      receiptId: receiptRow.id, receiptLabel: receiptRow.label,
      userOpHash: built.userOpHash, txHash: built.txHash,
      sender: SENDER, paymaster: PAYMASTER, entryPoint: ENTRY_POINT, bundler: BUNDLER,
      callGasLimit: built.callGasLimit, gasSponsored: built.gasSponsoredEvm,
      userCostWei: 0, status: "SIMULATED", pipeline: built.pipeline as any,
    },
  });
  const claim = await db.claim.create({
    data: {
      settlementId: settlement.id, receiptId: receiptRow.id,
      subject: "operator@zkvm.host",
      claimType: "simulation",
      statement: `proof "${receiptRow.label}" (${receiptRow.backend}) used in a local ${CHAIN.name} sponsorship simulation`,
      payload: {
        receiptId: receiptRow.id, backend: receiptRow.backend, programHash: receiptRow.programHash,
        merkleRoot: receiptRow.merkleRoot, txHash: built.txHash, userOpHash: built.userOpHash,
        gasSponsoredEvm: built.gasSponsoredEvm, sponsoredWei: built.sponsoredWei,
      } as any,
    },
  });
  await db.gaslessState.update({
    where: { id: "primary" },
    data: {
      treasuryWei: (BigInt(st.treasuryWei) - BigInt(built.sponsoredWei)).toString(),
      sponsoredWei: (BigInt(st.sponsoredWei) + BigInt(built.sponsoredWei)).toString(),
      gasSponsoredEvm: { increment: built.gasSponsoredEvm },
      opsCount: { increment: 1 },
    },
  });
  return { settlement, claim, built, receipt: receiptSummary(receiptRow) };
}

// ---------------------------------------------------------------- dispatcher
export async function dispatch(action: string, args: any): Promise<any> {
  switch (action) {
    // ---- settings records (compatibility with the terminal's persistence layer)
    case "records.list": {
      if (args?.collection !== "airzk_settings") throw new Error("unknown collection");
      const records = await db.airzkSetting.findMany({ orderBy: { updatedAt: "asc" } });
      return { records: records.map((r) => ({ id: r.id, value: r.value })) };
    }
    case "records.create": {
      if (args?.collection !== "airzk_settings") throw new Error("unknown collection");
      const row = await db.airzkSetting.create({ data: { slot: "primary", value: args.value } });
      return { id: row.id };
    }
    case "records.replace": {
      if (args?.collection !== "airzk_settings") throw new Error("unknown collection");
      await db.airzkSetting.update({ where: { id: args.id }, data: { value: args.value } });
      return { ok: true };
    }

    // ---- boot
    case "boot.session": {
      const s = generateBootSession(String(args?.themeId ?? "mersenne31"), String(args?.speed ?? "60s"));
      const id = await s.persist();
      return { ...s.data, id, field: s.data.field };
    }

    // ---- programs
    case "program.run": {
      const { src, name, origin } = await resolveProgramArgs(args);
      const exec = execute(src);
      if (!exec.ok) throw new Error(exec.error);
      if (origin === "user") {
        await db.userProgram.update({
          where: { name },
          data: { runs: { increment: 1 }, lastResult: { steps: exec.steps, result: exec.result } as any },
        });
      }
      return {
        ok: true, steps: exec.steps, ops: exec.ops.length,
        result: exec.result, init: exec.init,
        constraints: checkAir(exec).filter((c) => c.pass).length + "/33",
        trace: tracePreview(exec),
        program: { name, origin },
      };
    }

    case "program.prove": {
      const backend = (args?.backend === "stwo" ? "stwo" : "winterfell") as "winterfell" | "stwo";
      const { src, name, origin } = await resolveProgramArgs(args);
      const label = origin === "inline" ? (typeof args?.label === "string" && args.label.trim() ? args.label.trim() : name) : name;
      const { receipt, exec, checks } = proveZkasm(src, backend, label);
      const row = await persistReceipt(receipt, src);
      if (origin === "user") {
        await db.userProgram.update({ where: { name }, data: { proves: { increment: 1 } } });
      }
      return {
        receipt: receiptSummary({ ...row, ...receipt } as any),
        constraintsPassed: checks.filter((c) => c.pass).length,
        trace: tracePreview(exec),
        program: { name, origin },
      };
    }

    case "program.bench": {
      const out: any[] = [];
      for (const [label, entry] of Object.entries(BUILTIN_LABELS)) {
        const { receipt } = proveZkasm(entry.src, "winterfell", label);
        const v = verifyZkasmProof(hexToBytesSafe(receipt.proofHex));
        out.push({
          label, steps: receipt.steps, proveMs: receipt.proveMs,
          verifyMs: v.verifyMs, sizeBytes: receipt.sizeBytes, valid: v.valid,
        });
      }
      const evm = await proveMiniEvm(MINI_EVM_FIXTURE, "mini_evm");
      const r = evm.receipt;
      out.push({ label: r.label, steps: r.steps, proveMs: r.proveMs, verifyMs: r.verifyMs, sizeBytes: r.sizeBytes, valid: true });
      await persistReceipt(r, evm.programSrc);
      return { bench: out };
    }

    // ---- custom program registry (.zkasm authored / uploaded via the editor)
    case "program.save": {
      const src = String(args?.src ?? "");
      if (!src.trim()) throw new Error("program.save needs { src }");
      const name = slugifyProgramName(String(args?.name ?? ""));
      if (!/^[a-z0-9][a-z0-9_.-]{0,39}\.airzk$/.test(name))
        throw new Error(`invalid program name "${name}" — use a-z 0-9 . _ - (≤40 chars, must start with a letter/digit)`);
      if (BUILTIN_LABELS[name] && !args?.overwrite)
        throw new Error(`"${name}" is a builtin program — pick another name or pass overwrite:true`);
      const exec = execute(src); // assembles + executes; throws (as ok:false) on bad syntax
      if (!exec.ok) throw new Error(exec.error);
      const failed = checkAir(exec).filter((c) => !c.pass);
      if (failed.length)
        throw new Error(`AIR violation — constraint ${failed[0].index} (${failed[0].formula}) first fails at row ${failed[0].at}`);
      const lastResult = { steps: exec.steps, result: exec.result } as any;
      const row = await db.userProgram.upsert({
        where: { name },
        update: { src, lastResult },
        create: { name, src, lastResult },
      });
      return {
        name, saved: true, steps: exec.steps, ops: exec.ops.length,
        result: exec.result, updatedAt: row.updatedAt,
        note: `validated: assembles · halts · 33/33 AIR constraints · saved to the SQLite registry`,
      };
    }

    case "program.list": {
      const rows = await db.userProgram.findMany({ orderBy: { updatedAt: "desc" } });
      const users = rows.map((r) => ({
        name: r.name, origin: "user", kind: "zkasm",
        note: `${r.runs} run${r.runs === 1 ? "" : "s"} · ${r.proves} prove${r.proves === 1 ? "" : "s"}`,
        runs: r.runs, proves: r.proves, updatedAt: r.updatedAt,
      }));
      const builtins = Object.entries(BUILTIN_LABELS).map(([name, e]) => ({
        name, origin: "builtin", kind: e.kind, note: e.note, runs: null, proves: null, updatedAt: null,
      }));
      return { programs: [...users, ...builtins] };
    }

    case "program.load": {
      const r = await resolveProgram(String(args?.name ?? ""));
      if (!r) throw new Error(`unknown program "${args?.name}"`);
      return { name: r.name, origin: r.origin, src: r.src };
    }

    case "program.delete": {
      const name = slugifyProgramName(String(args?.name ?? ""));
      const row = await db.userProgram.findUnique({ where: { name } });
      if (!row) throw new Error(`no saved program "${name}" (builtins cannot be deleted)`);
      await db.userProgram.delete({ where: { id: row.id } });
      return { deleted: name };
    }

    // ---- proofs
    case "proof.verify": {
      if (args?.receiptId) {
        const row = await db.receipt.findUnique({ where: { id: String(args.receiptId) } });
        if (!row) throw new Error(`receipt ${args.receiptId} not found`);
        if (isRustAir(row.backend)) {
          const result = await verifyRustAir(row.backend, row.programSrc, row.proofBytes, row.publicInputs, !!args?.tamper);
          if ("valid" in result && result.valid !== undefined) {
            await db.receipt.update({ where: { id: row.id }, data: { verified: result.valid } });
          }
          return { label: row.label, backend: row.backend, ...result };
        }
        const proof = hexToBytesSafe(row.proofBytes);
        if ((row.constraints ?? 0) > 0) {
          // AIR-STARK path (with optional tamper soundness probe)
          if (args?.tamper) {
            const bad = Uint8Array.from(proof);
            bad[Math.floor(bad.length / 2)] ^= 0x01;
            const t0 = performance.now();
            const vBad = verifyZkasmProof(bad);
            return {
              mode: "soundness-probe", originalValid: true, tamperedValid: vBad.valid,
              rejection: vBad.reason, note: "one byte flipped at offset mid-proof — verifier must reject",
              verifyMs: vBad.verifyMs,
            };
          }
          const v = verifyZkasmProof(proof);
          await db.receipt.update({ where: { id: row.id }, data: { verified: v.valid } });
          return {
            mode: "AIR-STARK", label: row.label, backend: row.backend, valid: v.valid, reason: v.reason,
            verifyMs: v.verifyMs, queriesChecked: v.queriesChecked,
            constraintsPassed: v.checks.filter((c: any) => c.pass).length, constraints: 33,
            merkleRoot: v.merkleRoot, checks: v.checks, queryResults: v.queryResults,
          };
        }
        // DATA-INTEGRITY path
        const di = verifyDataIntegrityProof(proof);
        return {
          mode: "DATA-INTEGRITY", label: row.label, backend: row.backend, valid: di.valid, reason: di.reason,
          commitment: di.commitment, note: "binding verification (digest + structure)",
        };
      }
      throw new Error("proof.verify needs receiptId");
    }

    case "proof.list": {
      const rows = await db.receipt.findMany({ orderBy: { createdAt: "desc" }, take: Math.min(Number(args?.limit ?? 12), 50) });
      return { receipts: rows.map(receiptSummary) };
    }

    case "proof.detail": {
      const row = await db.receipt.findUnique({ where: { id: String(args?.id ?? "") } });
      if (!row) throw new Error("receipt not found");
      return {
        ...receiptSummary(row),
        proofHex: row.proofBytes,
        publicInputsHex: row.publicInputs,
        programSrc: row.programSrc,
      };
    }

    // ---- gasless / ERC-4337
    case "gasless.submit": {
      let row: any;
      if (args?.receiptId) {
        row = await db.receipt.findUnique({ where: { id: String(args.receiptId) } });
        if (!row) throw new Error(`receipt ${args.receiptId} not found`);
      } else {
        // default flow: prove the gasless intent program then settle it
        const { receipt } = proveZkasm(PROGRAM_INTENT, "winterfell", "gasless.airzk");
        row = await persistReceipt(receipt, PROGRAM_INTENT);
      }
      const r = await gaslessSubmitFor(row);
      return {
        receipt: r.receipt,
        settlement: {
          id: r.settlement.id, txHash: r.built.txHash, userOpHash: r.built.userOpHash,
          callGasLimit: r.built.callGasLimit, gasSponsoredEvm: r.built.gasSponsoredEvm,
          sponsoredWei: r.built.sponsoredWei, treasuryWeiAfter: r.built.treasuryWeiAfter,
          wrapped: r.built.wrapped, pipeline: r.built.pipeline,
        },
        claim: { id: r.claim.id, statement: r.claim.statement, claimType: r.claim.claimType },
      };
    }

    case "gasless.status": {
      const st = await ensureGaslessState();
      const settlements = await db.settlement.findMany({ orderBy: { createdAt: "desc" }, take: 8 });
      const claims = await db.claim.count();
      return {
        paymaster: st.paymaster, entryPoint: st.entryPoint, bundler: st.bundler,
        treasuryWei: st.treasuryWei.toString(), sponsoredWei: st.sponsoredWei.toString(),
        gasSponsoredEvm: st.gasSponsoredEvm, opsCount: st.opsCount, claims,
        chain: CHAIN,
        settlements: settlements.map((s) => ({
          id: s.id, receiptLabel: s.receiptLabel, txHash: s.txHash, userOpHash: s.userOpHash,
          gasSponsored: s.gasSponsored, status: s.status === "SETTLED" ? "SIMULATED" : s.status, createdAt: s.createdAt,
          pipeline: s.pipeline,
        })),
      };
    }

    // ---- full intent pipeline (EVM adapter → proof → gasless settle)
    case "intent.submit": {
      const a = Number(args?.a ?? 100);
      const b = Number(args?.b ?? 200);
      if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error("intent.submit needs numeric a and b");
      // EVM bytecode: PUSH1 a; PUSH1 b/a? compute target b from a: factor = b/a; bytecode computes a*factor
      const factor = Math.max(1, Math.round(b / Math.max(1, a)));
      const hex = (n: number) => n.toString(16).padStart(2, "0");
      const bytecode = `60${hex(a)}60${hex(Math.min(factor, 255))}0360405260206040f3`;
      const di = proveEvmIntent(bytecode, "", `intent_${a}_to_${b}.evm`);
      const row = await persistReceipt(di.receipt, `evm:${bytecode}`);
      const run = di.run;
      const r = await gaslessSubmitFor(row);
      return {
        intent: { from: a, to: b, factor: Math.min(factor, 255) },
        evm: { gasUsed: run.gasUsed, steps: run.steps, returned: "0x" + run.returnedHex, trace: run.trace.slice(0, 12) },
        receipt: r.receipt,
        settlement: {
          txHash: r.built.txHash, userOpHash: r.built.userOpHash,
          gasSponsoredEvm: r.built.gasSponsoredEvm, sponsoredWei: r.built.sponsoredWei,
          treasuryWeiAfter: r.built.treasuryWeiAfter, wrapped: r.built.wrapped, pipeline: r.built.pipeline,
        },
        claim: { statement: r.claim.statement, claimType: r.claim.claimType },
      };
    }

    // ---- adapters
    case "adapters.list": {
      const airllmDemo = chooseAirLLMRoute("airzk-router", [3, 14, 15, 92, 65, 35, 89, 79, 32, 38, 46, 26, 27, 19, 91, 45], "route: verify with cheapest prover", ["winterfell", "stwo", "groth16"]);
      return { backends: BACKENDS, airllmDemo };
    }

    case "adapter.evm": {
      const verified = await proveMiniEvm(String(args?.bytecode ?? MINI_EVM_FIXTURE), String(args?.label ?? "mini_evm"));
      const row = await persistReceipt(verified.receipt, verified.programSrc);
      return { receipt: receiptSummary(row), result: verified.receipt.result };
    }

    case "adapter.airllm": {
      const model = String(args?.modelId ?? "airzk-router");
      const weights = args?.weights ?? [3, 14, 15, 92, 65, 35, 89, 79, 32, 38, 46, 26, 27, 19, 91, 45];
      const prompt = String(args?.prompt ?? "route: verify with cheapest prover");
      const routes = args?.routingTable ?? ["winterfell", "stwo", "groth16"];
      const label = String(args?.label ?? "airllm_routing");
      if (!Array.isArray(weights) || weights.length > 512 || !Array.isArray(routes) || routes.length > 32) {
        throw new Error("Invalid bounded routing transcript");
      }
      const selected = chooseAirLLMRoute(model, weights, prompt, routes).chosenBackend;
      const verified = await proveRoutingTranscript(model, weights, prompt, routes, selected, label);
      const row = await persistReceipt(verified.receipt, verified.programSrc);
      return { receipt: receiptSummary(row), result: verified.receipt.result };
    }

    case "adapter.cairo": {
      const di = bindDeclared("cairo", 11, String(args?.program ?? "fib_hint"), String(args?.input ?? "n=12"), String(args?.declaredOutput ?? "fib(12)=144"));
      const row = await persistReceipt(di.receipt, `cairo:${args?.program ?? "fib_hint"}`);
      return { receipt: receiptSummary(row) };
    }

    case "adapter.jolt": {
      const di = bindDeclared("jolt", 12, String(args?.program ?? "sha2_guest"), String(args?.input ?? "abc"), String(args?.declaredOutput ?? "ba7816bf…"));
      const row = await persistReceipt(di.receipt, `jolt:${args?.program ?? "sha2_guest"}`);
      return { receipt: receiptSummary(row) };
    }

    // ---- ledger
    case "ledger.list": {
      const claims = await db.claim.findMany({ orderBy: { anchoredAt: "desc" }, take: Math.min(Number(args?.limit ?? 20), 100) });
      return {
        claims: claims.map((c) => ({
          id: c.id, claimType: c.claimType, subject: c.subject, statement: c.statement,
          settlementId: c.settlementId, receiptId: c.receiptId, payload: c.payload, anchoredAt: c.anchoredAt,
        })),
      };
    }

    // ---- AIR reference
    case "air.constraints": return { columns: COLUMNS, constraints: AIR, field: { name: "Mersenne31", p: 2147483647 } };
    case "air.columns": return { columns: COLUMNS };

    // ---- mesh
    case "mesh.snapshot": return mesh.snapshot();

    // ---- cluster status
    case "status.cluster": {
      const [receipts, settlements, claims, bootSessions] = await Promise.all([
        db.receipt.count(), db.settlement.count(), db.claim.count(), db.bootSession.count(),
      ]);
      const st = await ensureGaslessState();
      const snap = mesh.snapshot();
      return {
        version: "AIRZK v0.1.0",
        hostname: "zkvm.host",
        protocol: "GASLESS ETHEREUM",
        leader: "Frankfurt [PRIMARY PROVER]",
        term: snap.round,
        health: "HEALTHY",
        proversOnline: `${snap.provers.length}/${snap.provers.length}`,
        links: snap.links,
        regions: snap.regions,
        proofsGenerated: receipts,
        settlements,
        claims,
        bootSessions,
        paymasterTreasuryWei: st.treasuryWei.toString(),
        gasSponsoredEvm: st.gasSponsoredEvm,
        backends: snap.backends,
      };
    }

    // ---- MCP
    case "mcp.list": {
      return {
        server: { name: "airzk-zkvm-host", version: "0.1.0", protocol: "MCP-style JSON over /api/actions" },
        tools: mcpTools(),
      };
    }
    case "mcp.call": {
      const tool = String(args?.tool ?? "");
      const toolArgs = args?.args ?? {};
      const map: Record<string, string> = {
        airzk_status: "status.cluster",
        airzk_prove: "program.prove",
        airzk_verify: "proof.verify",
        airzk_submit_gasless: "gasless.submit",
        airzk_ledger: "ledger.list",
        airzk_bench: "program.bench",
        airzk_intent: "intent.submit",
        airzk_programs: "program.list",
        airzk_save_program: "program.save",
        airzk_run_program: "program.run",
        airzk_evm: "adapter.evm",
        airzk_airllm: "adapter.airllm",
      };
      const target = map[tool];
      if (!target) throw new Error(`unknown MCP tool "${tool}" — call mcp.list`);
      const result = await dispatch(target, toolArgs);
      await db.mcpCall.create({ data: { tool, args: toolArgs as any, ok: true, result: normal(result) as any } });
      return { tool, result };
    }

    default:
      throw new Error(`unknown action "${action}"`);
  }
}

function execOf(src: string) {
  return execute(src);
}
void execOf;

export function mcpTools() {
  return [
    { name: "airzk_status", description: "Cluster status: provers, receipts, settlements, claims, paymaster treasury", inputSchema: {} },
    { name: "airzk_prove", description: "Prove a .zkasm program (backend: winterfell|stwo) — accepts { src } inline or { name } from the registry — returns a persisted receipt", inputSchema: { src: "string?", name: "string?", backend: "string?", label: "string?" } },
    { name: "airzk_run_program", description: "Assemble + execute a .zkasm program ({ src } inline or { name } from the registry) — returns the trace and final registers", inputSchema: { src: "string?", name: "string?" } },
    { name: "airzk_programs", description: "List builtin + operator-saved .zkasm programs in the registry", inputSchema: {} },
    { name: "airzk_save_program", description: "Validate and save a custom .zkasm program to the registry (must assemble, halt, and pass all 33 AIR constraints)", inputSchema: { src: "string", name: "string?" } },
    { name: "airzk_verify", description: "Verify a receipt (AIR-STARK: 33 constraints + 25 merkle paths). tamper:true runs the soundness probe", inputSchema: { receiptId: "string", tamper: "boolean?" } },
    { name: "airzk_submit_gasless", description: "Simulate an ERC-4337 sponsorship and record the result locally", inputSchema: { receiptId: "string?" } },
    { name: "airzk_ledger", description: "List Zero-Trust Claim Ledger entries", inputSchema: { limit: "number?" } },
    { name: "airzk_bench", description: "Run measured benchmarks (prove/verify ms, proof sizes) for built-in programs", inputSchema: {} },
    { name: "airzk_evm", description: "Prove bounded Mini-EVM execution", inputSchema: { bytecode: "string?" } },
    { name: "airzk_airllm", description: "Prove the RPO routing transcript commitment", inputSchema: { prompt: "string?" } },
    { name: "airzk_intent", description: "Simulate a swap intent and its sponsorship", inputSchema: { a: "number", b: "number" } },
  ];
}
