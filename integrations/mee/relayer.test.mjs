import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import { getDefaultMeeGasTank, getDefaultMEENetworkUrl } from "@biconomy/abstractjs";
import { concatHex, encodeAbiParameters, encodeFunctionData, keccak256, pad, parseAbi, toHex, toBytes } from "viem";
import { entryPoint07Address, getUserOperationHash } from "viem/account-abstraction";
import { includedOperation, settlementCall, validateQuote } from "./relayer.mjs";

const address = (b) => `0x${b.repeat(20)}`;
const word = (b) => `0x${b.repeat(32)}`;
const registry = address("11"), sender = address("22"), paymaster = address("33");
const claims = [word("44")], key = word("55"), tx = word("66"), supertransaction = word("77");
const gasTank = getDefaultMeeGasTank(true);
const proof = "0x4388a21c" + "00".repeat(352); // Serial format fixture for the RPC double.
const digest = keccak256(encodeAbiParameters(
  [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "bytes32[]" }],
  [keccak256(toBytes("AirZk/AttestedVerifier/v1")), 11155111n, registry, claims],
));
const registryAbi = parseAbi([
  "function attest(bytes32[] claims, bytes proof)",
  "function programVKey() view returns (bytes32)",
  "function attested(bytes32 claim) view returns (bool)",
]);
const calldata = encodeFunctionData({ abi: registryAbi, functionName: "attest", args: [claims, proof] });
const preflight = { chain_id: 11155111, registry, calldata, batch_digest: digest };
const callData = "0x1234";
const unpacked = {
  sender, callData, nonce: 0n, callGasLimit: 500000n, verificationGasLimit: 100000n,
  preVerificationGas: 50000n, maxFeePerGas: 10n, maxPriorityFeePerGas: 2n,
  signature: "0x", paymaster, paymasterVerificationGasLimit: 20000n,
  paymasterPostOpGasLimit: 10000n, paymasterData: "0xaabb",
};
const userOpHash = getUserOperationHash({
  userOperation: unpacked, chainId: 11155111, entryPointAddress: entryPoint07Address, entryPointVersion: "0.7",
});
const quote = {
  hash: supertransaction, paymentInfo: { sponsored: true, sender: gasTank.address,
    chainId: gasTank.chainId, token: gasTank.token, sponsorshipUrl: getDefaultMEENetworkUrl(true) },
  userOps: [
    { chainId: gasTank.chainId, userOp: { sender: gasTank.address } },
    { chainId: 11155111, userOpHash, userOp: { ...unpacked, initCode: "0x",
      paymasterAndData: concatHex([paymaster, toHex(20000n, { size: 16 }), toHex(10000n, { size: 16 }), "0xaabb"]) } },
  ],
};
const operation = { hash: userOpHash, sender, paymaster, entry_point: entryPoint07Address };
const submission = { supertransaction, operation };
const status = { itxHash: supertransaction, userOps: [
  { chainId: 11155111, userOpHash, executionData: tx, executionStatus: "MINED_SUCCESS", isConfirmed: true },
] };

test("Nexus quote binds calldata, operation hash and the staging gas tank", () => {
  assert.deepEqual(settlementCall(preflight), { to: registry, data: calldata, value: 0n });
  assert.deepEqual(validateQuote(quote, sender, callData, "0x"), operation);
  for (const [modify, error] of [
    [(q) => { q.userOps[1].userOp.callData = "0x99"; }, /changes/],
    [(q) => { q.userOps[1].userOpHash = word("88"); }, /hash differs/],
    [(q) => { q.paymentInfo.sender = sender; }, /gas tank/],
    [(q) => { q.userOps[1].userOp.paymasterAndData = "0x"; }, /no paymaster/],
    [(q) => { q.userOps.push(q.userOps[1]); }, /one settlement/],
  ]) {
    const altered = structuredClone(quote);
    modify(altered);
    assert.throws(() => validateQuote(altered, sender, callData, "0x"), error);
  }
  const deploying = structuredClone(quote);
  deploying.userOps[1].userOp.initCode = "0x12";
  assert.throws(() => validateQuote(deploying, sender, callData, "0x12"), /deployment verification gas/);
});

test("MEE receipt requires the quoted operation and a confirmed transaction", () => {
  assert.deepEqual(includedOperation(status, submission), { ...operation, transaction: tx });
  const pending = structuredClone(status);
  pending.userOps[0].isConfirmed = false;
  assert.equal(includedOperation(pending, submission), null);
  pending.userOps[0].executionStatus = "FAILED";
  pending.userOps[0].executionError = "AA13 initCode failed or OOG";
  assert.throws(() => includedOperation(pending, submission), /AA13/);
  assert.throws(() => includedOperation({ ...status, itxHash: word("88") }, submission), /another/);
});

test("canonical confirmation rejects a missing event, claim state, or sponsor", async (t) => {
  const executable = process.env.AIRZK_BIN;
  if (!executable) { t.skip("set AIRZK_BIN to the compiled AirZk CLI"); return; }
  const dir = await mkdtemp(join(tmpdir(), "airzk-mee-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const batchFile = join(dir, "batch.json"), operationFile = join(dir, "operation.json");
  const accountCall = encodeFunctionData({
    abi: parseAbi(["function execute(address target, uint256 value, bytes data)"]),
    functionName: "execute", args: [registry, 0n, calldata],
  });
  await writeFile(batchFile, JSON.stringify({ chain: "0xaa36a7", registry, claims, digest, proof,
    program_vkey: key, calldata: accountCall, verified_on_chain: false }));
  await writeFile(operationFile, JSON.stringify(includedOperation(status, submission)));
  let emitBatch = true, stored = true, payer = paymaster, validSeal = true;
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { method, params, id } = JSON.parse(Buffer.concat(chunks));
      let result;
      if (method === "eth_chainId") result = "0xaa36a7";
      else if (method === "eth_getCode") result = "0x6000";
      else if (method === "eth_call") {
        assert.equal(params[0].to, registry);
        const data = params[0].data;
        if (data === encodeFunctionData({ abi: registryAbi, functionName: "programVKey" })) result = key;
        else if (data === calldata) {
          if (!validSeal) { res.end(JSON.stringify({ jsonrpc: "2.0", id, error: { code: 3 } })); return; }
          result = "0x";
        } else {
          assert.equal(data, encodeFunctionData({ abi: registryAbi, functionName: "attested", args: claims }));
          assert.equal(params[1], "0x42");
          result = pad(stored ? "0x01" : "0x00");
        }
      } else {
        assert.equal(method, "eth_getTransactionReceipt");
        assert.deepEqual(params, [tx]);
        result = { transactionHash: tx, status: "0x1", blockNumber: "0x42", logs: [
          ...(emitBatch ? [{ address: registry,
            topics: [keccak256(toBytes("BatchAttested(bytes32,uint256)")), digest], data: pad("0x01") }] : []),
          { address: entryPoint07Address,
            topics: [keccak256(toBytes("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)")),
              userOpHash, pad(sender), pad(payer)],
            data: encodeAbiParameters(
              [{ type: "uint256" }, { type: "bool" }, { type: "uint256" }, { type: "uint256" }],
              [0n, true, 100n, 200n]) },
        ] };
      }
      res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
    } catch (error) {
      res.writeHead(500).end(String(error));
    }
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => server.close());
  const run = async (command, ...args) => {
    const rpc = `http://127.0.0.1:${server.address().port}`;
    return JSON.parse((await promisify(execFile)(executable, [command, "--rpc", rpc, batchFile, ...args])).stdout);
  };
  assert.deepEqual(await run("prepare-mee"), preflight);
  assert.equal((await run("confirm-mee", operationFile)).verified_on_chain, true);
  validSeal = false;
  await assert.rejects(run("prepare-mee"), /eth_call/);
  emitBatch = false;
  await assert.rejects(run("confirm-mee", operationFile), /batch event missing/);
  emitBatch = true;
  stored = false;
  await assert.rejects(run("confirm-mee", operationFile), /claim missing/);
  stored = true;
  payer = address("00");
  await assert.rejects(run("confirm-mee", operationFile), /paymaster differs/);
});
