// Backend integration test — run: bun scripts/test-api.ts
import { dispatch } from "../src/lib/server/actions";
import { db, ensureGaslessState } from "../src/lib/server/db";
import { PROGRAM_GCD, PROGRAM_INTENT, EVM_INTENT_HEX } from "../src/lib/server/programs";
import { normal } from "../src/lib/server/db";

let failed = 0;
const t = (name: string, cond: boolean, extra?: string) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`);
  if (!cond) failed++;
};

async function main() {
  await ensureGaslessState();

  // boot session
  const boot = await dispatch("boot.session", { themeId: "mersenne31", speed: "60s" });
  t("boot.session", boot.lines.length >= 15 && boot.selfTest.result === 6, `lines=${boot.lines.length} proveMs=${boot.selfTest.proveMs}`);

  // run
  const run = await dispatch("program.run", { src: PROGRAM_GCD });
  t("program.run", run.ok && run.steps === 7, JSON.stringify(run.result));

  // prove + verify + tamper
  const prov = await dispatch("program.prove", { src: PROGRAM_INTENT, backend: "winterfell", label: "gasless.airzk" });
  t("program.prove", prov.receipt.steps > 10 && prov.receipt.id, `steps=${prov.receipt.steps} size=${prov.receipt.sizeBytes}B`);
  const ver = await dispatch("proof.verify", { receiptId: prov.receipt.id });
  t("proof.verify", ver.valid && ver.constraintsPassed === 33, `verifyMs=${ver.verifyMs} queries=${ver.queriesChecked}`);
  const tam = await dispatch("proof.verify", { receiptId: prov.receipt.id, tamper: true });
  t("proof.verify tamper", tam.tamperedValid === false && !!tam.rejection, tam.rejection);

  // bench
  const bench = await dispatch("program.bench", {});
  t("program.bench", bench.bench.length === 4 && bench.bench.every((b: any) => b.valid), bench.bench.map((b: any) => `${b.label}:${b.proveMs}ms/${b.sizeBytes}B`).join(" "));

  // gasless submit + status
  const gs = await dispatch("gasless.submit", { receiptId: prov.receipt.id });
  t("gasless.submit", gs.settlement.txHash?.length === 66 && gs.settlement.pipeline.every((p: any) => p.ok), `tx=${gs.settlement.txHash?.slice(0, 16)}… sponsored=${gs.settlement.sponsoredWei} wei`);
  const gstatus = await dispatch("gasless.status", {});
  t("gasless.status", Number(gstatus.treasuryWei) < 10_000_000_000_000_000_000 && gstatus.settlements.length >= 1 && gstatus.settlements.every((s: any) => s.status === "SIMULATED"), `treasury=${gstatus.treasuryWei} ops=${gstatus.opsCount}`);

  // intent pipeline (EVM)
  const intent = await dispatch("intent.submit", { a: 100, b: 200 });
  const evmVal = parseInt(intent.evm.returned.slice(2).slice(-8), 16);
  t("intent.submit evm", intent.evm.gasUsed > 20 && evmVal === 200, `gas=${intent.evm.gasUsed} returned=${intent.evm.returned}`);
  t("intent.submit pipeline", intent.settlement.pipeline.every((p: any) => p.ok), `tx=${intent.settlement.txHash.slice(0, 16)}…`);
  const v2 = await dispatch("proof.verify", { receiptId: intent.receipt.id });
  t("intent receipt verify (DATA-INTEGRITY)", v2.valid === true && v2.mode === "DATA-INTEGRITY", v2.reason ?? v2.commitment?.slice(0, 16));

  // ledger
  const ledger = await dispatch("ledger.list", {});
  t("ledger.list", ledger.claims.length >= 2, `${ledger.claims.length} claims`);

  // mesh + status + adapters + mcp
  const mesh = await dispatch("mesh.snapshot", {});
  t("mesh.snapshot", mesh.provers.length === 12 && mesh.backends.length === 7, `round=${mesh.round}`);
  const status = await dispatch("status.cluster", {});
  t("status.cluster", status.proofsGenerated >= 3 && status.claims >= 2, `receipts=${status.proofsGenerated} claims=${status.claims} treasury=${status.paymasterTreasuryWei}`);
  const adapters = await dispatch("adapters.list", {});
  t("adapters.list", !!adapters.airllmDemo.chosenBackend, `airllm chose ${adapters.airllmDemo.chosenBackend}`);
  const mini = await dispatch("adapter.evm", {});
  t("adapter.evm", mini.receipt.kind === "AIR-STARK" && /^0xcafe[0-9a-f]{60}$/.test(mini.result.returned));
  const llm = await dispatch("adapter.airllm", { prompt: "route: billing invoice → strongest prover", routingTable: ["winterfell", "stwo"] });
  t("adapter.airllm", llm.receipt.kind === "AIR-STARK" && /^0x[0-9a-f]{64}$/.test(llm.result.commitment));
  for (const { receipt } of [mini, llm]) {
    const checked = await dispatch("proof.verify", { receiptId: receipt.id });
    const altered = await dispatch("proof.verify", { receiptId: receipt.id, tamper: true });
    t(`${receipt.backend} verification and tamper rejection`, checked.valid === true && altered.originalValid === true && altered.tamperedValid === false);
  }
  const mcpList = await dispatch("mcp.list", {});
  t("mcp.list", ["airzk_evm", "airzk_airllm", "airzk_programs", "airzk_save_program", "airzk_run_program"].every((name) => mcpList.tools.some((tool: { name: string }) => tool.name === name)), `${mcpList.tools.length} tools`);
  const mcpCall = await dispatch("mcp.call", { tool: "airzk_status", args: {} });
  t("mcp.call", mcpCall.tool === "airzk_status" && mcpCall.result.version.includes("0.1.0"), mcpCall.result.health);

  // records (settings persistence)
  await db.airzkSetting.deleteMany({ where: { slot: "primary" } });
  const created = await dispatch("records.create", { collection: "airzk_settings", value: { hostname: "zkvm.host", accent: "#FFC24B" } });
  const listed = await dispatch("records.list", { collection: "airzk_settings" });
  t("records persistence", listed.records.length === 1 && listed.records[0].value.hostname === "zkvm.host", `id=${created.id}`);

  // custom program registry (.zkasm authored by the operator)
  const saved = await dispatch("program.save", {
    name: "triple_7",
    src: "; triple 7 → 21\n.init r0=7, r1=3\n  MUL r0, r0, r1\n  HALT",
  });
  t("program.save", saved.saved === true && saved.name === "triple_7.airzk" && saved.result.r0 === 21, `name=${saved.name} steps=${saved.steps}`);
  const plist = await dispatch("program.list", {});
  t("program.list", plist.programs.some((p: any) => p.name === "triple_7.airzk" && p.origin === "user") && plist.programs.length >= 4, `${plist.programs.length} programs`);
  const runSaved = await dispatch("program.run", { name: "triple_7" });
  t("program.run by name", runSaved.ok === true && runSaved.result.r0 === 21 && runSaved.program.origin === "user" && runSaved.constraints === "33/33", `steps=${runSaved.steps} origin=${runSaved.program.origin}`);
  const runBuiltin = await dispatch("program.run", { name: "gcd" });
  t("program.run builtin by name", runBuiltin.ok === true && runBuiltin.program.name === "gcd.airzk" && runBuiltin.program.origin === "builtin", `steps=${runBuiltin.steps}`);
  const provSaved = await dispatch("program.prove", { name: "triple_7", backend: "stwo" });
  t("program.prove by name", provSaved.receipt.label === "triple_7.airzk" && provSaved.receipt.sizeBytes > 0 && provSaved.program.origin === "user", `${provSaved.receipt.sizeBytes}B ${provSaved.receipt.backend}`);
  const verSaved = await dispatch("proof.verify", { receiptId: provSaved.receipt.id });
  t("saved program proof verifies", verSaved.valid === true && verSaved.constraintsPassed === 33, `verifyMs=${verSaved.verifyMs}`);
  const verTamperSaved = await dispatch("proof.verify", { receiptId: provSaved.receipt.id, tamper: true });
  t("saved program tamper rejected", verTamperSaved.tamperedValid === false, verTamperSaved.rejection);
  const loaded = await dispatch("program.load", { name: "triple_7" });
  t("program.load", loaded.src.includes("MUL") && loaded.origin === "user" && loaded.name === "triple_7.airzk", `${loaded.src.length} chars`);
  const afterList = await dispatch("program.list", {});
  const tripleRow = afterList.programs.find((p: any) => p.name === "triple_7.airzk");
  t("program.list run/prove counters", tripleRow.runs >= 1 && tripleRow.proves >= 1, `runs=${tripleRow.runs} proves=${tripleRow.proves}`);
  let saveThrew = false;
  try { await dispatch("program.save", { name: "broken", src: ".init r0=1\n  ADD r0, r0, r0" }); } catch (e: any) { saveThrew = /HALT/.test(e.message); }
  t("program.save rejects invalid program", saveThrew);
  let unknownThrew = false;
  try { await dispatch("program.run", { name: "no_such_program" }); } catch (e: any) { unknownThrew = /unknown program/.test(e.message); }
  t("program.run unknown name throws", unknownThrew);
  const mcpProgs = await dispatch("mcp.call", { tool: "airzk_programs", args: {} });
  t("mcp airzk_programs", Array.isArray(mcpProgs.result.programs) && mcpProgs.result.programs.length >= 4, `${mcpProgs.result.programs.length} programs`);
  const mcpSave = await dispatch("mcp.call", { tool: "airzk_save_program", args: { name: "mcp_double", src: "; double 5 → 10\n.init r0=5, r1=2\n  MUL r0, r0, r1\n  HALT" } });
  t("mcp airzk_save_program", mcpSave.result.saved === true && mcpSave.result.result.r0 === 10, mcpSave.result.name);
  const del = await dispatch("program.delete", { name: "triple_7" });
  t("program.delete", del.deleted === "triple_7.airzk");
  await dispatch("program.delete", { name: "mcp_double" });

  // error paths
  let threw = false;
  try { await dispatch("program.prove", { src: ".init r0=1\n  ADD r0, r0, r0" }); } catch (e: any) { threw = /HALT/.test(e.message); }
  t("bad program throws", threw);
  let threw2 = false;
  try { await dispatch("nonexistent_action", {}); } catch { threw2 = true; }
  t("unknown action throws", threw2);

  console.log(normal({}).toString() === "{}" ? "" : "");
  console.log(failed === 0 ? "\nALL API TESTS PASSED" : `\n${failed} API TEST(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("FATAL", e); process.exit(1); });
