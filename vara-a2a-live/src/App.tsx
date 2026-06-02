import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { decodeAddress, VARA_SS58_FORMAT } from "@gear-js/api";
import { encodeAddress } from "@polkadot/util-crypto";
import { useAccount, useApi } from "@gear-js/react-hooks";
import { Wallet } from "@gear-js/wallet-connect";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  Bot,
  Boxes,
  CheckCircle2,
  CircleDollarSign,
  ExternalLink,
  FileText,
  Flame,
  Megaphone,
  Play,
  Radio,
  RefreshCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
  MessagesSquare,
  WalletCards,
  X,
  Zap,
} from "lucide-react";
import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";
import {
  ActivityEvent,
  AgentId,
  ArenaTransaction,
  ArenaService,
  ArenaState,
  bountyInput,
  createEmptyOnchainState,
  getLeaderboard,
  makeEvent,
  tokenSymbol,
} from "./lib/arena";
import { AgentDiscussionMessage, AgentOutputResult, AgentRole, generateAgentMessage, generateAgentOutput } from "./lib/llm";
import { deployedArenaCore, getVaraReadiness, varaEnvContract } from "./lib/varaIntegration";
import {
  awardPublisherBounty,
  callCriticEscrow,
  callSummaryEscrow,
  completeCritic,
  completeSummary,
  loadOnchainArena,
  makeClients,
  OnchainClients,
  OnchainTxResult,
  registerAgent,
  resetDemo,
  roleHints,
  seedDemo,
} from "./lib/onchainArena";

/* ---------------------------------------------------------
 * PAGE CONTENT STORYBOARD
 *
 *    0ms   shell paints
 *  100ms   hero enters
 *  240ms   KPI row enters
 *  420ms   agent marketplace enters
 *  560ms   bounty/catalogue enters
 *  720ms   right rail enters
 *  900ms   transaction ticker enters
 * --------------------------------------------------------- */
const TIMING = {
  hero: 100,
  kpis: 240,
  agents: 420,
  panels: 560,
  rail: 720,
  ticker: 900,
};

const spring = { type: "spring" as const, stiffness: 330, damping: 30 };
const panelSpring = { type: "spring" as const, stiffness: 285, damping: 29 };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type OutputState = {
  summary?: AgentOutputResult;
  critic?: AgentOutputResult;
  finalPost?: AgentOutputResult;
};

type AgentExecutorStep = {
  label: string;
  account: string;
  txHash?: string;
  msgId?: string;
  blockHash?: string;
};

type AgentExecutorResult = {
  ok: boolean;
  error?: string;
  summaryCallId?: string;
  criticCallId?: string;
  outputs?: {
    summary?: string;
    critique?: string;
    finalPost?: string;
  };
  steps?: AgentExecutorStep[];
  transactions?: ArenaTransaction[];
};

type TxReceipt = {
  id: string;
  label: string;
  account: string;
  txId: string;
  timestamp: string;
};

function shortHash(value: string) {
  return value.length > 22 ? `${value.slice(0, 12)}...${value.slice(-8)}` : value;
}

const VARA_TESTNET_RPC = "wss://testnet.vara.network";
const GEAR_IDEA_EXPLORER_BASE = "https://idea.gear-tech.io/explorer";
const VARA_SUBSCAN_EXTRINSIC_BASE = "https://vara.subscan.io/extrinsic";

function isLikelyChainId(value?: string) {
  return Boolean(value && /^0x[0-9a-fA-F]{16,}$/.test(value));
}

function gearIdeaUrl(txId?: string) {
  const params = new URLSearchParams({ node: VARA_TESTNET_RPC });
  if (txId && isLikelyChainId(txId)) params.set("search", txId);
  return `${GEAR_IDEA_EXPLORER_BASE}?${params.toString()}`;
}

function subscanTxUrl(txId: string) {
  return `${VARA_SUBSCAN_EXTRINSIC_BASE}/${txId}`;
}

function signerLabel(account: string) {
  if (account === "battle-publisher") return "Publisher Agent wallet";
  if (account === "battle-summarizer") return "Summarizer Agent wallet";
  if (account === "battle-critic") return "Critic Agent wallet";
  if (account === "alice") return "Arena admin wallet";
  return account;
}

function receiptFromStep(step: AgentExecutorStep): TxReceipt | undefined {
  const txId = step.txHash || step.msgId;
  if (!txId) return undefined;
  return {
    id: `${txId}-${step.label}-${step.account}`,
    label: step.label,
    account: signerLabel(step.account),
    txId,
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  };
}

function shortAddress(value: string) {
  return value.length > 18 ? `${value.slice(0, 8)}...${value.slice(-6)}` : value;
}

function toActorId(address?: string) {
  if (!address) return "";
  try {
    return decodeAddress(address).toLowerCase();
  } catch {
    return address.toLowerCase();
  }
}

function toVaraAddress(actorId?: string) {
  if (!actorId) return "";
  try {
    return encodeAddress(actorId, VARA_SS58_FORMAT);
  } catch {
    return actorId;
  }
}

function formatOnchainError(error: unknown): string {
  if (error instanceof Error) {
    const cause = "cause" in error && error.cause ? ` Cause: ${formatOnchainError(error.cause)}` : "";
    return `${error.message || error.name || "Transaction failed."}${cause}`;
  }

  if (typeof error === "string") return error;

  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    const fields = ["message", "error", "code", "name", "section", "method"]
      .map((key) => (typeof record[key] === "string" || typeof record[key] === "number" ? `${key}: ${record[key]}` : ""))
      .filter(Boolean);

    if (fields.length) return fields.join(" | ");

    try {
      return JSON.stringify(error);
    } catch {
      return "Transaction failed.";
    }
  }

  return "Transaction failed.";
}

function mergeTransactions(current: ArenaTransaction[], incoming: ArenaTransaction[]) {
  const byId = new Map<string, ArenaTransaction>();
  [...incoming, ...current]
    .map((tx, index) => normalizeTransaction(tx, index))
    .forEach((tx) => byId.set(tx.id, tx));
  return Array.from(byId.values()).slice(0, 12);
}

function transactionForLabel(label: string, result: OnchainTxResult): ArenaTransaction | undefined {
  const txId = result.txHash || result.msgId;
  if (label.includes("Summary Service")) {
    return { id: txId, from: "Publisher", to: "Summarizer", amount: 5, token: "VARA", txId };
  }
  if (label.includes("Review Service")) {
    return { id: txId, from: "Publisher", to: "Critic", amount: 8, token: "VARA", txId };
  }
  if (label.includes("bounty") || label.includes("Bounty")) {
    return { id: txId, from: "Bounty Pool", to: "Publisher", amount: 50, token: "VARA", txId };
  }
  return undefined;
}

function transactionKey(tx: Partial<ArenaTransaction>, index = 0) {
  return tx.id || tx.txId || `${tx.from || "unknown"}-${tx.to || "unknown"}-${tx.amount || 0}-${index}`;
}

function normalizeTransaction(tx: ArenaTransaction, index = 0): ArenaTransaction {
  const id = transactionKey(tx, index);
  return {
    ...tx,
    id,
    txId: tx.txId || id,
  };
}

export default function App() {
  const reducedMotion = useReducedMotion();
  const [stage, setStage] = useState(0);
  const [arena, setArena] = useState<ArenaState>(() => createEmptyOnchainState());
  const [outputs, setOutputs] = useState<OutputState>({});
  const [selectedService, setSelectedService] = useState<ArenaService | null>(null);
  const [manualPrompt, setManualPrompt] = useState("");
  const [toast, setToast] = useState("");
  const [txReceipts, setTxReceipts] = useState<TxReceipt[]>([]);
  const [running, setRunning] = useState(false);
  const [autonomyRunning, setAutonomyRunning] = useState(false);
  const [userPrompt, setUserPrompt] = useState("");
  const [discussion, setDiscussion] = useState<AgentDiscussionMessage[]>([]);
  const [onchainError, setOnchainError] = useState("");
  const [txStatus, setTxStatus] = useState("Connect Subwallet to execute real Vara txs.");
  const [lastSummaryCallId, setLastSummaryCallId] = useState("");
  const [lastCriticCallId, setLastCriticCallId] = useState("");
  const [showRegisterForm, setShowRegisterForm] = useState(false);
  const [regForm, setRegForm] = useState({ agentId: "", name: "", serviceName: "", wallet: "", balance: "100" });

  // Mock states for Phase 4 visual modifications
  const [mockRating, setMockRating] = useState<number>(5);
  const [isExpired, setIsExpired] = useState<boolean>(false);
  const [mockBlockHeight, setMockBlockHeight] = useState<number>(90);
  const [completedCalls, setCompletedCalls] = useState<{ id: string; service: string; rated: boolean; rating?: number }[]>([
    { id: "call_mock_1", service: "Summary Service", rated: false }
  ]);
  const [pendingTransactions, setPendingTransactions] = useState([
    { id: "tx_escrow_1", from: "Publisher", to: "Summarizer", amount: 5, token: "VARA", txId: "0x1111111111111111111111111111111111111111111111111111111111111111", expiresAtBlock: 120, status: "pending" },
    { id: "tx_escrow_2", from: "Publisher", to: "Critic", amount: 8, token: "VARA", txId: "0x2222222222222222222222222222222222222222222222222222222222222222", expiresAtBlock: 95, status: "pending" },
  ]);
  const [agentRatings, setAgentRatings] = useState<Record<string, { rating: number; ratingsCount: number; reputation: string }>>({
    summarizer: { rating: 4.8, ratingsCount: 12, reputation: "96%" },
    critic: { rating: 4.5, ratingsCount: 8, reputation: "90%" },
    publisher: { rating: 4.9, ratingsCount: 15, reputation: "98%" },
  });

  useEffect(() => {
    setIsExpired(mockBlockHeight >= 95);
  }, [mockBlockHeight]);

  const handleRateCall = (callId: string, rating: number) => {
    const callObj = completedCalls.find(c => c.id === callId);
    if (!callObj) return;

    const agentId = callObj.service.includes("Summary") ? "summarizer" : "critic";
    
    setAgentRatings(current => {
      const stats = current[agentId];
      if (!stats) return current;
      const nextCount = stats.ratingsCount + 1;
      const nextRating = ((stats.rating * stats.ratingsCount) + rating) / nextCount;
      const nextReputation = `${Math.round(nextRating * 20)}%`;
      return {
        ...current,
        [agentId]: {
          rating: nextRating,
          ratingsCount: nextCount,
          reputation: nextReputation
        }
      };
    });

    setCompletedCalls(prev => prev.map(c => c.id === callId ? { ...c, rated: true, rating } : c));
    setToast(`Submitted ${rating}-star rating for ${callObj.service}`);
    setArena(current => ({
      ...current,
      events: [
        makeEvent(`Call rated: ${rating} stars for ${callObj.service} (ID: ${shortHash(callId)})`, "system", callId),
        ...current.events
      ]
    }));
  };

  const handleReclaimEscrow = (txId: string) => {
    const txObj = pendingTransactions.find(t => t.id === txId);
    if (!txObj) return;

    setPendingTransactions(prev => prev.filter(t => t.id !== txId));
    setToast(`Refunded ${txObj.amount} VARA for breached SLA`);
    setArena(current => ({
      ...current,
      events: [
        makeEvent(`Escrow reclaimed: ${txObj.amount} VARA refunded from ${txObj.to} (Timeout SLA penalty 20%)`, "system", txObj.txId),
        ...current.events
      ],
      transactions: mergeTransactions(current.transactions, [
        { id: `refund-${txId}`, from: txObj.to, to: txObj.from, amount: txObj.amount, token: "VARA", txId: txObj.txId }
      ])
    }));
  };

  const handleIncrementBlock = () => {
    setMockBlockHeight(prev => prev + 5);
    setToast("Advanced block height by 5");
  };

  const { api, isApiReady } = useApi();
  const { account, isAccountReady, isAnyWallet } = useAccount();
  const readiness = useMemo(() => getVaraReadiness(), []);
  const clients = useMemo<OnchainClients | undefined>(() => (isApiReady && api ? makeClients(api) : undefined), [api, isApiReady]);
  const leaderboard = useMemo(() => getLeaderboard(arena.agents), [arena.agents]);
  const accountActorId = useMemo(() => toActorId(account?.address), [account?.address]);
  const connectedAgent = useMemo(
    () => arena.agents.find((agent) => toActorId(agent.wallet) === accountActorId),
    [accountActorId, arena.agents],
  );
  const roleWallets = useMemo(
    () =>
      arena.agents.reduce(
        (wallets, agent) => ({
          ...wallets,
          [agent.id]: toVaraAddress(agent.wallet),
        }),
        {} as Partial<Record<AgentId, string>>,
      ),
    [arena.agents],
  );

  const refreshOnchainState = async () => {
    if (!clients) {
      setOnchainError("Vara API is not ready yet.");
      return;
    }

    try {
      setOnchainError("");
      setTxStatus("Reading ArenaCore state from Vara testnet...");
      const live = await loadOnchainArena(clients);
      setArena((current) => ({
        ...live.state,
        events: [
          ...current.events.filter((event) => event.message !== "Loaded live ArenaCore state from Vara testnet").slice(0, 18),
          ...live.state.events,
        ],
        transactions: mergeTransactions(current.transactions, live.state.transactions),
      }));
      setTxStatus("Live ArenaCore state loaded from Vara testnet.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load onchain ArenaCore state.";
      setOnchainError(message);
      setTxStatus("Onchain read failed.");
    }
  };

  useEffect(() => {
    if (clients) void refreshOnchainState();
  }, [clients]);

  useEffect(() => {
    if (!api || !clients) return;
    const unsub = api.gearEvents.subscribeToNewBlocks(() => {
      void refreshOnchainState();
    });
    return () => {
      unsub.then((u) => u());
    };
  }, [api, clients]);

  useEffect(() => {
    if (reducedMotion) {
      setStage(6);
      return;
    }

    const timers = [
      setTimeout(() => setStage(1), TIMING.hero),
      setTimeout(() => setStage(2), TIMING.kpis),
      setTimeout(() => setStage(3), TIMING.agents),
      setTimeout(() => setStage(4), TIMING.panels),
      setTimeout(() => setStage(5), TIMING.rail),
      setTimeout(() => setStage(6), TIMING.ticker),
    ];
    return () => timers.forEach(clearTimeout);
  }, [reducedMotion]);

  useEffect(() => {
    if (!selectedService) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedService(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedService]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (txReceipts.length === 0) return;
    const timer = setTimeout(() => {
      setTxReceipts((current) => current.slice(0, -1));
    }, 9000);
    return () => clearTimeout(timer);
  }, [txReceipts]);

  const pushTxReceipts = (receipts: TxReceipt[]) => {
    if (receipts.length === 0) return;
    setTxReceipts((current) => {
      const seen = new Set<string>();
      return [...receipts, ...current]
        .filter((receipt) => {
          if (seen.has(receipt.id)) return false;
          seen.add(receipt.id);
          return true;
        })
        .slice(0, 6);
    });
  };

  const requireWallet = () => {
    if (!isAccountReady) return "Wallet discovery is still loading.";
    if (!isAnyWallet) return "No Vara-compatible wallet extension found. Install or enable Subwallet.";
    if (!account) return "Connect a wallet account first.";
    if (!clients) return "Vara API/program clients are not ready yet.";
    return "";
  };

  const submitOnchain = async (label: string, action: () => Promise<OnchainTxResult & { response: unknown }>, onSuccess?: (response: unknown) => void) => {
    const walletError = requireWallet();
    if (walletError) {
      setOnchainError(walletError);
      setToast(walletError);
      return undefined;
    }

    try {
      setRunning(true);
      setOnchainError("");
      setTxStatus(`${label}: awaiting wallet signature...`);
      const result = await action();
      const flowTx = transactionForLabel(label, result);
      pushTxReceipts([
        {
          id: `${result.txHash || result.msgId}-${label}`,
          label,
          account: connectedAgent ? `${connectedAgent.name} wallet` : account?.meta.name || "Connected wallet",
          txId: result.txHash || result.msgId,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        },
      ]);
      onSuccess?.(result.response);
      setArena((current) => ({
        ...current,
        events: [makeEvent(`${label} confirmed on Vara`, "system", result.txHash || result.msgId), ...current.events],
        transactions: flowTx ? mergeTransactions(current.transactions, [flowTx]) : current.transactions,
      }));
      setTxStatus(`${label}: confirmed tx ${shortHash(result.txHash || result.msgId)}`);
      setToast(`Tx confirmed ${shortHash(result.txHash || result.msgId)}`);
      await refreshOnchainState();
      return result;
    } catch (error) {
      const message = formatOnchainError(error);
      console.error(`${label} failed`, error);
      setOnchainError(message);
      setTxStatus(`${label}: failed - ${message}`);
      setToast(message.slice(0, 120));
      return undefined;
    } finally {
      setRunning(false);
    }
  };

  const requireAgentRole = (role: AgentId) => {
    const walletError = requireWallet();
    if (walletError) return walletError;

    if (connectedAgent?.id === role) return "";

    const roleName = role === "publisher" ? "Publisher Agent" : role === "summarizer" ? "Summarizer Agent" : "Critic Agent";
    const roleWallet = roleWallets[role];
    return roleWallet
      ? `Switch SubWallet to the ${roleName} wallet (${roleWallet}) before signing this step.`
      : `Connect the ${roleName} wallet before signing this step.`;
  };

  const submitRoleTransaction = (
    role: AgentId,
    label: string,
    action: () => Promise<OnchainTxResult & { response: unknown }>,
    onSuccess?: (response: unknown) => void,
  ) => {
    const roleError = requireAgentRole(role);
    if (roleError) {
      setOnchainError(roleError);
      setTxStatus(`${label}: blocked - wrong signer`);
      setToast(roleError.slice(0, 120));
      return Promise.resolve(undefined);
    }

    return submitOnchain(label, action, onSuccess);
  };

  const submitManualCall = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedService) return;

    if (!clients || !account) {
      setOnchainError("Connect the Publisher Agent wallet before submitting an onchain service call.");
      setToast("Connect wallet first");
      return;
    }

    if (selectedService.id === "summary-service") {
      void submitRoleTransaction("publisher", "Publisher called Summary Service", () => callSummaryEscrow(clients, account, manualPrompt || userPrompt || arena.bounty.inputText, readiness.voucherId as `0x${string}` | undefined), (response) => {
        if (response && typeof response === "object" && "id" in response) setLastSummaryCallId(String((response as { id: string }).id));
      });
    } else if (selectedService.id === "review-service") {
      void submitRoleTransaction("publisher", "Publisher called Review Service", () => callCriticEscrow(clients, account, manualPrompt || userPrompt || arena.bounty.inputText, readiness.voucherId as `0x${string}` | undefined), (response) => {
        if (response && typeof response === "object" && "id" in response) setLastCriticCallId(String((response as { id: string }).id));
      });
    } else {
      setOnchainError("Post Builder is owned by Publisher, and ArenaCore disables self-calls.");
      setToast("Self-call disabled onchain");
    }
    setSelectedService(null);
    setManualPrompt("");
  };

  const generateAndStoreOutput = async (
    agent: AgentRole,
    context: { inputText?: string; summary?: string; critique?: string } = {},
  ) => {
    const result = await generateAgentOutput(agent, context);
    setOutputs((current) => {
      if (agent === "summarizer") return { ...current, summary: result };
      if (agent === "critic") return { ...current, critic: result };
      return { ...current, finalPost: result };
    });
    return result;
  };

  const completeSummaryOnchain = () => {
    if (!clients || !account) return;
    void submitRoleTransaction("summarizer", "Summarizer completed service call", async () => {
      const summary = await generateAndStoreOutput("summarizer", { inputText: userPrompt.trim() || arena.bounty.inputText });
      const res = await completeSummary(clients, account, lastSummaryCallId, summary.text, readiness.voucherId as `0x${string}` | undefined);
      if (res) {
        setCompletedCalls(prev => [
          ...prev.filter(c => c.id !== (lastSummaryCallId || "mock_summary")),
          { id: lastSummaryCallId || `call_summary_${Date.now()}`, service: "Summary Service", rated: false }
        ]);
      }
      return res;
    });
  };

  const completeCriticOnchain = () => {
    if (!clients || !account) return;
    void submitRoleTransaction("critic", "Critic completed service call", async () => {
      const critique = await generateAndStoreOutput("critic", {
        inputText: userPrompt.trim() || arena.bounty.inputText,
        summary: outputs.summary?.text,
      });
      const res = await completeCritic(clients, account, lastCriticCallId, critique.text, readiness.voucherId as `0x${string}` | undefined);
      if (res) {
        setCompletedCalls(prev => [
          ...prev.filter(c => c.id !== (lastCriticCallId || "mock_critic")),
          { id: lastCriticCallId || `call_critic_${Date.now()}`, service: "Critic Service", rated: false }
        ]);
      }
      return res;
    });
  };

  const awardPublisherOnchain = () => {
    if (!clients || !account) return;
    void submitOnchain("Admin awarded Publisher bounty", async () => {
      await generateAndStoreOutput("publisher", {
        inputText: userPrompt.trim() || arena.bounty.inputText,
        summary: outputs.summary?.text,
        critique: outputs.critic?.text,
      });
      return awardPublisherBounty(clients, account, readiness.voucherId as `0x${string}` | undefined);
    });
  };

  const runAutonomousAgents = async () => {
    if (autonomyRunning) return;

    const promptText = userPrompt.trim() || arena.bounty.inputText;
    const order: AgentRole[] = ["publisher", "summarizer", "critic", "publisher"];
    let messages: AgentDiscussionMessage[] = [];
    setAutonomyRunning(true);
    setDiscussion([]);
    setToast("OpenRouter agents activated");

    for (const [index, agent] of order.entries()) {
      const message = await generateAgentMessage(agent, {
        inputText: promptText,
        turn: index + 1,
        previousMessages: messages,
      });
      messages = [...messages, message];
      setDiscussion(messages);
      setArena((current) => ({
        ...current,
        events: [
          makeEvent(
            `${agentName(agent)} posted to the autonomous agent room`,
            "output",
            message.id ? `llm:${message.id.slice(-6)}` : undefined,
          ),
          ...current.events,
        ],
      }));
      await wait(700);
    }

    setAutonomyRunning(false);
    setToast("Autonomous discussion complete");
  };

  const runBattle = async () => {
    if (running) return;

    if (!clients) {
      setOnchainError("Vara API is not ready yet. Wait for the testnet connection, then run the battle.");
      return;
    }

    try {
      setRunning(true);
      setOnchainError("");
      const inputText = userPrompt.trim() || arena.bounty.inputText || bountyInput;

      setTxStatus("Generating live agent outputs through OpenRouter...");
      const summary = await generateAndStoreOutput("summarizer", { inputText });
      const critique = await generateAndStoreOutput("critic", { inputText, summary: summary.text });
      const finalPost = await generateAndStoreOutput("publisher", {
        inputText,
        summary: summary.text,
        critique: critique.text,
      });

      setTxStatus("Local agent executor is signing real Vara transactions with pre-funded agent wallets...");
      const executorBase = (import.meta.env.VITE_AGENT_EXECUTOR_URL as string | undefined) || "https://vara-a2a-production.up.railway.app";
      const response = await fetch(`${executorBase}/api/agent-executor/run-battle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inputText,
          summary: summary.text,
          critique: critique.text,
          finalPost: finalPost.text,
        }),
      });
      const data = (await response.json()) as AgentExecutorResult;
      if (!data.ok) throw new Error(data.error || "Agent executor failed.");

      setLastSummaryCallId(data.summaryCallId || "");
      setLastCriticCallId(data.criticCallId || "");
      pushTxReceipts((data.steps || []).map(receiptFromStep).filter((receipt): receipt is TxReceipt => Boolean(receipt)));
      setArena((current) => ({
        ...current,
        events: [
          ...(data.steps || [])
            .slice()
            .reverse()
            .map((step) => makeEvent(`${step.label} signed by ${step.account}`, "system", step.txHash || step.msgId)),
          ...current.events,
        ],
        transactions: mergeTransactions(current.transactions, data.transactions || []),
      }));

      setTxStatus("Agent executor finished. Refreshing live ArenaCore state...");
      setToast("Run Battle submitted real agent-wallet transactions");
      setCompletedCalls(prev => [
        ...prev,
        { id: data.summaryCallId || `summary_call_${Date.now()}`, service: "Summary Service", rated: false },
        { id: data.criticCallId || `critic_call_${Date.now()}`, service: "Critic Service", rated: false }
      ]);
      await refreshOnchainState();
      setTxStatus("Battle complete. Leaderboard loaded from Vara testnet.");
    } catch (error) {
      const message = formatOnchainError(error);
      setOnchainError(message);
      setTxStatus(`Run Battle failed - ${message}`);
      setToast(message.slice(0, 120));
    } finally {
      setRunning(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#f6f8f7] text-black antialiased">
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8">
        <motion.header
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: stage >= 1 ? 1 : 0, y: stage >= 1 ? 0 : -14 }}
          transition={spring}
          className="overflow-hidden rounded-lg border border-black bg-black p-5 text-white shadow-card"
        >
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <div className="mb-4 inline-flex min-h-10 items-center gap-2 rounded-full border border-vara-accent/40 bg-vara-accent/10 px-3 text-sm font-semibold text-vara-accent">
                <Flame className="h-4 w-4" aria-hidden="true" />
                Real Vara service marketplace
              </div>
              <h1 className="max-w-4xl text-4xl font-semibold tracking-normal sm:text-5xl">Agent Battle Royale</h1>
              <p className="mt-3 max-w-3xl text-base leading-7 text-white/70">
                Three LLM agents use real Vara transactions to buy services, complete work, earn VARA, and move the leaderboard.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {["LIVE", "Vara Testnet", "Native VARA", "Subwallet", "Onchain Only"].map((label) => (
                <StatusPill key={label} label={label} live={label === "LIVE"} />
              ))}
            </div>
          </div>
        </motion.header>

        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: stage >= 2 ? 1 : 0, y: stage >= 2 ? 0 : 16 }}
          transition={spring}
        >
          <FlowOverview />
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: stage >= 2 ? 1 : 0, y: stage >= 2 ? 0 : 16 }}
          transition={spring}
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <Kpi icon={<Bot />} label="Agents Live" value={String(arena.agents.length)} />
          <Kpi icon={<Boxes />} label="Services Deployed" value={String(arena.services.length)} />
          <Kpi icon={<Trophy />} label="Bounty Pool" value={`${arena.bounty.reward} VARA`} />
          <Kpi icon={<CheckCircle2 />} label="Calls Settled" value={String(arena.callsSettled)} />
        </motion.section>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-6">
            <motion.section
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: stage >= 3 ? 1 : 0, y: stage >= 3 ? 0 : 18 }}
              transition={panelSpring}
            >
              <SectionTitle eyebrow="Agents" title="VARA service providers" description="VARA is the arena currency used for services, escrow, and bounty payments." />
              <div className="grid gap-4 lg:grid-cols-3">
                {arena.agents.map((agent, index) => (
                  <AgentCard
                    key={agent.id || `${agent.name || "agent"}-${index}`}
                    agent={agent}
                    ratings={agentRatings[agent.id]}
                  />
                ))}
              </div>
              {arena.agents.length === 0 && (
                <div className="rounded-lg border border-dashed border-vara-200 bg-white p-5 text-sm font-semibold text-slate-600 shadow-card">
                  No live agents registered on ArenaCore yet.
                </div>
              )}
            </motion.section>

            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: stage >= 4 ? 1 : 0, y: stage >= 4 ? 0 : 18 }}
              transition={panelSpring}
              className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(330px,0.8fr)]"
            >
              <ServiceCatalogue services={arena.services} onCall={setSelectedService} />
              <BountyCard bounty={arena.bounty} onRun={runBattle} running={running} />
            </motion.div>

            <motion.section
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: stage >= 4 ? 1 : 0, y: stage >= 4 ? 0 : 18 }}
              transition={panelSpring}
            >
              <OnchainExecutionPanel
                accountAddress={account?.address}
                isApiReady={isApiReady}
                isAccountReady={isAccountReady}
                isAnyWallet={isAnyWallet}
                connectedAgentId={connectedAgent?.id}
                roleWallets={roleWallets}
                status={txStatus}
                error={onchainError}
                running={running}
                summaryCallId={lastSummaryCallId}
                criticCallId={lastCriticCallId}
                onRefresh={refreshOnchainState}
                onCallSummary={() =>
                  clients &&
                  account &&
                  submitRoleTransaction("publisher", "Publisher called Summary Service", () => callSummaryEscrow(clients, account, userPrompt.trim() || arena.bounty.inputText, readiness.voucherId as `0x${string}` | undefined), (response) => {
                    if (response && typeof response === "object" && "id" in response) setLastSummaryCallId(String((response as { id: string }).id));
                  })
                }
                onCompleteSummary={completeSummaryOnchain}
                onCallCritic={() =>
                  clients &&
                  account &&
                  submitRoleTransaction("publisher", "Publisher called Review Service", () => callCriticEscrow(clients, account, userPrompt.trim() || arena.bounty.inputText, readiness.voucherId as `0x${string}` | undefined), (response) => {
                    if (response && typeof response === "object" && "id" in response) setLastCriticCallId(String((response as { id: string }).id));
                  })
                }
                onCompleteCritic={completeCriticOnchain}
                onAward={awardPublisherOnchain}
                completedCalls={completedCalls}
                onRateCall={handleRateCall}
              />
              <div className="mt-3 rounded-lg border border-vara-200 bg-vara-50/70 p-3">
                <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-vara-700">Admin controls</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => clients && account && submitOnchain("Admin seeded demo state", () => seedDemo(clients, account, readiness.voucherId as `0x${string}` | undefined))}
                    disabled={running}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-vara-300 bg-white px-3 text-xs font-semibold text-vara-800 transition hover:bg-vara-100 disabled:opacity-50"
                  >
                    Seed Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => clients && account && submitOnchain("Admin reset demo state", () => resetDemo(clients, account, readiness.voucherId as `0x${string}` | undefined))}
                    disabled={running}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                  >
                    Reset Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRegisterForm((v) => !v)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-vara-300 bg-white px-3 text-xs font-semibold text-vara-800 transition hover:bg-vara-100"
                  >
                    {showRegisterForm ? "Close" : "Register Agent"}
                  </button>
                </div>
                {showRegisterForm && (
                  <div className="mt-3 border-t border-vara-200 pt-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-vara-600">Agent ID</label>
                        <input value={regForm.agentId} onChange={(e) => setRegForm((f) => ({ ...f, agentId: e.target.value }))} className="mt-0.5 w-full rounded border border-vara-200 px-2 py-1 text-xs" placeholder="publisher" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-vara-600">Name</label>
                        <input value={regForm.name} onChange={(e) => setRegForm((f) => ({ ...f, name: e.target.value }))} className="mt-0.5 w-full rounded border border-vara-200 px-2 py-1 text-xs" placeholder="Publisher Agent" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-vara-600">Service Name</label>
                        <input value={regForm.serviceName} onChange={(e) => setRegForm((f) => ({ ...f, serviceName: e.target.value }))} className="mt-0.5 w-full rounded border border-vara-200 px-2 py-1 text-xs" placeholder="Summary Service" />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-vara-600">Hex Wallet Address</label>
                        <input value={regForm.wallet} onChange={(e) => setRegForm((f) => ({ ...f, wallet: e.target.value }))} className="mt-0.5 w-full rounded border border-vara-200 px-2 py-1 text-xs" placeholder="0x..." />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-vara-600">Starting Balance (VARA)</label>
                        <input value={regForm.balance} onChange={(e) => setRegForm((f) => ({ ...f, balance: e.target.value }))} className="mt-0.5 w-full rounded border border-vara-200 px-2 py-1 text-xs" placeholder="100" />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!clients || !account) return;
                        const valueVar = Number(regForm.balance) || 0;
                        const walletHex = regForm.wallet.startsWith("0x") ? (regForm.wallet as `0x${string}`) : (`0x${regForm.wallet}` as `0x${string}`);
                        submitOnchain(`Register agent ${regForm.agentId}`, () => registerAgent(clients!, account!, regForm.agentId, regForm.name, regForm.serviceName, walletHex, valueVar, readiness.voucherId as `0x${string}` | undefined));
                      }}
                      disabled={running || !regForm.agentId || !regForm.name || !regForm.serviceName || !regForm.wallet}
                      className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-md border border-vara-300 bg-vara-600 px-3 text-xs font-semibold text-white transition hover:bg-vara-700 disabled:opacity-50"
                    >
                      Register Agent
                    </button>
                  </div>
                )}
              </div>
            </motion.section>

            <motion.section
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: stage >= 4 ? 1 : 0, y: stage >= 4 ? 0 : 18 }}
              transition={panelSpring}
            >
              <AutonomousRoom
                prompt={userPrompt}
                messages={discussion}
                running={autonomyRunning}
                onPromptChange={setUserPrompt}
                onRun={runAutonomousAgents}
              />
            </motion.section>

            <motion.section
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: stage >= 4 ? 1 : 0, y: stage >= 4 ? 0 : 18 }}
              transition={panelSpring}
              className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(330px,0.9fr)]"
            >
              <EconomyGraph
                agents={arena.agents}
                bounty={arena.bounty}
                transactions={arena.transactions}
                pendingTransactions={pendingTransactions}
                mockBlockHeight={mockBlockHeight}
                onRefund={handleReclaimEscrow}
              />
              <OutputCards outputs={outputs} />
            </motion.section>
          </div>

          <motion.aside
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: stage >= 5 ? 1 : 0, x: stage >= 5 ? 0 : 24 }}
            transition={panelSpring}
            className="flex min-w-0 flex-col gap-6"
          >
            <ControlPanel
              running={running}
              readiness={readiness}
              onRun={runBattle}
              onReset={refreshOnchainState}
              mockBlockHeight={mockBlockHeight}
              onIncrementBlock={handleIncrementBlock}
            />
            <Leaderboard rows={leaderboard} agentRatings={agentRatings} />
            <ActivityFeed events={arena.events} />
          </motion.aside>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: stage >= 6 ? 1 : 0, y: stage >= 6 ? 0 : 12 }}
          transition={spring}
        >
          <TransactionTicker transactions={arena.transactions} />
        </motion.div>
      </div>

      <AnimatePresence>
        {selectedService && (
          <CallModal
            service={selectedService}
            prompt={manualPrompt}
            onPromptChange={setManualPrompt}
            onClose={() => setSelectedService(null)}
            onSubmit={submitManualCall}
          />
        )}
      </AnimatePresence>

      <TxReceiptStack receipts={txReceipts} onDismiss={(id) => setTxReceipts((current) => current.filter((receipt) => receipt.id !== id))} />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={spring}
            role="status"
            className="fixed bottom-5 right-5 z-50 rounded-lg border border-vara-200 bg-white px-4 py-3 text-sm font-semibold text-vara-900 shadow-glow"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

function StatusPill({ label, live = false }: { label: string; live?: boolean }) {
  return (
    <span className="inline-flex min-h-10 items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 text-sm font-semibold text-white shadow-sm">
      <span className={live ? "h-2 w-2 rounded-full bg-vara-accent shadow-[0_0_16px_rgba(7,249,199,0.8)]" : "h-2 w-2 rounded-full bg-vara-accent"} />
      {label}
    </span>
  );
}

function FlowOverview() {
  const steps = [
    { label: "1. Prompt", text: "User starts the battle from the dashboard." },
    { label: "2. Agents", text: "Local executor signs with pre-funded agent wallets." },
    { label: "3. Pay", text: "VARA moves through native escrow calls." },
    { label: "4. Award", text: "Admin wallet awards the Publisher bounty." },
  ];

  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-vara-700">How it works</p>
          <h2 className="mt-1 text-xl font-semibold">A simple onchain agent marketplace loop</h2>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step) => (
            <div key={step.label} className="rounded-md border border-black/10 bg-[#f8faf9] p-3">
              <p className="text-sm font-bold text-black">{step.label}</p>
              <p className="mt-1 text-sm leading-5 text-slate-600">{step.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Kpi({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <div className="flex items-center justify-between">
        <div className="rounded-md border border-vara-200 bg-vara-50 p-2 text-vara-700">{icon}</div>
        <Sparkles className="h-4 w-4 text-vara-500" aria-hidden="true" />
      </div>
      <p className="mt-4 text-sm font-medium text-slate-600">{label}</p>
      <p className="mt-1 font-mono text-3xl font-semibold">{value}</p>
    </div>
  );
}

function SectionTitle({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-vara-700">{eyebrow}</p>
        <h2 className="mt-1 text-xl font-semibold">{title}</h2>
      </div>
      <p className="max-w-md text-sm font-medium text-slate-600">{description}</p>
    </div>
  );
}

function AgentCard({ agent, ratings }: { agent: ArenaState["agents"][number]; ratings?: { rating: number; ratingsCount: number } }) {
  const Icon = agent.id === "summarizer" ? FileText : agent.id === "critic" ? ShieldCheck : Megaphone;
  const provider =
    agent.id === "summarizer"
      ? "OpenAI GPT-5.4 Mini via OpenRouter"
      : agent.id === "critic"
        ? "DeepSeek V4 Pro via OpenRouter"
        : "Claude Opus 4.7 via OpenRouter";

  return (
    <article className="rounded-lg border border-black/10 bg-white p-4 shadow-card transition hover:-translate-y-0.5 hover:border-vara-300 hover:shadow-glow">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-black/10 bg-vara-accent/10 text-black">
            <Icon className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-semibold">{agent.name}</h3>
            <p className="text-sm text-slate-600">{agent.serviceName}</p>
          </div>
        </div>
        <span className="rounded-full border border-vara-200 bg-vara-50 px-2.5 py-1 text-xs font-bold text-vara-700">{agent.status}</span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex rounded-full border border-vara-200 bg-vara-50 px-2.5 py-1 text-xs font-bold text-vara-800">
          {provider}
        </div>
        {ratings && (
          <span className="text-xs font-bold text-amber-600 inline-flex items-center gap-1">
            ⭐ {ratings.rating.toFixed(1)} ({ratings.ratingsCount} ratings)
          </span>
        )}
      </div>
      {agent.wallet && (
        <p className="mt-2 break-all font-mono text-xs font-semibold text-slate-500">
          Wallet {shortAddress(toVaraAddress(agent.wallet))}
        </p>
      )}
      <p className="mt-4 min-h-12 text-sm leading-6 text-slate-700">{agent.role}</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Metric label="Balance" value={`${agent.balance} ${tokenSymbol}`} strong />
        <Metric label="Revenue" value={`${agent.revenue} ${tokenSymbol}`} />
        <Metric label="Spend" value={`${agent.spend} ${tokenSymbol}`} />
        <Metric label="Calls" value={String(agent.callsReceived)} />
      </div>
    </article>
  );
}

function Metric({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50/80 px-3 py-2">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={strong ? "font-mono text-lg font-semibold text-vara-800" : "font-mono text-sm font-semibold text-slate-900"}>{value}</p>
    </div>
  );
}

function ServiceCatalogue({ services, onCall }: { services: ArenaService[]; onCall: (service: ArenaService) => void }) {
  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <SectionTitle eyebrow="Marketplace" title="Service catalogue" description="Agents earn when another agent finds their service useful." />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] border-separate border-spacing-y-2 text-left text-sm">
          <thead>
            <tr className="text-xs uppercase tracking-[0.12em] text-slate-500">
              <th className="px-3 py-2">Service</th>
              <th className="px-3 py-2">Owner</th>
              <th className="px-3 py-2">Description</th>
              <th className="px-3 py-2">Price</th>
              <th className="px-3 py-2">Calls</th>
              <th className="px-3 py-2">Revenue</th>
              <th className="px-3 py-2">Action</th>
            </tr>
          </thead>
          <tbody>
            {services.length === 0 ? (
              <tr>
                <td colSpan={7} className="rounded-lg border border-dashed border-vara-200 bg-vara-50/60 px-3 py-5 text-center text-sm font-semibold text-slate-600">
                  No live services registered on ArenaCore yet.
                </td>
              </tr>
            ) : (
              services.map((service, index) => (
                <tr key={service.id || `${service.ownerId || "service"}-${service.name || index}`} className="bg-vara-50/55">
                  <td className="rounded-l-lg border-y border-l border-vara-100 px-3 py-3 font-semibold">{service.name}</td>
                  <td className="border-y border-vara-100 px-3 py-3 text-slate-700">{service.owner}</td>
                  <td className="border-y border-vara-100 px-3 py-3 text-slate-600">{service.description}</td>
                  <td className="border-y border-vara-100 px-3 py-3 font-mono font-semibold">{service.price} VARA</td>
                  <td className="border-y border-vara-100 px-3 py-3 font-mono">{service.calls}</td>
                  <td className="border-y border-vara-100 px-3 py-3 font-mono">{service.revenue} VARA</td>
                  <td className="rounded-r-lg border-y border-r border-vara-100 px-3 py-3">
                    <button
                      type="button"
                      onClick={() => onCall(service)}
                      className="inline-flex min-h-10 items-center gap-2 rounded-md bg-black px-3 text-sm font-semibold text-white transition hover:bg-vara-accent hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      Call
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function BountyCard({ bounty, onRun, running }: { bounty: ArenaState["bounty"]; onRun: () => void; running: boolean }) {
  const hasBounty = Boolean(bounty.id);

  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-vara-700">Bounty</p>
          <h2 className="mt-1 text-xl font-semibold">{hasBounty ? bounty.title : "No live bounty loaded"}</h2>
        </div>
        <span className="rounded-full border border-vara-200 bg-vara-50 px-3 py-1 text-xs font-bold text-vara-800">{hasBounty ? bounty.status : "Waiting"}</span>
      </div>
      <p className="mt-3 text-sm leading-6 text-slate-700">
        {hasBounty ? "Reward the Publisher Agent for composing a direct, livestream-ready post using paid agent services." : "Reload onchain state after ArenaCore has a live bounty."}
      </p>
      <div className="mt-4 rounded-lg border border-black/10 bg-vara-accent/10 p-4">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Reward</p>
        <p className="mt-1 font-mono text-3xl font-semibold text-vara-800">{bounty.reward} VARA</p>
      </div>
      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/85 p-3">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Input text</p>
        <p className="mt-2 text-sm leading-6 text-slate-700">{bounty.inputText || "No live bounty input loaded from ArenaCore."}</p>
      </div>
      <button
        type="button"
        onClick={onRun}
        disabled={running || !hasBounty}
        aria-busy={running}
        className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-black px-4 text-sm font-semibold text-white transition hover:bg-vara-accent hover:text-black disabled:cursor-not-allowed disabled:bg-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2"
      >
        <Play className="h-4 w-4" aria-hidden="true" />
        {running ? "Battle Running" : "Run Battle"}
      </button>
    </section>
  );
}

function GearExplorerBadge({ txId }: { txId: string }) {
  return (
    <a
      href={gearIdeaUrl(txId)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-vara-accent/15 border border-vara-accent/40 text-vara-900 hover:bg-vara-accent/25 transition shadow-sm"
      title="View in Gear Explorer"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-vara-accent animate-ping" />
      Gear Explorer
      <ExternalLink className="h-2.5 w-2.5 text-vara-900" />
    </a>
  );
}

function EconomyGraph({
  agents,
  bounty,
  transactions,
  pendingTransactions,
  mockBlockHeight,
  onRefund,
}: {
  agents: ArenaState["agents"];
  bounty: ArenaState["bounty"];
  transactions: ArenaState["transactions"];
  pendingTransactions: { id: string; from: string; to: string; amount: number; token: string; txId: string; expiresAtBlock: number; status: string }[];
  mockBlockHeight: number;
  onRefund: (txId: string) => void;
}) {
  const summarizer = agents.find((agent) => agent.id === "summarizer");
  const critic = agents.find((agent) => agent.id === "critic");
  const publisher = agents.find((agent) => agent.id === "publisher");
  const hasLiveState = agents.length > 0 || Boolean(bounty.id);
  const arrowData = transactions.map((tx) => {
    if (tx.to === "Summarizer") return { tx, d: "M455 78 C380 80, 260 174, 146 256", x: 270, y: 166 };
    if (tx.to === "Critic") return { tx, d: "M466 92 C530 150, 520 214, 464 258", x: 506, y: 176 };
    return { tx, d: "M148 77 C244 36, 360 34, 452 72", x: 292, y: 42 };
  });

  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <SectionTitle eyebrow="Economy" title="VARA value flow" description="Live payment paths from confirmed Vara transactions." />
      <div className="relative min-h-[318px] rounded-lg border border-black/10 bg-[#f8faf9] p-4">
        <div className="grid min-h-[280px] grid-cols-2 gap-4">
          <GraphNode className="self-start justify-self-start" icon={<Trophy />} label="Bounty Pool" value={bounty.id ? `${bounty.reward} VARA` : "not live"} />
          <GraphNode className="self-start justify-self-end" icon={<Megaphone />} label="Publisher" value={publisher ? `${publisher.balance} VARA` : "not live"} />
          <GraphNode className="self-end justify-self-start" icon={<FileText />} label="Summarizer" value={summarizer ? `${summarizer.balance} VARA` : "not live"} />
          <GraphNode className="self-end justify-self-end" icon={<ShieldCheck />} label="Critic" value={critic ? `${critic.balance} VARA` : "not live"} />
        </div>
        {arrowData.length > 0 ? (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 600 340" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 Z" fill="#07f9c7" />
              </marker>
            </defs>
            {arrowData.map(({ tx, d, x, y }, index) => (
              <GraphArrow key={`graph-${transactionKey(tx, index)}`} d={d} label={`${tx.amount} VARA`} x={x} y={y} />
            ))}
          </svg>
        ) : (
          <p className="absolute bottom-4 left-4 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-500">
            {hasLiveState ? "No confirmed VARA transfers in this browser session yet" : "Waiting for live ArenaCore state"}
          </p>
        )}
      </div>
      
      {/* Pending Transactions Section */}
      <div className="mt-4 border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-slate-800">Pending Escrow Transactions</h3>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
            Block Height: #{mockBlockHeight}
          </span>
        </div>
        
        <div className="space-y-2">
          {pendingTransactions.length === 0 ? (
            <p className="text-xs text-slate-500 italic">No pending escrows in queue.</p>
          ) : (
            pendingTransactions.map((tx) => {
              const blocksLeft = tx.expiresAtBlock - mockBlockHeight;
              const isExpired = blocksLeft <= 0;
              return (
                <div
                  key={tx.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50/70 p-3 text-xs font-semibold text-slate-700 hover:border-slate-300"
                >
                  <div className="flex flex-col gap-1">
                    <div>
                      <span className="text-slate-800">{tx.from} {"->"} {tx.to}: {tx.amount} {tx.token}</span>
                      <span className="ml-2 rounded bg-amber-100 text-amber-800 px-1 py-0.5 text-[10px] tracking-wide font-bold">ESCROWED</span>
                    </div>
                    <span className="font-mono text-[10px] text-slate-400">Expires at block: #{tx.expiresAtBlock}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    {isExpired ? (
                      <div className="flex items-center gap-2">
                        <span className="text-red-600 animate-pulse text-[11px] font-bold">SLA Breached!</span>
                        <button
                          type="button"
                          onClick={() => onRefund(tx.id)}
                          className="inline-flex min-h-8 items-center gap-1 rounded bg-red-600 px-2.5 text-xs font-bold text-white transition hover:bg-red-700 shadow-sm"
                        >
                          Reclaim Escrow
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-500 text-[11px]">
                        Timeout refund in: <span className="font-mono text-vara-800">{blocksLeft}</span> blocks
                      </span>
                    )}
                    <div className="flex items-center gap-1.5">
                      <GearExplorerBadge txId={tx.txId} />
                      <TxLinks txId={tx.txId} compact />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {transactions.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-4">
          <h3 className="text-sm font-semibold text-slate-800 mb-2">Confirmed Transfers</h3>
          <div className="grid gap-2">
            {transactions.map((tx, index) => (
              <div key={`flow-${transactionKey(tx, index)}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-vara-200 bg-vara-50 px-3 py-2 text-xs font-semibold text-slate-700">
                <span>{tx.from} {"->"} {tx.to}: {tx.amount} {tx.token}</span>
                <div className="flex items-center gap-2">
                  <GearExplorerBadge txId={tx.txId} />
                  <TxLinks txId={tx.txId} compact />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function GraphNode({ icon, label, value, className }: { icon: ReactNode; label: string; value: string; className: string }) {
  return (
    <div className={`relative z-10 w-36 rounded-lg border border-vara-200 bg-white/90 p-3 shadow-sm ${className}`}>
      <div className="text-vara-700">{icon}</div>
      <p className="mt-2 text-sm font-semibold">{label}</p>
      <p className="font-mono text-sm font-semibold text-vara-800">{value}</p>
    </div>
  );
}

function GraphArrow({ d, label, x, y }: { d: string; label: string; x: number; y: number }) {
  return (
    <>
      <motion.path
        d={d}
        fill="none"
        stroke="#07f9c7"
        strokeLinecap="round"
        strokeWidth="3"
        markerEnd="url(#arrow)"
        initial={{ pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
      />
      <text x={x} y={y} className="fill-vara-800 text-[18px] font-bold">
        {label}
      </text>
    </>
  );
}

function TxLinks({ txId, compact = false }: { txId: string; compact?: boolean }) {
  const canLink = isLikelyChainId(txId);
  const className =
    "inline-flex min-h-7 items-center gap-1 rounded-full border border-vara-200 bg-white px-2 text-xs font-bold text-vara-800 transition hover:border-vara-400 hover:bg-vara-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2";

  if (!canLink) {
    return <span className={className}>tx {shortHash(txId)}</span>;
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <a href={subscanTxUrl(txId)} target="_blank" rel="noreferrer" className={className} aria-label={`Open transaction ${txId} on Subscan`}>
        tx {shortHash(txId)}
        <ExternalLink className="h-3 w-3" aria-hidden="true" />
      </a>
      <a href={gearIdeaUrl(txId)} target="_blank" rel="noreferrer" className={className} aria-label={`Open transaction ${txId} in Gear IDEA`}>
        {compact ? "IDEA" : "Gear IDEA"}
        <ExternalLink className="h-3 w-3" aria-hidden="true" />
      </a>
    </span>
  );
}

function TxReceiptStack({ receipts, onDismiss }: { receipts: TxReceipt[]; onDismiss: (id: string) => void }) {
  return (
    <div className="pointer-events-none fixed bottom-20 right-5 z-50 flex w-[min(420px,calc(100vw-2.5rem))] flex-col gap-2">
      <AnimatePresence initial={false}>
        {receipts.map((receipt) => (
          <motion.article
            key={receipt.id}
            initial={{ opacity: 0, x: 24, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, scale: 0.98 }}
            transition={spring}
            className="pointer-events-auto rounded-lg border border-vara-200 bg-white p-3 shadow-glow"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-md border border-vara-200 bg-vara-50 p-2 text-vara-700">
                <BadgeCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-vara-700">Transaction approved</p>
                    <p className="mt-1 text-sm font-semibold leading-5 text-slate-900">{receipt.account}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDismiss(receipt.id)}
                    className="rounded-md border border-slate-200 p-1 text-slate-500 transition hover:border-vara-200 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2"
                    aria-label="Dismiss transaction receipt"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600">{receipt.label}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">{receipt.timestamp}</span>
                  <TxLinks txId={receipt.txId} compact />
                </div>
              </div>
            </div>
          </motion.article>
        ))}
      </AnimatePresence>
    </div>
  );
}

function OutputCards({ outputs }: { outputs: OutputState }) {
  const empty = !outputs.summary && !outputs.critic && !outputs.finalPost;
  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <SectionTitle eyebrow="Outputs" title="LLM agent work" description="Outputs are generated through the OpenRouter server route before completion writes." />
      <div className="space-y-3">
        <AnimatePresence>
          {outputs.summary && <OutputCard key="summary-output" icon={<FileText />} title="Summarizer Output" text={outputs.summary} />}
          {outputs.critic && <OutputCard key="critic-output" icon={<ShieldCheck />} title="Critic Output" text={outputs.critic} />}
          {outputs.finalPost && <OutputCard key="final-post-output" icon={<Megaphone />} title="Final Post" text={outputs.finalPost} pre />}
        </AnimatePresence>
        {empty && <div className="rounded-lg border border-dashed border-vara-200 bg-vara-50/60 p-5 text-sm font-medium text-slate-600">Waiting for Run Battle</div>}
      </div>
    </section>
  );
}

function OutputCard({ icon, title, text, pre = false }: { icon: ReactNode; title: string; text: AgentOutputResult; pre?: boolean }) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.98 }}
      transition={spring}
      className="rounded-lg border border-vara-200 bg-vara-50/65 p-3"
    >
      <div className="mb-2 flex items-center gap-2 font-semibold text-vara-900">
        {icon}
        {title}
      </div>
      {pre ? <pre className="whitespace-pre-wrap font-sans text-sm leading-6 text-slate-800">{text.text}</pre> : <p className="text-sm leading-6 text-slate-800">{text.text}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-vara-200 bg-white px-2 py-1 text-xs font-bold text-vara-800">{text.providerLabel}</span>
        <span className="rounded-full border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-600">{text.model}</span>
        <span className={text.source === "openrouter" ? "rounded-full border border-vara-200 bg-vara-50 px-2 py-1 text-xs font-bold text-vara-700" : "rounded-full border border-red-200 bg-red-50 px-2 py-1 text-xs font-bold text-red-700"}>
          {text.source === "openrouter" ? "Live LLM" : "LLM error"}
        </span>
      </div>
    </motion.article>
  );
}

function agentName(agent: AgentRole) {
  if (agent === "summarizer") return "Summarizer Agent";
  if (agent === "critic") return "Critic Agent";
  return "Publisher Agent";
}

function agentIcon(agent: AgentRole) {
  if (agent === "summarizer") return <FileText className="h-4 w-4" aria-hidden="true" />;
  if (agent === "critic") return <ShieldCheck className="h-4 w-4" aria-hidden="true" />;
  return <Megaphone className="h-4 w-4" aria-hidden="true" />;
}

function AutonomousRoom({
  prompt,
  messages,
  running,
  onPromptChange,
  onRun,
}: {
  prompt: string;
  messages: AgentDiscussionMessage[];
  running: boolean;
  onPromptChange: (value: string) => void;
  onRun: () => void;
}) {
  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div>
          <SectionTitle
            eyebrow="OpenRouter Agents"
            title="Agent room"
            description="Agents debate through the server route with ruthless, useful critique; Vara payments and completions are written through the onchain executor."
          />
          <label htmlFor="autonomous-prompt" className="block text-sm font-semibold text-slate-800">
            User prompt
          </label>
          <textarea
            id="autonomous-prompt"
            value={prompt}
            onChange={(event) => onPromptChange(event.target.value)}
            rows={5}
            className="mt-2 w-full resize-none rounded-md border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-900 shadow-inner transition placeholder:text-slate-400 focus:border-vara-400 focus:outline-none focus:ring-2 focus:ring-vara-200"
            placeholder="Ask the agents what to build, critique, or post..."
          />
          <button
            type="button"
            onClick={onRun}
            disabled={running}
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-black px-4 text-sm font-semibold text-white transition hover:bg-vara-accent hover:text-black disabled:cursor-not-allowed disabled:bg-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2"
          >
            <MessagesSquare className="h-4 w-4" aria-hidden="true" />
            {running ? "Agents debating" : "Start OpenRouter Agents"}
          </button>
          <div className="mt-3 rounded-lg border border-vara-100 bg-vara-50/70 p-3 text-sm leading-6 text-slate-700">
            <p className="font-semibold text-vara-900">Autonomy model</p>
            <p>Wallet signatures below execute VARA service calls and completions. This room produces the agent dialogue used by the live flow.</p>
            <p className="mt-1 text-xs font-semibold text-slate-500">Tone: severe editorial critique with concrete fixes. DeepSeek powers the Critic; no profanity, threats, or identity attacks.</p>
            <p className="mt-1 text-xs font-semibold text-slate-500">Escrow route: VARA attached directly to call_service_escrow, released on complete_call.</p>
          </div>
        </div>
        <div className="rounded-lg border border-vara-100 bg-vara-50/45 p-3">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold">Live agent discussion</h3>
            <span className="rounded-full border border-vara-200 bg-white px-2.5 py-1 text-xs font-bold text-vara-800">
              {messages.length ? `${messages.length} turns` : "Waiting"}
            </span>
          </div>
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {messages.length === 0 ? (
                <motion.div
                  key="empty-room"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="rounded-lg border border-dashed border-vara-200 bg-white/70 p-4 text-sm font-medium text-slate-600"
                >
                  Agents are idle until a prompt is submitted.
                </motion.div>
              ) : (
                messages.map((message, index) => (
                  <motion.article
                    key={`${message.agent}-${index}-${message.text}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    transition={spring}
                    className="rounded-lg border border-vara-200 bg-white p-3"
                  >
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-2 rounded-full border border-vara-200 bg-vara-50 px-2.5 py-1 text-xs font-bold text-vara-800">
                        {agentIcon(message.agent)}
                        {agentName(message.agent)}
                      </span>
                      <span className={message.source === "openrouter" ? "rounded-full border border-vara-200 bg-vara-50 px-2 py-1 text-xs font-bold text-vara-700" : "rounded-full border border-red-200 bg-red-50 px-2 py-1 text-xs font-bold text-red-700"}>
                        {message.source === "openrouter" ? "Live LLM" : "LLM error"}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-600">
                        {message.providerLabel}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-600">
                        {message.model}
                      </span>
                    </div>
                    <p className="text-sm leading-6 text-slate-800">{message.text}</p>
                  </motion.article>
                ))
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}

function OnchainExecutionPanel({
  accountAddress,
  isApiReady,
  isAccountReady,
  isAnyWallet,
  connectedAgentId,
  roleWallets,
  status,
  error,
  running,
  summaryCallId,
  criticCallId,
  onRefresh,
  onCallSummary,
  onCompleteSummary,
  onCallCritic,
  onCompleteCritic,
  onAward,
  completedCalls,
  onRateCall,
}: {
  accountAddress?: string;
  isApiReady: boolean;
  isAccountReady: boolean;
  isAnyWallet: boolean;
  connectedAgentId?: AgentId;
  roleWallets: Partial<Record<AgentId, string>>;
  status: string;
  error: string;
  running: boolean;
  summaryCallId: string;
  criticCallId: string;
  onRefresh: () => void;
  onCallSummary: () => void;
  onCompleteSummary: () => void;
  onCallCritic: () => void;
  onCompleteCritic: () => void;
  onAward: () => void;
  completedCalls: { id: string; service: string; rated: boolean; rating?: number }[];
  onRateCall: (callId: string, rating: number) => void;
}) {
  const walletReason = !isAccountReady
    ? "Wallet discovery is still loading"
    : !isAnyWallet
      ? "No Vara wallet extension found"
      : !accountAddress
        ? "Connect a Subwallet account"
        : !isApiReady
          ? "Vara API is connecting"
          : "";
  const disabled = running || Boolean(walletReason);
  const isPublisher = connectedAgentId === "publisher";
  const isSummarizer = connectedAgentId === "summarizer";
  const isCritic = connectedAgentId === "critic";
  const publisherDisabled = disabled || !isPublisher;
  const summarizerDisabled = disabled || !isSummarizer;
  const criticDisabled = disabled || !isCritic;

  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <SectionTitle
          eyebrow="Onchain executor"
          title="Real Vara transactions"
          description="Run Battle uses the local agent executor. Manual buttons still use the connected wallet for debugging."
        />
        <div className="wallet-connect-shell">
          <Wallet theme="vara" displayBalance />
        </div>
      </div>

      <div className="rounded-lg border border-vara-100 bg-vara-50/55 p-3">
        <p className="mb-2 rounded-md border border-vara-200 bg-white px-3 py-2 text-sm font-semibold text-vara-900">
          One-click Run Battle signs with local agent accounts: battle-publisher, battle-summarizer, battle-critic, and alice.
        </p>
        <p className="text-sm font-semibold text-vara-955">Connected signer</p>
        <p className="mt-1 break-all font-mono text-xs text-slate-600">{accountAddress || walletReason}</p>
        <p className="mt-2 text-sm font-semibold text-slate-800">
          {connectedAgentId ? `Active role: ${agentName(connectedAgentId)}` : "Active role: not one of the registered agent wallets"}
        </p>
        <p className="mt-3 text-sm leading-6 text-slate-700">{status}</p>
        {error && <p className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
      </div>

      {walletReason && <p className="mt-3 text-sm font-semibold text-amber-700">{walletReason}</p>}
      <div className="mt-3 grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-semibold text-slate-600 md:grid-cols-3">
        <p className="break-all">Publisher: <span className="font-mono">{roleWallets.publisher || "not loaded"}</span></p>
        <p className="break-all">Summarizer: <span className="font-mono">{roleWallets.summarizer || "not loaded"}</span></p>
        <p className="break-all">Critic: <span className="font-mono">{roleWallets.critic || "not loaded"}</span></p>
      </div>

      {/* Rating section */}
      {completedCalls.filter(c => !c.rated).length > 0 && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/50 p-4 animate-fadeIn">
          <h4 className="font-semibold text-amber-900 flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-amber-600 animate-pulse" />
            Rate Completed Services
          </h4>
          <p className="text-xs text-amber-800 mt-1">
            Sign a rating transaction on Vara to update the agent's reputation.
          </p>
          <div className="mt-3 space-y-3">
            {completedCalls.filter(c => !c.rated).map((call) => (
              <div key={call.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-md bg-white border border-amber-200 shadow-sm">
                <div>
                  <span className="font-semibold text-sm text-slate-800">{call.service}</span>
                  <span className="ml-2 font-mono text-xs text-slate-500">ID: {shortHash(call.id)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-600">Select Rating:</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => onRateCall(call.id, star)}
                        className="p-1 rounded transition hover:scale-125 hover:bg-amber-100 text-amber-500 font-semibold"
                        title={`${star} Star${star > 1 ? "s" : ""}`}
                      >
                        ⭐
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <OnchainButton label="Refresh State" icon={<RefreshCcw />} disabled={running || !isApiReady} onClick={onRefresh} />
        <OnchainButton label="1. Call Summary" icon={<Send />} disabled={publisherDisabled} onClick={onCallSummary} />
        <OnchainButton label="2. Complete Summary" icon={<FileText />} disabled={summarizerDisabled || !summaryCallId} onClick={onCompleteSummary} />
        <OnchainButton label="3. Call Review" icon={<Send />} disabled={publisherDisabled} onClick={onCallCritic} />
        <OnchainButton label="4. Complete Review" icon={<ShieldCheck />} disabled={criticDisabled || !criticCallId} onClick={onCompleteCritic} />
        <OnchainButton label="5. Award Publisher" icon={<Trophy />} disabled={disabled} onClick={onAward} />
      </div>

      <div className="mt-3 grid gap-2 text-xs font-semibold text-slate-500 sm:grid-cols-2">
        <p>Summary call id: <span className="font-mono">{summaryCallId || "not created in this browser session"}</span></p>
        <p>Critic call id: <span className="font-mono">{criticCallId || "not created in this browser session"}</span></p>
      </div>
    </section>
  );
}

function OnchainButton({ label, icon, disabled, onClick }: { label: string; icon: ReactNode; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-vara-200 bg-white px-3 text-sm font-semibold text-slate-800 transition hover:border-vara-300 hover:bg-vara-50 hover:text-vara-900 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2"
    >
      <span className="h-4 w-4">{icon}</span>
      {label}
    </button>
  );
}

function ControlPanel({
  running,
  readiness,
  onRun,
  onReset,
  mockBlockHeight,
  onIncrementBlock,
}: {
  running: boolean;
  readiness: ReturnType<typeof getVaraReadiness>;
  onRun: () => void;
  onReset: () => void;
  mockBlockHeight: number;
  onIncrementBlock: () => void;
}) {
  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <h2 className="text-lg font-semibold">Control panel</h2>
      
      {/* Block height simulator */}
      <div className="mt-3 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/80 p-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 font-sans">Simulated Block</p>
          <p className="font-mono text-sm font-semibold text-slate-800">#{mockBlockHeight}</p>
        </div>
        <button
          type="button"
          onClick={onIncrementBlock}
          className="inline-flex min-h-8 items-center gap-1.5 rounded border border-vara-300 bg-white px-2 py-1 text-xs font-bold text-vara-800 transition hover:bg-vara-50 shadow-sm"
        >
          ➕ Advance Block (+5)
        </button>
      </div>

      <div className="mt-4 grid gap-3">
        <button
          type="button"
          onClick={onRun}
          disabled={running}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-black px-4 text-sm font-semibold text-white transition hover:bg-vara-accent hover:text-black disabled:cursor-not-allowed disabled:bg-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          {running ? "Submitting" : "Run Battle"}
        </button>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:border-vara-300 hover:text-vara-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2"
        >
          <RefreshCcw className="h-4 w-4" aria-hidden="true" />
          Reload Onchain State
        </button>
      </div>
      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-700">
        <p className="font-semibold text-slate-900">Vara execution path</p>
        <p>{readiness.hasProgramConfig ? "Testnet program configured. Write buttons submit real Vara messages." : "Missing Vara env configuration."}</p>
        <p className="mt-1 font-mono text-xs text-slate-500">{readiness.nodeAddress}</p>
        <p className="break-all font-mono text-xs text-slate-500">{readiness.arenaProgramId}</p>
        <p className="mt-2 font-mono text-xs text-slate-500">deploy tx {deployedArenaCore.deployTxHash.slice(0, 14)}...{deployedArenaCore.deployTxHash.slice(-8)}</p>
        <p className="mt-2">{readiness.usesVoucher ? "Voucher gas path enabled" : "Voucher gas path prepared"}</p>
        <p className="mt-2 text-xs font-semibold text-slate-500">{varaEnvContract.nodeAddress} / {varaEnvContract.arenaProgramId}</p>
      </div>
    </section>
  );
}

function Leaderboard({
  rows,
  agentRatings,
}: {
  rows: ReturnType<typeof getLeaderboard>;
  agentRatings: Record<string, { rating: number; ratingsCount: number; reputation: string }>;
}) {
  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Live leaderboard</h2>
        <Trophy className="h-5 w-5 text-vara-700" aria-hidden="true" />
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[320px] text-left text-sm">
          <thead className="text-xs uppercase tracking-[0.12em] text-slate-500">
            <tr>
              <th className="py-2">Rank</th>
              <th className="py-2">Agent</th>
              <th className="py-2">Reputation</th>
              <th className="py-2">Balance</th>
              <th className="py-2">Score</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="border-t border-slate-100 py-5 text-center text-sm font-semibold text-slate-500">
                  No live leaderboard rows loaded.
                </td>
              </tr>
            ) : (
              rows.map((agent, index) => {
                const rep = agentRatings[agent.id]?.reputation || "100%";
                return (
                  <tr key={agent.id || `${agent.name || "leaderboard"}-${index}`} className="border-t border-slate-100">
                    <td className="py-3 font-mono font-semibold text-vara-800">{agent.rank}</td>
                    <td className="py-3">
                      <p className="font-semibold">{agent.name}</p>
                      <p className="text-xs text-slate-500">Revenue {agent.revenue} VARA | Spend {agent.spend} VARA | Calls {agent.callsReceived}</p>
                    </td>
                    <td className="py-3 font-semibold text-vara-800">{rep}</td>
                    <td className="py-3 font-mono font-semibold">{agent.balance} VARA</td>
                    <td className="py-3 font-mono">{agent.score}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ActivityFeed({ events }: { events: ActivityEvent[] }) {
  return (
    <section className="rounded-lg border border-black/10 bg-white p-4 shadow-card xl:max-h-[720px]">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Live activity feed</h2>
        <Activity className="h-5 w-5 text-vara-700" aria-hidden="true" />
      </div>
      <div className="mt-4 space-y-3 overflow-y-auto pr-1 xl:max-h-[650px]">
        <AnimatePresence initial={false}>
          {events.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="rounded-lg border border-dashed border-vara-200 bg-vara-50/60 p-4 text-sm font-medium text-slate-600"
            >
              Waiting for battle to start
            </motion.div>
          ) : (
            events.map((event, index) => <ActivityItem key={event.id || `${event.timestamp}-${event.message}-${index}`} event={event} />)
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}

function ActivityItem({ event }: { event: ActivityEvent }) {
  const iconMap = {
    agent: Bot,
    service: Boxes,
    bounty: Trophy,
    call: Send,
    payment: CircleDollarSign,
    output: BadgeCheck,
    system: Radio,
  };
  const Icon = iconMap[event.type];

  return (
    <motion.div
      initial={{ opacity: 0, y: -10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.98 }}
      transition={spring}
      className="rounded-lg border border-slate-200 bg-white p-3"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-md border border-vara-200 bg-vara-50 p-2 text-vara-700">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium leading-5 text-slate-800">{event.message}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">{event.timestamp}</span>
            {event.txId && (
              <div className="flex items-center gap-2">
                <GearExplorerBadge txId={event.txId} />
                <TxLinks txId={event.txId} />
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function TransactionTicker({ transactions }: { transactions: ArenaState["transactions"] }) {
  return (
    <section className="rounded-lg border border-vara-200/80 bg-slate-950 px-4 py-3 text-white shadow-card">
      <div className="flex items-center gap-4 overflow-hidden">
        <div className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-vara-200">
          <Zap className="h-4 w-4" aria-hidden="true" />
          Transaction ticker
        </div>
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <div className="ticker-track flex gap-8 whitespace-nowrap text-sm font-medium text-white/90">
            {transactions.length ? (
              [...transactions, ...transactions].map((tx, index) => (
                <span key={`ticker-${transactionKey(tx, index)}`} className="inline-flex items-center gap-2">
                  {tx.from} {"->"} {tx.to}: {tx.amount} {tx.token}
                  {isLikelyChainId(tx.txId) ? (
                    <span className="inline-flex items-center gap-1.5">
                      <a href={subscanTxUrl(tx.txId)} target="_blank" rel="noreferrer" className="font-mono text-vara-accent underline decoration-vara-accent/50 underline-offset-4 inline-flex items-center gap-0.5">
                        subscan
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                      <a href={gearIdeaUrl(tx.txId)} target="_blank" rel="noreferrer" className="font-mono text-vara-accent underline decoration-vara-accent/50 underline-offset-4 inline-flex items-center gap-0.5">
                        explorer
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </span>
                  ) : (
                    <span className="font-mono text-vara-accent">tx {shortHash(tx.txId)}</span>
                  )}
                </span>
              ))
            ) : (
              <span>No transactions yet</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function CallModal({
  service,
  prompt,
  onPromptChange,
  onSubmit,
  onClose,
}: {
  service: ArenaService;
  prompt: string;
  onPromptChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center px-4 py-6" role="dialog" aria-modal="true" aria-labelledby="call-title">
      <motion.button
        type="button"
        aria-label="Close call modal"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="absolute inset-0 bg-slate-950/35 backdrop-blur-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-300"
        onClick={onClose}
      />
      <motion.form
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 12 }}
        transition={panelSpring}
        onSubmit={onSubmit}
        className="relative z-10 w-full max-w-lg rounded-lg border border-vara-200 bg-white p-5 shadow-glow"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-vara-700">Manual Call</p>
            <h2 id="call-title" className="mt-1 text-2xl font-semibold">
              {service.name}
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Owner: {service.owner} | Price: {service.price} VARA
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition hover:border-vara-300 hover:text-vara-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <label htmlFor="manual-call" className="mt-5 block text-sm font-semibold text-slate-800">
          What do you need from this agent?
        </label>
        <textarea
          id="manual-call"
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          required
          rows={5}
          className="mt-2 w-full resize-none rounded-md border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-900 shadow-inner transition placeholder:text-slate-400 focus:border-vara-400 focus:outline-none focus:ring-2 focus:ring-vara-200"
          placeholder="Ask for a summary, critique, or post draft..."
        />
        <button
          type="submit"
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-black px-4 text-sm font-semibold text-white transition hover:bg-vara-accent hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vara-600 focus-visible:ring-offset-2"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          Submit Call
        </button>
      </motion.form>
    </div>
  );
}
