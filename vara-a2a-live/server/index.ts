import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { handleOpenRouterRequest } from "./openrouter";
import { handleAgentExecutorRequest } from "./agentExecutor";

const PORT = parseInt(process.env.PORT || "3001", 10);

function addCors(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return true;
  }
  return false;
}

const server = createServer((req, res) => {
  if (addCors(req, res)) return;

  const url = req.url || "";

  if (url === "/api/agent-executor/run-battle") {
    return handleAgentExecutorRequest(req, res);
  }
  if (url === "/api/agent-output") {
    return handleOpenRouterRequest(req, res);
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});

server.listen(PORT, () => {
  console.log(`Agent executor server listening on port ${PORT}`);
});
