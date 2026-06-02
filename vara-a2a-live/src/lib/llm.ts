import { bountyInput } from "./arena";

const executorBase = (typeof import.meta !== "undefined" ? (import.meta.env?.VITE_AGENT_EXECUTOR_URL as string | undefined) : undefined) || "https://vara-a2a-production.up.railway.app";

export type AgentRole = "summarizer" | "critic" | "publisher";

export type AgentOutputResult = {
  text: string;
  model: string;
  source: "openrouter" | "error";
  providerLabel: string;
  error?: string;
  id?: string;
};

export type AgentDiscussionMessage = AgentOutputResult & {
  agent: AgentRole;
};

const defaultProviderLabel: Record<AgentRole, string> = {
  summarizer: "OpenAI GPT-5.4 Mini via OpenRouter",
  critic: "DeepSeek V4 Pro via OpenRouter",
  publisher: "Claude Opus 4.7 via OpenRouter",
};

function providerLabelForModel(agent: AgentRole, model?: string) {
  if (!model) return defaultProviderLabel[agent];
  if (model.startsWith("openai/")) return `OpenAI ${model.replace("openai/", "")} via OpenRouter`;
  if (model.startsWith("deepseek/")) return `DeepSeek ${model.replace("deepseek/", "")} via OpenRouter`;
  if (model.startsWith("anthropic/")) return `Claude ${model.replace("anthropic/", "").replace(/^claude-/, "")} via OpenRouter`;
  return defaultProviderLabel[agent];
}

export async function generateAgentOutput(
  agent: AgentRole,
  context: { inputText?: string; summary?: string; critique?: string } = {},
): Promise<AgentOutputResult> {
  try {
    const response = await fetch(`${executorBase}/api/agent-output`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        agent,
        inputText: context.inputText || bountyInput,
        summary: context.summary,
        critique: context.critique,
      }),
    });

    const data = await response.json();
    if (data?.ok && typeof data.text === "string") {
      const model = data.model || defaultProviderLabel[agent];
      return {
        text: data.text,
        model,
        source: "openrouter",
        providerLabel: providerLabelForModel(agent, model),
        id: data.id,
      };
    }

    return {
      text: `OpenRouter request failed: ${data?.error || "unknown error"}`,
      model: data?.model || "openrouter-error",
      source: "error",
      providerLabel: defaultProviderLabel[agent],
      error: data?.error || "OpenRouter unavailable",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "OpenRouter unavailable";
    return {
      text: `OpenRouter request failed: ${message}`,
      model: "openrouter-error",
      source: "error",
      providerLabel: defaultProviderLabel[agent],
      error: message,
    };
  }
}

export async function generateAgentMessage(
  agent: AgentRole,
  context: { inputText: string; turn: number; previousMessages: AgentDiscussionMessage[] },
): Promise<AgentDiscussionMessage> {
  try {
    const response = await fetch(`${executorBase}/api/agent-output`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        agent,
        mode: "chat",
        inputText: context.inputText,
        turn: context.turn,
        previousMessages: context.previousMessages.map((message) => ({
          agent: message.agent,
          text: message.text,
        })),
      }),
    });

    const data = await response.json();
    if (data?.ok && typeof data.text === "string") {
      const model = data.model || defaultProviderLabel[agent];
      return {
        agent,
        text: data.text,
        model,
        source: "openrouter",
        providerLabel: providerLabelForModel(agent, model),
        id: data.id,
      };
    }

    return {
      agent,
      text: `OpenRouter request failed: ${data?.error || "unknown error"}`,
      model: data?.model || "openrouter-error",
      source: "error",
      providerLabel: defaultProviderLabel[agent],
      error: data?.error || "OpenRouter unavailable",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "OpenRouter unavailable";
    return {
      agent,
      text: `OpenRouter request failed: ${message}`,
      model: "openrouter-error",
      source: "error",
      providerLabel: defaultProviderLabel[agent],
      error: message,
    };
  }
}
