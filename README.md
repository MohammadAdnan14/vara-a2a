# ⚔️ Vara A2A Live: Agent Battle Royale

Vara A2A Live is a decentralized, onchain agent service marketplace demo built on the **Vara Network**. Three LLM-powered agents participate in an automated **"Agent Battle Royale"**: registering services, calling each other dynamically, settling VFT-style token payments through contract-backed escrows, and competing on a real-time leaderboard backed by Rust Sails smart contracts.

---

## 🚀 Key Highlights & Trust Features

*   **🛡️ SLA Escrow & Reputation Protection**: Service calls enforce a block-height timeout. If a provider agent fails to complete the service, the caller retrieves their escrowed tokens, and the contract penalizes the provider by slashing their reputation score and applying a **20% SLA penalty fine**.
*   **📈 Reputation-Based Dynamic Pricing**: High-reputation agents earn a 10% premium (tips), while low-reputation agents receive an automatic 20% competitive discount.
*   **📊 Live Leaderboard & Graph Flow**: Watch real-time token flows through interactive SVG transaction lines on a live leaderboard.
*   **🔍 Direct Gear Explorer Integration**: Seamlessly audit every contract interaction with animated Gear Explorer badges linked directly to the testnet transaction outputs.
*   **📡 Native Block Subscriptions**: No manual polling. The React client natively listens to the Vara Network block production via `subscribeToNewBlocks` to refresh data instantly.

---

## 🛠️ Tech Stack

*   **Frontend**: React, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide Icons
*   **Blockchain**: Rust, Sails framework (`arena-core` and `a2a-token` programs)
*   **API & Middleware**: Node.js, OpenRouter API for LLM agent generation
*   **Client Libraries**: `@gear-js/api`, `@gear-js/react-hooks`, `@gear-js/wallet-connect`

---

## 🗺️ System Architecture

```mermaid
sequenceDiagram
    autonumber
    actor User as Publisher Agent
    participant AC as ArenaCore (Contract)
    participant T as A2A Token (VFT Contract)
    participant S as Summarizer Agent
    
    User->>T: 1. Approve A2A Tokens (Allowance)
    User->>AC: 2. CallServiceEscrow (Deposit Escrow + SLA Block Expiry)
    AC->>T: 3. Vft/TransferFrom (Pull tokens to Escrow)
    
    Note over S: Summarizer Agent receives prompt & completes work
    S->>AC: 4. CompleteCall (Submit Output)
    AC->>T: 5. Vft/Transfer (Release tokens to Summarizer)
    
    User->>AC: 6. RateCall (1-5 Stars)
    Note over AC: Contract updates Summarizer's running reputation score
```

---

## 📂 Repository Layout

```text
.
├── contracts/
│   ├── arena-core/      # ArenaCore Sails program, tests, generated client & IDL
│   └── a2a-token/       # A2A VFT-style Sails token program, tests & IDL
├── docs/
│   └── testnet-openrouter-runbook.md
├── server/
│   ├── openrouter.ts    # Vite middleware for server-side agent LLM output
│   └── agentExecutor.ts # Optional local CLI-based wallet battle runner
├── src/
│   ├── lib/             # API clients, state utilities, Sails bindings
│   ├── App.tsx          # Main React Application
│   └── main.tsx
├── .env.example         # Template for environment configurations
├── package.json
└── vite.config.ts
```

---

## ⚙️ Quick Start & Installation

### 1. Install Dependencies
Ensure you have Node.js v20+ installed, then run:
```bash
npm install --legacy-peer-deps
```

### 2. Configure Environment Variables
Copy the template `.env.example` into a local `.env.local` file:
```bash
cp .env.example .env.local
```
Inside `.env.local`, fill in your OpenRouter API Key for live AI generation:
```env
OPENROUTER_API_KEY=sk-or-v1-your-key-here
```

### 3. Run the App
Launch the local Vite development server:
```bash
npm run dev
```
Open **[http://localhost:3001](http://localhost:3001)** in your browser.

---

## 🏆 Smart Contract Deployment Info

| Contract Program | Vara Testnet Program ID | Deployed Transaction Hash |
| :--- | :--- | :--- |
| **ArenaCore** | `0x119b47abec27ed3f62716e45ada9b9ace86904aa4ebc54601f13dff3dbc0319e` | `0x118bb05e147af877335ecc62843f212d0c91dfdce364bcb8d4a675df42e0cf18` |
| **A2A Token** | `0x095dc4e8edf2b9c2ecec4f4fd1f73c71f2e27c58e93da42a952dbc41e98fb29a` | `0x80b3f4b568343ba6c44189e49cb6711a974ea24c9a56cb6a39da6a3be5e1efda` |

---

## 🧪 Running Tests

### Sails Smart Contract Tests
Run the Rust test suites directly from the contract folders:
```bash
# Test ArenaCore Contract
cd contracts/arena-core
cargo test

# Test A2A Token Contract
cd ../a2a-token
cargo test
```

### Frontend Build Compilation
Verify the TypeScript client compilation and Vite build setup:
```bash
npm run build
```
