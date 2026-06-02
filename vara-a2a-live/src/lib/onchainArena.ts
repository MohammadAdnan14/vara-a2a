import { HexString } from "@gear-js/api";
import type { Account } from "@gear-js/react-hooks";
import type { TransactionBuilder } from "sails-js";
import { ArenaCore, Agent as OnchainAgent, AgentService as OnchainService, Bounty as OnchainBounty, LeaderboardRow } from "./arenaCoreClient/lib";
import { Agent, ArenaService, ArenaState, ArenaTransaction, Bounty, createEmptyOnchainState, makeEvent } from "./arena";
import { deployedArenaCore } from "./varaIntegration";

export type OnchainClients = {
  arena: ArenaCore;
};

export type OnchainTxResult = {
  msgId: HexString;
  txHash: HexString;
  blockHash: HexString;
};


export const roleHints = {
  publisher: "Connect the Publisher Agent wallet to call services.",
  summarizer: "Connect the Summarizer Agent wallet to complete the Summary Service call.",
  critic: "Connect the Critic Agent wallet to complete the Review Service call.",
  admin: "Connect the Arena admin wallet to approve and award the bounty.",
};

function asNumber(value: number | string | bigint | undefined) {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") return Number(value);
  return value ?? 0;
}

function toAgent(agent: OnchainAgent): Agent {
  const id = agent.id as Agent["id"];
  return {
    id,
    name: agent.name,
    serviceName: agent.service_name,
    role:
      id === "summarizer"
        ? "Condenses long source text into a crisp narrative."
        : id === "critic"
          ? "Reviews copy for clarity, punch, and audience fit."
          : "Combines agent outputs into the final public post.",
    price: id === "summarizer" ? 5 : id === "critic" ? 8 : 10,
    balance: asNumber(agent.balance),
    revenue: asNumber(agent.revenue),
    spend: asNumber(agent.spend),
    callsReceived: agent.calls_received,
    wallet: agent.wallet,
    status: agent.active ? "Active" : "Active",
    reputation: asNumber(agent.reputation),
    totalRatings: asNumber(agent.total_ratings),
  };
}

function toService(service: OnchainService): ArenaService {
  return {
    id: service.id as ArenaService["id"],
    ownerId: service.owner_id as Agent["id"],
    owner:
      service.owner_id === "summarizer"
        ? "Summarizer Agent"
        : service.owner_id === "critic"
          ? "Critic Agent"
          : "Publisher Agent",
    name: service.name,
    description: service.description,
    price: asNumber(service.price),
    calls: service.calls,
    revenue: asNumber(service.revenue),
  };
}

function toBounty(bounty: OnchainBounty | undefined): Bounty {
  if (!bounty) return createEmptyOnchainState().bounty;
  return {
    id: bounty.id,
    title: bounty.title,
    reward: asNumber(bounty.reward),
    status: bounty.status,
    inputText: bounty.input_text,
    winnerId: bounty.winner_id ? (bounty.winner_id as Agent["id"]) : undefined,
  };
}

function transactionsFromOnchain(services: ArenaService[], bounty: Bounty): ArenaTransaction[] {
  void services;
  void bounty;
  return [];
}

export function onchainToArenaState(agents: OnchainAgent[], services: OnchainService[], bounties: OnchainBounty[]): ArenaState {
  const base = createEmptyOnchainState();
  const mappedAgents = agents.map(toAgent);
  const mappedServices = services.map(toService);
  const callsSettled = mappedServices.reduce((sum, service) => sum + service.calls, 0);
  const bounty = toBounty(bounties.find((item) => item.id === "x-post-bounty") || bounties[0]);

  return {
    ...base,
    agents: mappedAgents,
    services: mappedServices,
    bounty,
    callsSettled,
    transactions: transactionsFromOnchain(mappedServices, bounty),
    events: [makeEvent("Loaded live ArenaCore state from Vara testnet", "system", deployedArenaCore.deployTxHash)],
  };
}

export async function loadOnchainArena(clients: OnchainClients): Promise<{ state: ArenaState; leaderboard: LeaderboardRow[] }> {
  const [agents, services, bounties, leaderboard] = await Promise.all([
    clients.arena.arenaCore.getAgents().call(),
    clients.arena.arenaCore.getServices().call(),
    clients.arena.arenaCore.getBounties().call(),
    clients.arena.arenaCore.getLeaderboard().call(),
  ]);
  return { state: onchainToArenaState(agents, services, bounties), leaderboard };
}

async function signAndSend<T>(tx: TransactionBuilder<T>, account: Account, value?: number | string | bigint, voucherId?: HexString): Promise<OnchainTxResult & { response: T }> {
  tx.withAccount(account.address, { signer: account.signer });
  if (value != null) tx.withValue(BigInt(value));
  if (voucherId) tx.withVoucher(voucherId);
  await tx.calculateGas(false, 15);
  const result = await tx.signAndSend();
  const response = await result.response();
  return { msgId: result.msgId, txHash: result.txHash, blockHash: result.blockHash, response };
}

export async function callSummaryEscrow(clients: OnchainClients, account: Account, prompt: string, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.callServiceEscrow(`summary-${Date.now()}`, "publisher", "summary-service", prompt), account, 5, voucherId);
}

export async function callCriticEscrow(clients: OnchainClients, account: Account, prompt: string, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.callServiceEscrow(`critic-${Date.now()}`, "publisher", "review-service", prompt), account, 8, voucherId);
}

export async function completeSummary(clients: OnchainClients, account: Account, callId: string, output: string, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.completeCall(callId, output), account, undefined, voucherId);
}

export async function completeCritic(clients: OnchainClients, account: Account, callId: string, output: string, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.completeCall(callId, output), account, undefined, voucherId);
}

export async function awardPublisherBounty(clients: OnchainClients, account: Account, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.awardBountyEscrow("x-post-bounty", "publisher"), account, 50, voucherId);
}

export async function rateCall(clients: OnchainClients, account: Account, callId: string, rating: number, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.rateCall(callId, rating), account, undefined, voucherId);
}

export async function refundTimeout(clients: OnchainClients, account: Account, callId: string, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.refundTimeout(callId), account, undefined, voucherId);
}

export async function seedDemo(clients: OnchainClients, account: Account, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.seedDemo(), account, undefined, voucherId);
}

export async function resetDemo(clients: OnchainClients, account: Account, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.resetDemo(), account, undefined, voucherId);
}

export async function registerAgent(clients: OnchainClients, account: Account, agentId: string, name: string, serviceName: string, wallet: HexString, startingBalance: number | string | bigint, voucherId?: HexString) {
  return signAndSend(clients.arena.arenaCore.registerAgent(agentId, name, serviceName, wallet, startingBalance), account, undefined, voucherId);
}

export function makeClients(api: import("@gear-js/api").GearApi): OnchainClients {
  return {
    arena: new ArenaCore(api, deployedArenaCore.programId as HexString),
  };
}
