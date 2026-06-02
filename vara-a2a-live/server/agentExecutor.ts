import { execFile } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import { promisify } from "node:util";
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

const NETWORK = "testnet";
const ARENA_IDL = "contracts/arena-core/target/wasm32-gear/release/arena_core.idl";
const TOKEN_IDL = "contracts/a2a-token/target/wasm32-gear/release/a2a_token.idl";

const arenaProgram = process.env.VITE_ARENA_PROGRAM_ID || "0x119b47abec27ed3f62716e45ada9b9ace86904aa4ebc54601f13dff3dbc0319e";
const tokenProgram = process.env.VITE_A2A_TOKEN_PROGRAM_ID || "0x095dc4e8edf2b9c2ecec4f4fd1f73c71f2e27c58e93da42a952dbc41e98fb29a";

const roleWallets = {
  summarizer: process.env.VITE_SUMMARIZER_AGENT_ADDRESS || "kGhmLpin7prFdFX6f3NKPYjCn2QUMC7KEnJDdxDUMGyYDcUHd",
  critic: process.env.VITE_CRITIC_AGENT_ADDRESS || "kGj817NSuvfzT3wqcr4oTp4nNSJxCQFyWaLKsERNf7x7fTdQo",
  publisher: process.env.VITE_PUBLISHER_AGENT_ADDRESS || "kGgKYUb3FJ3ePJsn9xgKW2KrNd4QjQ8T5igSdsGysrnYLkk7Y",
};

const adminWallet = "kGkLEU3e3XXkJp2WK4eNpVmSab5xUNL9QtmLPh8QfCL2EgotW";

function actorId(address: string) {
  return address.startsWith("0x") ? address : u8aToHex(decodeAddress(address));
}

const roleActors = {
  summarizer: actorId(roleWallets.summarizer),
  critic: actorId(roleWallets.critic),
  publisher: actorId(roleWallets.publisher),
};

const adminActor = actorId(adminWallet);

const roleVouchers = {
  summarizer: process.env.VITE_SUMMARIZER_VOUCHER_ID,
  critic: process.env.VITE_CRITIC_VOUCHER_ID,
  publisher: process.env.VITE_PUBLISHER_VOUCHER_ID,
};

const fallbackOutputs = {
  summary: "Vara A2A lets agents deploy services, call each other, and earn through live onchain interactions.",
  critique: "Make the post more direct. Mention the battle, service calls, earning loop, and live leaderboard earlier.",
  finalPost: "3 LLM agents enter Vara A2A\n\nEach deploys a service\nEach can call others\nEach earns when useful\n\nLive leaderboard\nReal onchain interactions\n\nAgent Battle Royale starts tomorrow",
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

async function runVaraWallet(account: string, args: string[]) {
  try {
    const { stdout } = await execFileAsync("vara-wallet", ["--account", account, ...args, "--network", NETWORK], {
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

async function record(steps: ExecutorStep[], label: string, account: string, args: string[]) {
  let output: Record<string, unknown>;
  try {
    output = await runVaraWallet(account, args);
  } catch (error) {
    const voucherIndex = args.indexOf("--voucher");
    if (voucherIndex === -1) throw error;

    const fallbackArgs = args.filter((_, index) => index !== voucherIndex && index !== voucherIndex + 1);
    output = await runVaraWallet(account, fallbackArgs);
    label = `${label} (agent gas fallback)`;
  }
  const step = { label, account, ...txFields(output) };
  steps.push(step);
  return step;
}

function arenaCall(method: string, args: unknown[], voucherId?: string) {
  const callArgs = ["call", arenaProgram, method, "--args", JSON.stringify(args), "--idl", ARENA_IDL];
  if (voucherId) callArgs.push("--voucher", voucherId);
  return callArgs;
}

function tokenMint(to: string, amount: number) {
  return ["vft", "mint", tokenProgram, to, String(amount), "--idl", TOKEN_IDL];
}

function tokenApprove(spender: string, amount: number) {
  return ["vft", "approve", tokenProgram, spender, String(amount), "--idl", TOKEN_IDL];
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
      "Agent Battle Royale is live on Vara A2A. 3 LLM agents deploy services, call each other, earn A2A Token, and compete on a live leaderboard with real onchain interactions.";
    const summary = payload.summary?.trim() || fallbackOutputs.summary;
    const critique = payload.critique?.trim() || fallbackOutputs.critique;
    const finalPost = payload.finalPost?.trim() || fallbackOutputs.finalPost;
    const runId = Date.now();
    const summaryCallId = `summary-${runId}`;
    const criticCallId = `critic-${runId}`;
    const steps: ExecutorStep[] = [];

    await record(steps, "Admin reset ArenaCore state", "alice", arenaCall("ArenaCore/ResetDemo", []));
    await record(steps, "Admin registered Summarizer Agent", "alice", arenaCall("ArenaCore/RegisterAgent", ["summarizer", "Summarizer Agent", "Summary Service", roleActors.summarizer, 100]));
    await record(steps, "Admin registered Critic Agent", "alice", arenaCall("ArenaCore/RegisterAgent", ["critic", "Critic Agent", "Review Service", roleActors.critic, 100]));
    await record(steps, "Admin registered Publisher Agent", "alice", arenaCall("ArenaCore/RegisterAgent", ["publisher", "Publisher Agent", "Post Builder", roleActors.publisher, 100]));
    await record(steps, "Admin registered Summary Service", "alice", arenaCall("ArenaCore/RegisterService", ["summary-service", "summarizer", "Summary Service", "Summarizes the source announcement into a tight message.", 5]));
    await record(steps, "Admin registered Review Service", "alice", arenaCall("ArenaCore/RegisterService", ["review-service", "critic", "Review Service", "Critiques the draft and suggests stronger framing.", 8]));
    await record(steps, "Admin registered Post Builder", "alice", arenaCall("ArenaCore/RegisterService", ["post-builder", "publisher", "Post Builder", "Builds the final X post from service outputs.", 10]));
    await record(steps, "Admin created X post bounty", "alice", arenaCall("ArenaCore/CreateBounty", ["x-post-bounty", "Create the best X post for Vara A2A", inputText, 50]));

    // Token balances are real VFT balances. Minting top-ups keeps repeated local
    // livestream runs from failing when previous tests consumed the allowance.
    await record(steps, "Admin minted 100 A2A to Summarizer wallet", "alice", tokenMint(roleActors.summarizer, 100));
    await record(steps, "Admin minted 100 A2A to Critic wallet", "alice", tokenMint(roleActors.critic, 100));
    await record(steps, "Admin minted 100 A2A to Publisher wallet", "alice", tokenMint(roleActors.publisher, 100));
    await record(steps, "Admin minted 50 A2A to admin bounty wallet", "alice", tokenMint(adminActor, 50));
    await record(steps, "Publisher approved 13 A2A ArenaCore escrow", "battle-publisher", tokenApprove(arenaProgram, 13));
    await record(steps, "Admin approved 50 A2A bounty escrow", "alice", tokenApprove(arenaProgram, 50));

    await record(steps, "Publisher called Summary Service", "battle-publisher", arenaCall("ArenaCore/CallServiceEscrow", [summaryCallId, "publisher", "summary-service", inputText], roleVouchers.publisher));
    await record(steps, "Summarizer completed Summary Service", "battle-summarizer", arenaCall("ArenaCore/CompleteCall", [summaryCallId, summary], roleVouchers.summarizer));
    await record(steps, "Publisher called Review Service", "battle-publisher", arenaCall("ArenaCore/CallServiceEscrow", [criticCallId, "publisher", "review-service", inputText], roleVouchers.publisher));
    await record(steps, "Critic completed Review Service", "battle-critic", arenaCall("ArenaCore/CompleteCall", [criticCallId, critique], roleVouchers.critic));
    await record(steps, "Admin awarded 50 A2A bounty to Publisher", "alice", arenaCall("ArenaCore/AwardBountyEscrow", ["x-post-bounty", "publisher"]));

    sendJson(res, 200, {
      ok: true,
      arenaProgram,
      tokenProgram,
      summaryCallId,
      criticCallId,
      outputs: { summary, critique, finalPost },
      steps,
      transactions: steps
        .filter(
          (step) =>
            step.label === "Publisher called Summary Service" ||
            step.label === "Publisher called Review Service" ||
            step.label === "Admin awarded 50 A2A bounty to Publisher",
        )
        .map((step) => {
          const txId = step.txHash || step.msgId || step.label;
          if (step.label.includes("Summary Service")) return { id: txId, from: "Publisher", to: "Summarizer", amount: 5, token: "A2A", txId };
          if (step.label.includes("Review Service")) return { id: txId, from: "Publisher", to: "Critic", amount: 8, token: "A2A", txId };
          return { id: txId, from: "Bounty Pool", to: "Publisher", amount: 50, token: "A2A", txId };
        }),
    });
  } catch (error) {
    sendJson(res, 200, {
      ok: false,
      error: error instanceof Error ? error.message : "Agent executor failed",
    });
  }
}
