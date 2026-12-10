// AirZk — bridge from terminal receipts to the Rust Winterfell provers.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { ProofReceiptData } from "./stark";

export const MINI_EVM = "airzk-mini-evm-v1";
export const RPO = "airzk-rpo-transcript-v1";
export const MINI_EVM_FIXTURE =
  "7fcafe004200000000112233445566778899aabbccddeeff00000bad00000000ff6000556000546000526020602060206000600060046012f15060206020f3";

const exec = promisify(execFile);
const encoder = new TextEncoder();
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const millis = (start: number) => Math.round((performance.now() - start) * 1000) / 1000;
const serializedHex = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("hex");

type EvmPublic = { steps: number; return_data: string | null; storage: string[] };
type EvmReceipt = { scheme: typeof MINI_EVM; proof_bytes: string; public_inputs: EvmPublic };
type Transcript = {
  kind: "inference_transcript";
  model: string;
  compression: null;
  inputTokens: number[];
  generatedTokens: number[];
  text: string;
  proof: null;
};
type SealedTranscript = { transcript: Transcript; commitment: string };
type RpoReceipt = { scheme: typeof RPO; commitment: string; proof_bytes: string };
type Statement =
  | { scheme: typeof MINI_EVM; bytecode: string; expected: EvmPublic }
  | { scheme: typeof RPO; sealed: SealedTranscript; expected: string };

function errorMessage(error: unknown) {
  const e = error as { stderr?: string; code?: string | number };
  if (e.code === "ENOENT") return "AirZk Rust CLI is unavailable";
  return e.stderr?.trim().slice(0, 400) || "AirZk Rust prover or verifier stopped";
}

async function cli<T>(...args: string[]): Promise<T> {
  const binary = process.env.AIRZK_BIN ?? "";
  if (!isAbsolute(binary)) throw new Error("Set AIRZK_BIN to the absolute path of the AirZk Rust CLI");
  const { stdout } = await exec(binary, args, {
    timeout: 45000, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", windowsHide: true,
  });
  return stdout.trim() ? JSON.parse(stdout) as T : undefined as T;
}

async function inTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "airzk-proof-"));
  try {
    return await fn(dir);
  } catch (error) {
    if ((error as { code?: unknown }).code !== undefined) throw new Error(errorMessage(error));
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function writeJson(path: string, value: unknown) {
  await writeFile(path, JSON.stringify(value), { mode: 0o600 });
}

export function isRustAir(backend: string) {
  return backend === MINI_EVM || backend === RPO;
}

function receipt(
  statement: Statement, label: string, proof: string, result: unknown,
  steps: number, traceRows: number, proveMs: number, verifyMs: number,
): ProofReceiptData {
  return {
    label, backend: statement.scheme, kind: "AIR-STARK",
    payloadKind: statement.scheme === MINI_EVM ? "evm" : "airllm",
    programHash: digest(JSON.stringify(statement)), steps, traceRows, proveMs, verifyMs,
    sizeBytes: proof.length / 2, proofHex: proof,
    publicInputsHex: statement.scheme === MINI_EVM ? serializedHex(statement.expected) : statement.expected.slice(2),
    merkleRoot: "", friRoot: "", result,
    constraints: statement.scheme === MINI_EVM ? 137 : 12,
    constraintsPassed: statement.scheme === MINI_EVM ? 137 : 12,
    queries: 40, l1Ready: false, securityBits: 0, layers: 0,
  };
}

export async function proveMiniEvm(bytecode: string, label: string) {
  const code = bytecode.trim().replace(/^0x/, "").toLowerCase();
  if (!/^(?:[a-f0-9]{2}){1,4224}$/.test(code)) throw new Error("Expected bounded Mini-EVM bytecode in hex");
  return inTemp(async (dir) => {
    const src = join(dir, "program.mevm"), proof = join(dir, "proof.json"), expectedFile = join(dir, "expected.json");
    await writeFile(src, code, { mode: 0o600 });
    const expected = await cli<EvmPublic>("run", src);
    await writeJson(expectedFile, expected);
    const started = performance.now();
    await cli("prove", src, "-o", proof);
    const proveMs = millis(started);
    const issued = JSON.parse(await readFile(proof, "utf8")) as EvmReceipt;
    if (issued.scheme !== MINI_EVM) throw new Error("Unexpected Mini-EVM proof scheme");
    const check = performance.now();
    if (!(await cli<{ verified: boolean }>("verify", src, proof, "--expected", expectedFile)).verified) {
      throw new Error("Mini-EVM proof verification failed");
    }
    const statement: Statement = { scheme: MINI_EVM, bytecode: code, expected };
    const rows = Math.max(8, 2 ** Math.ceil(Math.log2(expected.steps + 1)));
    return {
      receipt: receipt(statement, label, issued.proof_bytes, {
        returned: expected.return_data, storage: expected.storage, steps: expected.steps, bytecode: code,
      }, expected.steps, rows, proveMs, millis(check)),
      programSrc: JSON.stringify(statement),
    };
  });
}

export async function proveRoutingTranscript(
  model: string, weights: number[], prompt: string, routes: string[], chosen: string, label: string,
) {
  if (!Array.isArray(weights) || weights.length === 0 || weights.length > 512
    || weights.some((weight) => !Number.isInteger(weight) || weight < 0 || weight > 0xffff_ffff)) {
    throw new Error("Expected 1 to 512 unsigned weight values");
  }
  if (!Array.isArray(routes) || routes.length === 0 || routes.length > 32
    || routes.some((route) => typeof route !== "string" || route.length === 0 || route.length > 64)
    || !routes.includes(chosen) || encoder.encode(model).length > 256 || encoder.encode(prompt).length > 4096) {
    throw new Error("Invalid bounded routing transcript");
  }
  const transcript: Transcript = {
    kind: "inference_transcript", model, compression: null,
    inputTokens: weights, generatedTokens: [routes.indexOf(chosen)],
    text: JSON.stringify({ prompt, routes }), proof: null,
  };
  return inTemp(async (dir) => {
    const raw = join(dir, "transcript.json"), sealedFile = join(dir, "sealed.json"), proof = join(dir, "proof.json");
    await writeJson(raw, transcript);
    await cli("seal-transcript", raw, "-o", sealedFile);
    const sealed = JSON.parse(await readFile(sealedFile, "utf8")) as SealedTranscript;
    const started = performance.now();
    await cli("prove-transcript", sealedFile, "-o", proof);
    const proveMs = millis(started);
    const issued = JSON.parse(await readFile(proof, "utf8")) as RpoReceipt;
    if (issued.scheme !== RPO || issued.commitment !== sealed.commitment) throw new Error("Unexpected transcript proof");
    const check = performance.now();
    if (!(await cli<{ proof_verified: boolean }>(
      "verify-transcript", sealedFile, "--commitment", sealed.commitment, "--proof", proof,
    )).proof_verified) throw new Error("Transcript proof verification failed");
    const statement: Statement = { scheme: RPO, sealed, expected: sealed.commitment };
    const bytes = encoder.encode("AirZk/AirLLM/transcript/RPO256/v1").length + 17
      + encoder.encode(model).length + encoder.encode(transcript.text).length + 4 * (weights.length + 1);
    const steps = 8 * Math.ceil(bytes / 56);
    const rows = 2 ** Math.ceil(Math.log2(steps + 1));
    return {
      receipt: receipt(statement, label, issued.proof_bytes, {
        modelId: model, weightShards: weights.length, chosenBackend: chosen, routingTable: routes,
        commitment: sealed.commitment, scope: "RPO binding of the public routing transcript",
      }, steps, rows, proveMs, millis(check)),
      programSrc: JSON.stringify(statement),
    };
  });
}

export async function verifyRustAir(
  backend: string, programSrc: string, proofHex: string, publicInputsHex: string, tamper = false,
) {
  const statement = JSON.parse(programSrc) as Statement;
  if (!isRustAir(backend) || statement.scheme !== backend) throw new Error("Receipt engine differs from its statement");
  if (!/^(?:[0-9a-f]{2}){1,1048576}$/i.test(proofHex)) throw new Error("Invalid receipt proof bytes");
  const publicInputs = statement.scheme === MINI_EVM ? serializedHex(statement.expected) : statement.expected.slice(2);
  if (publicInputs !== publicInputsHex) throw new Error("Receipt public inputs differ from its stored statement");
  const started = performance.now();
  return inTemp(async (dir) => {
    const proofPath = join(dir, "proof.json");
    const inputPath = join(dir, statement.scheme === MINI_EVM ? "program.mevm" : "sealed.json");
    const verify = async (bytes: string) => {
      try {
        if (statement.scheme === MINI_EVM) {
          const expected = join(dir, "expected.json");
          await writeFile(inputPath, statement.bytecode, { mode: 0o600 });
          await writeJson(expected, statement.expected);
          await writeJson(proofPath, { scheme: backend, proof_bytes: bytes, public_inputs: statement.expected });
          return (await cli<{ verified: boolean }>("verify", inputPath, proofPath, "--expected", expected)).verified;
        }
        await writeJson(inputPath, statement.sealed);
        await writeJson(proofPath, { scheme: backend, proof_bytes: bytes, commitment: statement.expected });
        return (await cli<{ proof_verified: boolean }>(
          "verify-transcript", inputPath, "--commitment", statement.expected, "--proof", proofPath,
        )).proof_verified;
      } catch (error) {
        // Only a verifier rejection counts as an invalid proof. Missing or timed-out processes fail the request.
        if ((error as { code?: unknown }).code === 1) return false;
        throw error;
      }
    };
    const valid = await verify(proofHex);
    if (!tamper) return { mode: "RUST-AIR", valid, verifyMs: millis(started) };
    const changed = Buffer.from(proofHex, "hex");
    changed[Math.floor(changed.length / 2)] ^= 1;
    const tamperedValid = await verify(changed.toString("hex"));
    return { mode: "soundness-probe", originalValid: valid, tamperedValid,
      rejection: tamperedValid ? undefined : "Winterfell rejected the altered proof", verifyMs: millis(started) };
  });
}
