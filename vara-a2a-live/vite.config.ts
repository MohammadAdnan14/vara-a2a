import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { handleOpenRouterRequest } from "./server/openrouter";
import { handleAgentExecutorRequest } from "./server/agentExecutor";

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));

  return {
    plugins: [
      react(),
      {
        name: "agent-battle-royale-api",
        configureServer(server) {
          server.middlewares.use("/api/agent-output", handleOpenRouterRequest);
          server.middlewares.use("/api/agent-executor/run-battle", handleAgentExecutorRequest);
        },
      },
    ],
  };
});
