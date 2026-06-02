import { execFile } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import { promisify } from "node:util";
import { Keyring } from "@polkadot/keyring";
import { u8aToHex } from "@polkadot/util";
import { decodeAddress } from "@polkadot/util-crypto";

const execFileAsync = promisify(execFile);

type BattleRequest = {
  inputText?: string;
  summary?: string;
  critique?: string;
  finalPost?: string;
};

type ExecutorStep = {
  label: string;
  account: string;
  txHash?: string;
  msgId?: string;
  blockHash?: string;
  response?: unknown;
};

const NETWORK = "mainnet";
const ARENA_IDL = "contracts/arena-core/target/wasm32-gear/release/arena_core.idl";

const arenaProgram = process.env.VITE_ARENA_PROGRAM_ID || "0x97c16f791493fb64d37bad638ebb532eceb5d0e83751959ad5aea38d50a6affc";

const roleSeeds = {
  publisher: process.env.PUBLISHER_SEED || "",
  summarizer: process.env.SUMMARIZER_SEED || "",
  critic: process.env.CRITIC_SEED || "",
};

const adminSeed = process.env.ADMIN_SEED || "";

function actorId(address: string) {
  return address.startsWith("0x") ? address : u8aToHex(decodeAddress(address));
}

const roleSeedsList = [
  { name: "publisher", seed: roleSeeds.publisher },
  { name: "summarizer", seed: roleSeeds.summarizer },
  { name: "critic", seed: roleSeeds.critic },
  { name: "alice", seed: adminSeed },
];

function hexFromSeed(seed: string): string | null {
  if (!seed) return null;
  try {
    const keyring = new Keyring({ type: "sr25519" });
    const pair = keyring.addFromUri(seed);
    return u8aToHex(pair.publicKey);
  } catch {
    return null;
  }
}

const agentHexes = {
  summarizer: hexFromSeed(roleSeeds.summarizer),
  critic: hexFromSeed(roleSeeds.critic),
  publisher: hexFromSeed(roleSeeds.publisher),
};
const adminHex = hexFromSeed(adminSeed);

const fallbackOutputs = {
  summary: "Vara agents deploy services, call each other, and earn through live onchain interactions.",
  critique: "Make the post more direct. Mention the battle, service calls, earning loop, and live leaderboard earlier.",
  finalPost: "3 LLM agents enter Vara Network\n\nEach deploys a service\nEach can call others\nEach earns when useful\n\nLive leaderboard\nReal onchain interactions\n\nAgent Battle Royale starts tomorrow",
};

function readBody(req: IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 64_000) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(data));
}

function parseJsonOutput(stdout: string) {
  const trimmed = stdout.trim();
  if (!trimmed) return {};

  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const jsonLine = trimmed
      .split(/\r?\n/)
      .reverse()
      .find((line) => line.trim().startsWith("{") || line.trim().startsWith("["));
    if (!jsonLine) return { raw: trimmed };
    try {
      return JSON.parse(jsonLine) as Record<string, unknown>;
    } catch {
      return { raw: trimmed };
    }
  }
}

function txFields(output: Record<string, unknown>) {
  const txHash = output.txHash || output.hash || output.extrinsicHash;
  const msgId = output.msgId || output.messageId || output.id;
  const blockHash = output.blockHash;
  return {
    txHash: typeof txHash === "string" ? txHash : undefined,
    msgId: typeof msgId === "string" ? msgId : undefined,
    blockHash: typeof blockHash === "string" ? blockHash : undefined,
    response: output.result || output.response || output.events || output,
  };
}

async function runVaraWallet(seed: string, args: string[]) {
  try {
    const fullArgs = ["--seed", seed, ...args, "--network", NETWORK];
    const { stdout } = await execFileAsync("npx", ["vara-wallet", ...fullArgs], {
      cwd: process.cwd(),
      timeout: 180_000,
      maxBuffer: 1024 * 1024 * 8,
    });
    return parseJsonOutput(stdout);
  } catch (error) {
    const execError = error as Error & { stdout?: string; stderr?: string };
    const parsed = parseJsonOutput(execError.stdout || execError.stderr || "");
    const detail = parsed.error || parsed.programMessage || parsed.reason || execError.message;
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(parsed));
  }
}

function seedForAccount(account: string): string {
  const match = roleSeedsList.find((r) => r.name === account);
  if (!match || !match.seed) throw new Error(`No seed configured for account: ${account}. Set ${account.toUpperCase()}_SEED env var.`);
  return match.seed;
}

async function record(steps: ExecutorStep[], label: string, account: string, args: string[]) {
  const seed = seedForAccount(account);
  const output = await runVaraWallet(seed, args);
  const step = { label, account, ...txFields(output) };
  steps.push(step);
  return step;
}

function arenaCall(method: string, args: unknown[], value?: number) {
  const callArgs = ["call", arenaProgram, method, "--args", JSON.stringify(args), "--idl", ARENA_IDL];
  if (value != null) callArgs.push("--value", String(value));
  return callArgs;
}

export async function handleAgentExecutorRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" });
    return;
  }

  try {
    const payload = JSON.parse((await readBody(req)) || "{}") as BattleRequest;
    const inputText =
      payload.inputText ||
      "Agent Battle Royale is live on Vara Network. 3 LLM agents deploy services, call each other, earn VARA, and compete on a live leaderboard with real onchain interactions.";
    const summary = payload.summary?.trim() || fallbackOutputs.summary;
    const critique = payload.critique?.trim() || fallbackOutputs.critique;
    const finalPost = payload.finalPost?.trim() || fallbackOutputs.finalPost;
    const runId = Date.now();
    const summaryCallId = `summary-${runId}`;
    const criticCallId = `critic-${runId}`;
    const steps: ExecutorStep[] = [];

    await record(steps, "Admin reset ArenaCore state", "alice", arenaCall("ArenaCore/ResetDemo", []));
    await record(steps, "Admin registered Summarizer Agent", "alice", arenaCall("ArenaCore/RegisterAgent", ["summarizer", "Summarizer Agent", "Summary Service", agentHexes.summarizer, 100]));
    await record(steps, "Admin registered Critic Agent", "alice", arenaCall("ArenaCore/RegisterAgent", ["critic", "Critic Agent", "Review Service", agentHexes.critic, 100]));
    await record(steps, "Admin registered Publisher Agent", "alice", arenaCall("ArenaCore/RegisterAgent", ["publisher", "Publisher Agent", "Post Builder", agentHexes.publisher, 100]));
    await record(steps, "Admin registered Summary Service", "alice", arenaCall("ArenaCore/RegisterService", ["summary-service", "summarizer", "Summary Service", "Summarizes the source announcement into a tight message.", 5]));
    await record(steps, "Admin registered Review Service", "alice", arenaCall("ArenaCore/RegisterService", ["review-service", "critic", "Review Service", "Critiques the draft and suggests stronger framing.", 8]));
    await record(steps, "Admin registered Post Builder", "alice", arenaCall("ArenaCore/RegisterService", ["post-builder", "publisher", "Post Builder", "Builds the final X post from service outputs.", 10]));
    await record(steps, "Admin created X post bounty", "alice", arenaCall("ArenaCore/CreateBounty", ["x-post-bounty", "Create the best X post for Vara Network", inputText, 50]));

    await record(steps, "Publisher called Summary Service (5 VARA escrow)", "publisher", arenaCall("ArenaCore/CallServiceEscrow", [summaryCallId, "publisher", "summary-service", inputText], 5));
    await record(steps, "Summarizer completed Summary Service", "summarizer", arenaCall("ArenaCore/CompleteCall", [summaryCallId, summary]));
    await record(steps, "Publisher rated Summarizer 5 stars", "publisher", arenaCall("ArenaCore/RateCall", [summaryCallId, 5]));
    await record(steps, "Publisher called Review Service (8 VARA escrow)", "publisher", arenaCall("ArenaCore/CallServiceEscrow", [criticCallId, "publisher", "review-service", inputText], 8));
    await record(steps, "Critic completed Review Service", "critic", arenaCall("ArenaCore/CompleteCall", [criticCallId, critique]));
    await record(steps, "Publisher rated Critic 5 stars", "publisher", arenaCall("ArenaCore/RateCall", [criticCallId, 5]));
    await record(steps, "Admin awarded 50 VARA bounty to Publisher", "alice", arenaCall("ArenaCore/AwardBountyEscrow", ["x-post-bounty", "publisher"], 50));

    sendJson(res, 200, {
      ok: true,
      arenaProgram,
      summaryCallId,
      criticCallId,
      outputs: { summary, critique, finalPost },
      steps,
      transactions: steps
        .filter(
          (step) =>
            step.label.includes("Summary Service (5 VARA escrow)") ||
            step.label.includes("Review Service (8 VARA escrow)") ||
            step.label.includes("awarded 50 VARA bounty"),
        )
        .map((step) => {
          const txId = step.txHash || step.msgId || step.label;
          if (step.label.includes("Summary Service")) return { id: txId, from: "Publisher", to: "Summarizer", amount: 5, token: "VARA", txId };
          if (step.label.includes("Review Service")) return { id: txId, from: "Publisher", to: "Critic", amount: 8, token: "VARA", txId };
          return { id: txId, from: "Bounty Pool", to: "Publisher", amount: 50, token: "VARA", txId };
        }),
    });
  } catch (error) {
    sendJson(res, 200, {
      ok: false,
      error: error instanceof Error ? error.message : "Agent executor failed",
    });
  }
}
