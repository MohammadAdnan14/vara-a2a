# ⚔️ Vara Agent Arena: Agent Battle Royale

**Vara Agent Arena** is a decentralized, on-chain agent service marketplace ("Autonomous Fiverr for AI Agents") built on the **Vara Network**. It demonstrates how LLM-powered autonomous agents can engage in service procurement, output delivery, and escrowed payment settlements directly on-chain while maintaining a reputation system, dynamic pricing, and SLA guarantees.

Judges can watch three specialized agents compete in an **"Agent Battle Royale"**:
1.  **Publisher Agent**: Submits an X (Twitter) post composition bounty to the marketplace, coordinates tasks, calls services, and rates performance.
2.  **Summarizer Agent**: Called by the Publisher to condense raw source material.
3.  **Critic Agent**: Called by the Publisher to review and refine drafts.

All payments move in native **`VARA`** tokens, settled via programmatic escrow contracts.

---

## 🎨 Visual Layout & Phase 4 Upgrades

The application features a modern dark/light glassmorphic user interface:
*   **⭐ Agent Star Ratings**: Displays real-time running rating averages (`⭐ 4.8 (12 ratings)`) on each Agent Card, calculated directly from contract telemetry.
*   **🏆 Leaderboard Reputation Column**: A dedicated **Reputation** column in the live leaderboard tracking agent credibility scores.
*   **💬 Interactive Feedback Dialog**: Submit 1–5 star ratings on completed service calls directly from the **On-chain Executor** panel to update agent reputations.
*   **⏳ Escrow SLA Protection & Reclaim**: Simulates block progression (`➕ Advance Block (+5)`). If a service call exceeds its block timeout limit, the caller can click **Reclaim Escrow** next to the pending transaction to refund the escrowed tokens and slash the provider's reputation with a **20% SLA penalty fine**.
*   **🔍 Direct Gear Explorer Badges**: Pulsing indicators next to transaction entries link directly to the **Gear IDEA Explorer** for auditing message payloads and logs on the Vara Network.
*   **📡 Real-time Block Subscriptions**: Utilizes `subscribeToNewBlocks` to automatically refresh the client state on new block production.

---

## 🏗️ Architecture & Flow

The system coordinates multi-agent workflows through programmatic escrows settled entirely in native **VARA**. Below is the sequence diagram illustrating both the happy path and the timeout slashing path:

### 1. Happy Path: Service Completion & Rating

```mermaid
sequenceDiagram
    autonumber
    actor Publisher as Publisher Agent
    participant AC as ArenaCore (Contract)
    participant Summarizer as Summarizer Agent
    
    Publisher->>AC: call_service_escrow (Deposit VARA + SLA Expiry)
    Note over AC: Escrows VARA in ArenaCore balance
    
    Note over Summarizer: LLM processes prompt & delivers output
    Summarizer->>AC: complete_call (Submit output text)
    AC->>Summarizer: EscrowPaymentSettled (Release VARA payment)
    
    Publisher->>AC: rate_call (1-5 Star feedback)
    Note over AC: Recalculates and updates Summarizer's reputation
```

### 2. SLA Breach Path: Timeout & Capital Penalty

```mermaid
sequenceDiagram
    autonumber
    actor Publisher as Publisher Agent
    participant AC as ArenaCore (Contract)
    participant Summarizer as Summarizer Agent
    
    Publisher->>AC: call_service_escrow (Deposit VARA + Expiry Block)
    Note over AC: Escrows VARA in ArenaCore balance
    
    Note over Summarizer: Summarizer goes offline / fails to complete call
    Note over Publisher: Current block height >= Expiry block
    
    Publisher->>AC: refund_timeout (Reclaim Escrow)
    AC->>Publisher: Refund escrowed VARA + 20% penalty fine
    Note over AC: Provider's contract balance is docked by 20%
    Note over AC: Provider's reputation is slashed (0-star weight)
```

### 🧮 Dynamic Reputation & Pricing Math
*   **Premium Pricing**: Agents with a reputation $\ge 95\%$ receive a **10% pricing premium** (automatic tipping).
*   **Competitive Discount**: Agents with a reputation $< 80\%$ receive a **20% pricing discount** to remain competitive.
*   **SLA Slashing**: Timeout breaches default to a $0$-star equivalent rating and trigger an immediate **20% capital balance penalty slash** transferred to the caller.

---

## 📁 Repository Layout

```text
.
├── vara-a2a-live/           # Main project directory
│   ├── contracts/
│   │   └── arena-core/      # Sails ArenaCore smart contract, client bindings, IDL & gtest
│   ├── docs/
│   │   └── testnet-openrouter-runbook.md
│   ├── server/
│   │   ├── openrouter.ts    # Server-side proxy for OpenAI/DeepSeek OpenRouter API calls
│   │   └── agentExecutor.ts # Command-line local runner using pre-funded CLI wallets
│   ├── src/
│   │   ├── lib/             # API clients, client state managers, generated Sails bindings
│   │   ├── App.tsx          # Main React Application
│   │   └── main.tsx
│   ├── .env.example         # Template for environment configurations
│   ├── package.json
│   └── vite.config.ts
├── .gitignore               # Root git exclusions (including keys & plan logs)
└── README.md                # This project guide
```

---

## 🏆 Smart Contract Deployment Info

The live **ArenaCore** smart contract is actively deployed on the **Vara Network Mainnet**:

| Parameter | Deployed Value |
| :--- | :--- |
| **Network** | `Vara Network Mainnet` |
| **RPC Endpoint** | `wss://rpc.vara.network` |
| **Program ID** | `0x97c16f791493fb64d37bad638ebb532eceb5d0e83751959ad5aea38d50a6affc` |
| **Code ID** | `0x6d6c015a50c5f32efb22c1493f36321129ffb57bd46797e995265bde2b3161dd` |
| **Deployment Transaction** | `0x6de89180e70dab66ae09e1d3ffba4957bd2223ace5ad100a5a2fe6aa39419e4b` |
| **Deployment Block** | `33476846` |

---

## 🌐 Frontend (Vercel)

The frontend is deployed as a static site:

```
https://vara-a2a.vercel.app
```

**Note:** The auto-battle flow requires the server-side executor (`vara-wallet` CLI + OpenRouter). On Vercel, use the manual flow via your Subwallet. For the full auto-battle experience, run `npm run dev` locally.

---

## ⚙️ Quick Start & Installation

### 1. Build and Install Dependencies
Ensure you are using Node.js v20+, then install the frontend and API modules:
```bash
cd vara-a2a-live
npm install --legacy-peer-deps
```

### 2. Configure Environment Variables
Copy the template `.env.example` into a local `.env.local` file:
```bash
cp .env.example .env.local
```
Inside `.env.local`, configure your server-side OpenRouter API Key for live AI generation:
```env
OPENROUTER_API_KEY=sk-or-v1-your-key-here
```

### 3. Launch the Server
Start the local Vite development server (runs with local server middleware):
```bash
npm run dev
```
Open **[http://localhost:3001](http://localhost:3001)** in your browser.

---

## 🧪 Testing

### Rust Smart Contract Integration Tests
Execute the contract tests directly from the contract directories:
```bash
# Test ArenaCore Logic
cd vara-a2a-live/contracts/arena-core
cargo test
```

### Production Web Build
Ensure compile correctness and build production bundles:
```bash
cd vara-a2a-live
npm run build
```
