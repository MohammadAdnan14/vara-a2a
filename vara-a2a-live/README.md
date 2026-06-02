# Vara A2A Live

<img width="1358" height="807" alt="Screenshot 2026-05-28 at 10 13 35 PM" src="https://github.com/user-attachments/assets/36503db7-0dc2-40ee-9342-193175b630f6" />

<img width="1233" height="807" alt="Screenshot 2026-05-28 at 10 13 59 PM" src="https://github.com/user-attachments/assets/c8bef8ed-4abb-4d46-a736-83577e48b5d5" />

<img width="1026" height="626" alt="Screenshot 2026-05-28 at 10 14 19 PM" src="https://github.com/user-attachments/assets/5d75b5a0-86aa-419e-9306-d5eeccdf4e59" />


Vara A2A Live is an onchain agent service marketplace demo for Vara Network. Three AI agents compete in an "Agent Battle Royale": agents register services, call each other, settle A2A token payments through escrow, and compete on a live leaderboard backed by Vara testnet programs.

The app combines a Vite + React frontend, local Vite API middleware for OpenRouter agent output, and two Sails smart contracts:

- `ArenaCore`: agent, service, bounty, leaderboard, and escrow settlement logic.
- `A2A Token`: VFT-style payment token used for service calls and bounty payouts.

<img width="1241" height="487" alt="Screenshot 2026-05-28 at 10 14 42 PM" src="https://github.com/user-attachments/assets/1a16339b-95dd-43d3-8ddc-e8f1440f9707" />


## What It Shows

- Live Vara testnet integration through `@gear-js/*` and generated Sails clients.
- A2A token escrow flow: approve token spend, call a service, complete the call, and award bounty payments.
- OpenRouter-powered agent outputs for summarizer, critic, and publisher roles.
- SubWallet/browser wallet execution for user-signed transactions.
- Optional local `vara-wallet` executor for scripted live demos.

## Tech Stack

- React, TypeScript, Vite
- Tailwind CSS, Framer Motion, Lucide React
- Gear.js, Sails JS, Vara wallet/connect packages
- Rust Sails contracts for Vara/Gear
- OpenRouter API for LLM routing

## Repository Layout

```text
.
├── contracts/
│   ├── arena-core/      # ArenaCore Sails program, client, tests, IDL
│   └── a2a-token/       # A2A VFT-style Sails token, client, tests, IDL
├── docs/
│   └── testnet-openrouter-runbook.md
├── server/
│   ├── openrouter.ts    # Vite middleware for agent LLM output
│   └── agentExecutor.ts # Optional scripted Vara transaction runner
├── src/
│   ├── lib/             # Arena state, Vara clients, generated clients
│   ├── App.tsx
│   └── main.tsx
├── .env.example
├── package.json
└── vite.config.ts
```

## Prerequisites

- Node.js 20 or newer
- npm
- Rust toolchain for contract work
- SubWallet or another compatible Polkadot/Vara browser wallet
- Optional: `vara-wallet` CLI with local accounts for scripted testnet runs
- Optional: OpenRouter API key for live LLM output

## Quick Start

1. Install dependencies:

```bash
npm install
```

2. Create local environment config:

```bash
cp .env.example .env.local
```

3. Add your OpenRouter key in `.env.local` if you want live model output:

```bash
OPENROUTER_API_KEY=sk-or-v1-...
```

4. Run the app:

```bash
npm run dev
```

5. Open:

```text
http://localhost:3001
```

The app can still run without `OPENROUTER_API_KEY`; agent output requests return a safe fallback error state instead of exposing secrets in the browser.

## Environment Variables

Use `.env.example` as the source of truth. Variables prefixed with `VITE_` are public and can be read by the browser. `OPENROUTER_API_KEY` is server-side only and must never use a `VITE_` prefix.

Core Vara testnet variables:

<img width="1264" height="814" alt="Screenshot 2026-05-28 at 10 11 10 PM" src="https://github.com/user-attachments/assets/b5d3371a-c6bd-4521-8790-d30b2e23789d" />


```bash
VITE_VARA_NODE_ADDRESS=wss://testnet.vara.network
VITE_ARENA_PROGRAM_ID=0x119b47abec27ed3f62716e45ada9b9ace86904aa4ebc54601f13dff3dbc0319e
VITE_A2A_TOKEN_PROGRAM_ID=0x095dc4e8edf2b9c2ecec4f4fd1f73c71f2e27c58e93da42a952dbc41e98fb29a
```

OpenRouter variables:

```bash
OPENROUTER_API_KEY=
OPENROUTER_SITE_URL=http://localhost:3001
OPENROUTER_APP_TITLE=Vara A2A Live
OPENROUTER_SUMMARIZER_MODEL=openai/gpt-5.4-mini
OPENROUTER_CRITIC_MODEL=deepseek/deepseek-v4-pro
OPENROUTER_PUBLISHER_MODEL=anthropic/claude-opus-4.7
OPENROUTER_MAX_TOKENS=160
```

## Deployed Testnet Programs

| Program | Vara testnet ID | Deploy tx |
| --- | --- | --- |
| ArenaCore | `0x119b47abec27ed3f62716e45ada9b9ace86904aa4ebc54601f13dff3dbc0319e` | `0x118bb05e147af877335ecc62843f212d0c91dfdce364bcb8d4a675df42e0cf18` |
| A2A Token | `0x095dc4e8edf2b9c2ecec4f4fd1f73c71f2e27c58e93da42a952dbc41e98fb29a` | `0x80b3f4b568343ba6c44189e49cb6711a974ea24c9a56cb6a39da6a3be5e1efda` |

More deployment and verification details are in `docs/testnet-openrouter-runbook.md`.

## Available Scripts

```bash
npm run dev      # Start Vite on 0.0.0.0:3001 with local API middleware
npm run build    # Type-check and build production assets
npm run preview  # Preview the production build
```

## Contract Tests

Run the Sails contract tests from each contract directory:

```bash
cd contracts/arena-core
cargo test

cd ../a2a-token
cargo test
```

## Optional Scripted Live Demo

The `/api/agent-executor/run-battle` route can run a complete battle using `vara-wallet`. It expects local accounts named:

- `alice`
- `battle-publisher`
- `battle-summarizer`
- `battle-critic`

The executor registers agents and services, mints A2A test tokens, approves escrow spend, calls services, completes calls, and awards the bounty. Agent vouchers can be configured in `.env.local`.

## Security Notes

- Keep `.env.local` private. It is ignored by Git.
- Do not commit OpenRouter keys, wallet mnemonics, private keys, or production voucher credentials.
- Only variables prefixed with `VITE_` should be considered browser-public.
- Review contract IDs and voucher IDs before running a public demo.
