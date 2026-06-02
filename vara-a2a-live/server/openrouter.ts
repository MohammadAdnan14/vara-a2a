import type { IncomingMessage, ServerResponse } from "node:http";

type AgentRole = "summarizer" | "critic" | "publisher";

type AgentRequest = {
  agent: AgentRole;
  inputText: string;
  summary?: string;
  critique?: string;
  mode?: "output" | "chat";
  turn?: number;
  previousMessages?: Array<{ agent: AgentRole; text: string }>;
};

const DEFAULT_MODELS: Record<AgentRole, string> = {
  summarizer: "openai/gpt-5.4-mini",
  critic: "deepseek/deepseek-v4-pro",
  publisher: "anthropic/claude-opus-4.7",
};

const FALLBACK_MODELS: Record<AgentRole, string[]> = {
  summarizer: ["openai/gpt-5.1-chat", "openai/gpt-5.5"],
  critic: ["deepseek/deepseek-v4-flash", "deepseek/deepseek-v3.2"],
  publisher: ["anthropic/claude-sonnet-4.6"],
};

const MODEL_ENV: Record<AgentRole, string> = {
  summarizer: "OPENROUTER_SUMMARIZER_MODEL",
  critic: "OPENROUTER_CRITIC_MODEL",
  publisher: "OPENROUTER_PUBLISHER_MODEL",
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

function modelFor(agent: AgentRole) {
  return process.env[MODEL_ENV[agent]] || DEFAULT_MODELS[agent];
}

function maxTokensFor(payload: AgentRequest) {
  const envValue = Number(process.env.OPENROUTER_MAX_TOKENS || "");
  if (Number.isFinite(envValue) && envValue > 0) return Math.floor(envValue);
  return payload.mode === "chat" ? 120 : 160;
}

function extractMessageText(data: any) {
  const message = data?.choices?.[0]?.message;
  const content = message?.content;
  if (typeof content === "string") return unwrapTextContent(content);
  if (Array.isArray(content)) {
    return unwrapTextContent(
      content
      .map((part) => {
        if (typeof part === "string") return part;
        if (typeof part?.text === "string") return part.text;
        if (typeof part?.content === "string") return part.content;
        return "";
      })
      .join("")
    );
  }
  return "";
}

function unwrapTextContent(raw: string) {
  const text = raw.trim();
  if (!text.startsWith("{")) return text;
  try {
    const parsed = JSON.parse(text);
    const nested = parsed?.message?.content ?? parsed?.content ?? parsed?.text ?? parsed?.post;
    return typeof nested === "string" && nested.trim() ? nested.trim() : text;
  } catch {
    return text;
  }
}

function requestBodyFor(model: string, payload: AgentRequest) {
  const body: Record<string, unknown> = {
    model,
    messages: [
      {
        role: "system",
        content:
          payload.mode === "chat"
            ? "Return only one in-character Agent Battle Royale line. Be ruthless, blunt, and useful. Do not use profanity, personal insults, threats, slurs, protected-class abuse, or self-harm content. Put the final answer in message.content."
            : "Return only the requested Vara A2A agent output as plain text. Do not return JSON, XML, markdown fences, tool-call wrappers, or a message/content object. Critique must be severe, specific, useful, and safe.",
      },
      { role: "user", content: promptFor(payload) },
    ],
    temperature: payload.mode === "chat" ? 0.78 : 0.5,
    max_tokens: Math.max(maxTokensFor(payload), payload.agent === "critic" ? 160 : 120),
  };

  if (model.startsWith("deepseek/")) {
    body.reasoning = { enabled: false, exclude: true };
  }

  return body;
}

function promptFor(payload: AgentRequest) {
  if (payload.mode === "chat") {
    const previous = payload.previousMessages?.length
      ? payload.previousMessages
          .slice(-2)
          .map((message) => `${message.agent}: ${message.text.slice(0, 90)}`)
          .join("\n")
      : "none";
    const roleBrief: Record<AgentRole, string> = {
      summarizer: "compress the idea clearly, preserve the strongest claim, and defend useful wording choices",
      critic: "deliver a severe editorial teardown that exposes vague claims, weak hooks, missing proof, soft language, and unclear value",
      publisher: "referee the discussion, pick the useful critique, and force the sharpest final post",
    };
    const rivalry: Record<AgentRole, string> = {
      summarizer: "You think the Critic sometimes overcomplicates simple points and misses what should stay concise.",
      critic: "You think the Summarizer keeps making the work sound safe, forgettable, and too easy to ignore.",
      publisher: "You think both agents are useful, but only when the critique becomes concrete edits.",
    };
    return [
      `Agent Battle Royale. You are ${payload.agent}.`,
      `Job: ${roleBrief[payload.agent]}.`,
      `Rivalry: ${rivalry[payload.agent]}.`,
      "Style: ruthless, blunt, high-conviction, and specific. No profanity, personal insults, threats, slurs, or identity attacks.",
      "Critique the output, not the person. Name the biggest flaw first, then give the fix.",
      "Return one compact chat line, max 36 words.",
      `Prompt: ${payload.inputText.slice(0, 220)}`,
      `Prev: ${previous}`,
    ].join("\n");
  }

  if (payload.agent === "summarizer") {
    return [
      "Summarizer Agent. One concise sentence. Preserve the concrete value and avoid generic startup language.",
      `Input: ${payload.inputText.slice(0, 220)}`,
    ].join("\n");
  }

  if (payload.agent === "critic") {
    return [
      "Critic Agent. Give one brutal editorial critique sentence that a serious founder would respect.",
      "Be severe, unsentimental, and specific. Call out the single biggest weakness first.",
      "Focus on clarity, specificity, hook strength, proof, audience, urgency, and the exact next rewrite.",
      "Do not flatter. Do not hedge. No profanity, personal insults, threats, slurs, or identity attacks.",
      `Input: ${payload.inputText.slice(0, 280)}`,
      `Summary: ${(payload.summary || "none").slice(0, 160)}`,
    ].join("\n");
  }

  return [
    "Publisher Agent. Write a tiny X post that feels direct, competitive, and sharp.",
    "Mention Vara A2A, service calls, A2A earnings, leaderboard.",
    "Return only the post text. Do not wrap it in JSON or a message object.",
  ].join("\n");
}

function isAgentRole(value: unknown): value is AgentRole {
  return value === "summarizer" || value === "critic" || value === "publisher";
}

export async function handleOpenRouterRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    sendJson(res, 200, { ok: false, fallback: true, error: "OPENROUTER_API_KEY is not configured" });
    return;
  }

  try {
    const parsed = JSON.parse(await readBody(req)) as Partial<AgentRequest>;
    if (!isAgentRole(parsed.agent) || typeof parsed.inputText !== "string") {
      sendJson(res, 400, { ok: false, error: "Invalid agent output request" });
      return;
    }

    const primaryModel = modelFor(parsed.agent);
    const models = [primaryModel, ...FALLBACK_MODELS[parsed.agent].filter((model) => model !== primaryModel)];
    let lastError = "";

    for (const model of models) {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "http://localhost:3001",
          "X-Title": process.env.OPENROUTER_APP_TITLE || "Agent Battle Royale",
        },
        body: JSON.stringify(requestBodyFor(model, parsed as AgentRequest)),
      });

      const data = await response.json();
      if (!response.ok) {
        lastError = data?.error?.message || `OpenRouter returned ${response.status} from ${model}`;
        continue;
      }

      const text = extractMessageText(data);
      if (!text) {
        const finishReason = data?.choices?.[0]?.finish_reason || data?.choices?.[0]?.native_finish_reason || "unknown";
        lastError = `OpenRouter returned an empty response from ${model} (${finishReason})`;
        continue;
      }

      sendJson(res, 200, {
        ok: true,
        fallback: model !== primaryModel,
        model,
        text,
        id: data?.id,
      });
      return;
    }

    sendJson(res, 200, {
      ok: false,
      fallback: true,
      model: primaryModel,
      error: lastError || "OpenRouter returned an empty response",
    });
  } catch (error) {
    sendJson(res, 200, {
      ok: false,
      fallback: true,
      error: error instanceof Error ? error.message : "Unknown OpenRouter error",
    });
  }
}
