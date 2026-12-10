import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  createMeeClient, getDefaultMeeGasTank, getDefaultMEENetworkApiKey,
  getDefaultMEENetworkUrl, getMEEVersion, MEEVersion, toMultichainNexusAccount,
} from "@biconomy/abstractjs";
import { concatHex, hashTypedData, http, isAddress, slice, size, toFunctionSelector } from "viem";
import { toAccount } from "viem/accounts";
import { entryPoint07Address, getUserOperationHash } from "viem/account-abstraction";
import { sepolia } from "viem/chains";

const STAGING = getDefaultMEENetworkUrl(true);
const GAS_TANK = getDefaultMeeGasTank(true);
const STAGING_KEY = getDefaultMEENetworkApiKey(true);
const SELECTOR = toFunctionSelector("attest(bytes32[],bytes)");
// Counterfactual deployment shares verification gas with account validation.
const DEPLOYMENT_VERIFICATION_GAS = 750_000n;

const same = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
const hash = (v) => typeof v === "string" && /^0x[0-9a-f]{64}$/i.test(v);
const hex = (v) => typeof v === "string" && /^0x(?:[0-9a-f]{2})*$/i.test(v);

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

export function settlementCall(preflight) {
  requireValue(preflight.chain_id === sepolia.id && isAddress(preflight.registry), "invalid Sepolia registry call");
  requireValue(hash(preflight.batch_digest), "invalid batch digest");
  requireValue(hex(preflight.calldata) && preflight.calldata.startsWith(SELECTOR), "expected AirZk attest calldata");
  return { to: preflight.registry, value: 0n, data: preflight.calldata };
}

function operationHash(op) {
  const packed = op.paymasterAndData;
  const factory = op.initCode === "0x" ? {} : {
    factory: slice(op.initCode, 0, 20), factoryData: slice(op.initCode, 20),
  };
  return getUserOperationHash({
    chainId: sepolia.id, entryPointAddress: entryPoint07Address, entryPointVersion: "0.7",
    userOperation: {
      sender: op.sender, callData: op.callData, nonce: BigInt(op.nonce),
      callGasLimit: BigInt(op.callGasLimit), verificationGasLimit: BigInt(op.verificationGasLimit),
      preVerificationGas: BigInt(op.preVerificationGas), maxFeePerGas: BigInt(op.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(op.maxPriorityFeePerGas), signature: "0x",
      paymaster: slice(packed, 0, 20),
      paymasterVerificationGasLimit: BigInt(slice(packed, 20, 36)),
      paymasterPostOpGasLimit: BigInt(slice(packed, 36, 52)),
      paymasterData: slice(packed, 52), ...factory,
    },
  });
}

export function validateQuote(quote, sender, expectedCall, initCode) {
  requireValue(hash(quote.hash), "invalid supertransaction hash");
  const payment = quote.paymentInfo;
  requireValue(payment?.sponsored === true && same(payment.sender, GAS_TANK.address)
    && Number(payment.chainId) === GAS_TANK.chainId && same(payment.token, GAS_TANK.token)
    && payment.sponsorshipUrl === STAGING, "quote does not use the shared staging gas tank");
  requireValue(quote.userOps?.length === 2, "expected one payment slot and one settlement operation");
  const [paymentOp, settlement] = quote.userOps;
  requireValue(same(paymentOp.userOp?.sender, GAS_TANK.address)
    && Number(paymentOp.chainId) === GAS_TANK.chainId, "unexpected MEE payment operation");
  const op = settlement.userOp;
  requireValue(Number(settlement.chainId) === sepolia.id && same(op?.sender, sender)
    && same(op.callData, expectedCall) && same(op.initCode, initCode)
    && !settlement.eip7702Auth && !settlement.sessionDetails && !settlement.isCleanUpUserOp,
  "quote changes the AirZk settlement operation");
  if (initCode !== "0x") {
    requireValue(BigInt(op.verificationGasLimit) >= DEPLOYMENT_VERIFICATION_GAS,
      "quote reduced the Nexus deployment verification gas");
  }
  requireValue(hex(op.paymasterAndData) && size(op.paymasterAndData) >= 52, "settlement operation has no paymaster");
  const paymaster = slice(op.paymasterAndData, 0, 20);
  requireValue(!/^0x0+$/i.test(paymaster), "settlement paymaster address is zero");
  requireValue(hash(settlement.userOpHash) && same(operationHash(op), settlement.userOpHash),
    "quoted settlement operation hash differs from its calldata and fields");
  return { hash: settlement.userOpHash, sender, paymaster, entry_point: entryPoint07Address };
}

export function includedOperation(receipt, submission) {
  requireValue(same(receipt.itxHash, submission.supertransaction), "receipt references another supertransaction");
  const op = receipt.userOps?.find((item) => same(item.userOpHash, submission.operation.hash));
  requireValue(op && Number(op.chainId) === sepolia.id, "settlement operation is missing from the MEE receipt");
  if (op.executionStatus === "FAILED" || (op.executionStatus === "MINED_FAIL" && op.isConfirmed === true)) {
    const code = typeof op.executionError === "string" ? op.executionError.match(/\bAA\d{2}\b/)?.[0] : undefined;
    throw new Error(code ? `MEE settlement failed (${code})` : "MEE settlement failed");
  }
  if (op.isConfirmed !== true || !["SUCCESS", "MINED_SUCCESS"].includes(op.executionStatus)) return null;
  requireValue(hash(op.executionData), "confirmed MEE operation has no transaction hash");
  return { ...submission.operation, transaction: op.executionData };
}

function castSigner() {
  const name = process.env.AIRZK_MEE_ACCOUNT;
  requireValue(name, "set AIRZK_MEE_ACCOUNT to a local Foundry account");
  const options = ["--account", name];
  if (process.env.AIRZK_MEE_PASSWORD_FILE) options.push("--password-file", process.env.AIRZK_MEE_PASSWORD_FILE);
  const cast = (...args) => execFileSync(process.env.AIRZK_CAST ?? "cast",
    ["wallet", ...args, ...options], { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] }).trim();
  const unsupported = () => { throw new Error("AirZk authorizes only MEE typed-data signatures"); };
  return toAccount({
    address: cast("address"), signMessage: unsupported, signTransaction: unsupported,
    signTypedData: async (payload) => cast("sign", "--no-hash", hashTypedData(payload)),
  });
}

async function stagingRead(path) {
  const response = await fetch(STAGING + path, {
    headers: { "x-api-key": STAGING_KEY }, signal: AbortSignal.timeout(15000),
  });
  requireValue(response.ok, `staging endpoint returned HTTP ${response.status}`);
  return response.json();
}

async function submit(preflight, trackingPath) {
  const call = settlementCall(preflight);
  const rpc = process.env.AIRZK_SETTLEMENT_RPC;
  requireValue(rpc, "set AIRZK_SETTLEMENT_RPC");
  const account = await toMultichainNexusAccount({
    signer: castSigner(),
    chainConfigurations: [{
      chain: sepolia, transport: http(rpc, { retryCount: 0, timeout: 15000 }),
      version: getMEEVersion(MEEVersion.V2_2_3),
    }],
  });
  const deployment = account.deploymentOn(sepolia.id, true);
  requireValue(await deployment.publicClient.getChainId() === sepolia.id, "expected Sepolia execution RPC");
  requireValue(same(deployment.entryPoint.address, entryPoint07Address), "expected EntryPoint v0.7");
  const mee = await createMeeClient({ account, url: STAGING, apiKey: STAGING_KEY, isDebugMode: false });
  const sender = account.addressOn(sepolia.id, true);
  const factory = await deployment.getFactoryArgs();
  const initCode = factory.factory ? concatHex([factory.factory, factory.factoryData ?? "0x"]) : "0x";
  const quote = await mee.getQuote({
    instructions: [{ chainId: sepolia.id, calls: [call] }], batch: false,
    ...(initCode === "0x" ? {} : { verificationGasLimit: DEPLOYMENT_VERIFICATION_GAS }),
    sponsorship: true, sponsorshipOptions: { url: STAGING, gasTank: GAS_TANK },
  });
  const operation = validateQuote(quote, sender, await deployment.encodeCalls([call]), initCode);
  const signedQuote = await mee.signQuote({ quote });
  const tracking = { supertransaction: quote.hash, batch_digest: preflight.batch_digest, operation };
  // Write the hash before submission so a lost response does not require sending again.
  await writeFile(trackingPath, JSON.stringify(tracking, null, 2) + "\n", { flag: "wx", mode: 0o600, flush: true });
  const accepted = await mee.executeSignedQuote({ signedQuote });
  requireValue(same(accepted.hash, quote.hash), "staging returned a different supertransaction hash");
  return tracking;
}

async function main([action, input, output]) {
  if (action === "check") {
    const info = await stagingRead("/info");
    requireValue(info.supportedChains.some(({ chainId }) => Number(chainId) === sepolia.id),
      "staging does not advertise Sepolia");
    return { sepolia_supported: true, gas_tank: GAS_TANK.address, gas_tank_chain_id: GAS_TANK.chainId };
  }
  requireValue((action === "submit" && input && output) || (action === "receipt" && input && !output),
    "usage: relayer.mjs check | submit PREFLIGHT TRACKING | receipt TRACKING");
  const data = JSON.parse(await readFile(input, "utf8"));
  if (action === "submit") return submit(data, output);
  requireValue(hash(data.supertransaction), "invalid tracking hash");
  return includedOperation(await stagingRead("/explorer/" + data.supertransaction), data);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).then((value) => console.log(JSON.stringify(value, null, 2))).catch((error) => {
    const message = String(error?.message ?? "");
    const safe = /^[a-zA-Z0-9 .():/-]+$/.test(message) && message.length <= 120 && !message.includes("://");
    console.error("AirZk MEE: " + (safe ? message : "relayer request failed"));
    process.exitCode = 1;
  });
}
