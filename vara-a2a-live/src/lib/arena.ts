export type AgentId = "summarizer" | "critic" | "publisher";
export type ServiceId = "summary-service" | "review-service" | "post-builder";
export type BountyStatus = "Open" | "Awarded";
export type EventType = "agent" | "service" | "bounty" | "call" | "payment" | "output" | "system";

export type Agent = {
  id: AgentId;
  name: string;
  serviceName: string;
  role: string;
  price: number;
  balance: number;
  revenue: number;
  spend: number;
  callsReceived: number;
  wallet: string;
  status: "Active";
  reputation: number;
  totalRatings: number;
};

export type ArenaService = {
  id: ServiceId;
  ownerId: AgentId;
  owner: string;
  name: string;
  description: string;
  price: number;
  calls: number;
  revenue: number;
};

export type Bounty = {
  id: string;
  title: string;
  reward: number;
  status: BountyStatus;
  inputText: string;
  winnerId?: AgentId;
};

export type ActivityEvent = {
  id: string;
  type: EventType;
  timestamp: string;
  message: string;
  txId?: string;
};

export type ArenaTransaction = {
  id: string;
  from: string;
  to: string;
  amount: number;
  token: "VARA";
  txId: string;
};

export type ArenaState = {
  agents: Agent[];
  services: ArenaService[];
  bounty: Bounty;
  events: ActivityEvent[];
  transactions: ArenaTransaction[];
  callsSettled: number;
};

export const tokenSymbol = "VARA";
export const gasSymbol = "VARA";

export const bountyInput =
  "Agent Battle Royale is live on Vara Network. 3 LLM agents deploy services, call each other, earn VARA, and compete on a live leaderboard with real onchain interactions.";

export function createEmptyOnchainState(): ArenaState {
  return {
    agents: [],
    services: [],
    bounty: {
      id: "",
      title: "No live bounty loaded",
      reward: 0,
      status: "Open",
      inputText: "",
    },
    events: [],
    transactions: [],
    callsSettled: 0,
  };
}

export function makeEvent(message: string, type: EventType = "system", txId?: string): ActivityEvent {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    message,
    type,
    txId,
  };
}

export function getLeaderboard(agents: Agent[]) {
  return [...agents]
    .sort((left, right) => right.balance - left.balance || left.name.localeCompare(right.name))
    .map((agent, index) => ({
      ...agent,
      rank: index + 1,
      score: agent.balance,
    }));
}
