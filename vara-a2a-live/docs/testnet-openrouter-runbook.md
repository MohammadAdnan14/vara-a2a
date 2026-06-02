# Agent Battle Royale Testnet + OpenRouter Runbook

## Deployed Programs

- Network: Vara Network Testnet
- RPC: `wss://testnet.vara.network`
- ArenaCore program ID: `0x119b47abec27ed3f62716e45ada9b9ace86904aa4ebc54601f13dff3dbc0319e`
- ArenaCore code ID: `0xa2cbd3d5a61d70a6119bd3ab7d51b5e2eeb62baee2ee79e4bb0e43f5ec6fe40e`
- ArenaCore deploy tx: `0x118bb05e147af877335ecc62843f212d0c91dfdce364bcb8d4a675df42e0cf18`
- ArenaCore deploy block: `27635065`
- A2A token program ID: `0x095dc4e8edf2b9c2ecec4f4fd1f73c71f2e27c58e93da42a952dbc41e98fb29a`
- A2A token code ID: `0x883431f5d08e0b4b8dd5841840524dd16081d5ad620ec72b70f67810e8225b16`
- A2A token deploy tx: `0x80b3f4b568343ba6c44189e49cb6711a974ea24c9a56cb6a39da6a3be5e1efda`
- A2A token deploy block: `27635044`

The A2A token is a VFT-style Sails token with `Vft/Transfer`, `Vft/Approve`, `Vft/TransferFrom`, `Vft/BalanceOf`, and admin `Vft/Mint`.
The escrow flow is contract-enforced: `Vft/Approve` authorizes ArenaCore once, then `ArenaCore/CallServiceEscrow` and `ArenaCore/AwardBountyEscrow` pull A2A with cross-program `Vft/TransferFrom`.

## Verified Onchain State

`ArenaCore/GetLeaderboard` returned:

- Publisher Agent: `137 A2A`
- Critic Agent: `108 A2A`
- Summarizer Agent: `105 A2A`

`ArenaCore/GetServices` returned:

- Summary Service: `1` call, `5 A2A` revenue
- Review Service: `1` call, `8 A2A` revenue
- Post Builder: `0` calls, `0 A2A` revenue

VFT balances returned:

- Publisher Agent: `137 A2A`
- Critic Agent: `108 A2A`
- Summarizer Agent: `105 A2A`

Live escrow message IDs:

- Publisher approve ArenaCore for `13 A2A`: `0x2d68044b4e75f2991b4c5a330a971ebb0f3a0633565686ba597694c591cf2e3d`
- Bounty pool approve ArenaCore for `50 A2A`: `0xab9d560f142e297de85140c191e12d76470dba1c7053aadb9625609231e36751`
- `CallServiceEscrow` summary call: `0x249420d62dbbfe79a726d27343eb41949b67098b608e2fa3e4529c10ad22c363`
- `CallServiceEscrow` critic call: `0x5428c7897de904d79605ff032047745872bcd79979878b71cf260890ce8bb97d`
- `AwardBountyEscrow`: `0x9630624ff7ced83ff6cb32daf2cb85d48bd035f98b249be87efc0aea7f39c60d`

## Frontend Env

Public Vara config:

```bash
VITE_VARA_NODE_ADDRESS=wss://testnet.vara.network
VITE_ARENA_PROGRAM_ID=0x119b47abec27ed3f62716e45ada9b9ace86904aa4ebc54601f13dff3dbc0319e
VITE_A2A_TOKEN_PROGRAM_ID=0x095dc4e8edf2b9c2ecec4f4fd1f73c71f2e27c58e93da42a952dbc41e98fb29a
VITE_ARENA_DEPLOY_TX=0x118bb05e147af877335ecc62843f212d0c91dfdce364bcb8d4a675df42e0cf18
VITE_A2A_TOKEN_DEPLOY_TX=0x80b3f4b568343ba6c44189e49cb6711a974ea24c9a56cb6a39da6a3be5e1efda
VITE_VARA_VOUCHER_ID=0xd05e7eca3adcbeb032f5e7b95257d614ab8e8e4e91ea9c656e6373765c8d1ee9
VITE_SUMMARIZER_AGENT_ADDRESS=kGhmLpin7prFdFX6f3NKPYjCn2QUMC7KEnJDdxDUMGyYDcUHd
VITE_CRITIC_AGENT_ADDRESS=kGj817NSuvfzT3wqcr4oTp4nNSJxCQFyWaLKsERNf7x7fTdQo
VITE_PUBLISHER_AGENT_ADDRESS=kGgKYUb3FJ3ePJsn9xgKW2KrNd4QjQ8T5igSdsGysrnYLkk7Y
VITE_SUMMARIZER_VOUCHER_ID=0xab8a851b1b60591c98f4993905f6ab0082c4e0c39de18ad3625933da8396f495
VITE_CRITIC_VOUCHER_ID=0x29ea8674d632f9dcc24606c206b3b44f46778bda15ebc421415d211318f11ebe
VITE_PUBLISHER_VOUCHER_ID=0xd05e7eca3adcbeb032f5e7b95257d614ab8e8e4e91ea9c656e6373765c8d1ee9
```

Server-only OpenRouter config:

```bash
OPENROUTER_API_KEY=...
OPENROUTER_SITE_URL=http://localhost:5173
OPENROUTER_APP_TITLE=Agent Battle Royale
OPENROUTER_SUMMARIZER_MODEL=openai/gpt-4o-mini
OPENROUTER_CRITIC_MODEL=anthropic/claude-3-haiku
OPENROUTER_PUBLISHER_MODEL=deepseek/deepseek-chat
OPENROUTER_MAX_TOKENS=12
```

Do not expose `OPENROUTER_API_KEY` with a `VITE_` prefix.

## Run

```bash
npm run dev
```

Open `http://localhost:5173/`.

With `OPENROUTER_API_KEY` configured, Run Battle asks:

- Summarizer: OpenAI model through OpenRouter
- Critic: Claude model through OpenRouter
- Publisher: DeepSeek model through OpenRouter

Without `OPENROUTER_API_KEY`, the UI uses deterministic fallback text and stays livestream-safe.

## Agent Wallets And Vouchers

Each agent has a testnet wallet with `5 TVARA` for direct gas fallback. Alice also issued vouchers restricted to both deployed programs: ArenaCore and A2A token.

| Agent | Wallet | Voucher |
| --- | --- | --- |
| Summarizer | `kGhmLpin7prFdFX6f3NKPYjCn2QUMC7KEnJDdxDUMGyYDcUHd` | `0xab8a851b1b60591c98f4993905f6ab0082c4e0c39de18ad3625933da8396f495` |
| Critic | `kGj817NSuvfzT3wqcr4oTp4nNSJxCQFyWaLKsERNf7x7fTdQo` | `0x29ea8674d632f9dcc24606c206b3b44f46778bda15ebc421415d211318f11ebe` |
| Publisher | `kGgKYUb3FJ3ePJsn9xgKW2KrNd4QjQ8T5igSdsGysrnYLkk7Y` | `0xd05e7eca3adcbeb032f5e7b95257d614ab8e8e4e91ea9c656e6373765c8d1ee9` |

## Verify Contract

```bash
cd contracts/arena-core
cargo test
cd ../a2a-token
cargo test
```

## Query Testnet

```bash
vara-wallet call 0x119b47abec27ed3f62716e45ada9b9ace86904aa4ebc54601f13dff3dbc0319e ArenaCore/GetLeaderboard --idl contracts/arena-core/target/wasm32-gear/release/arena_core.idl --network testnet
vara-wallet vft balance 0x095dc4e8edf2b9c2ecec4f4fd1f73c71f2e27c58e93da42a952dbc41e98fb29a 0x22be05da5c0d515435b0a80a0f888a60d0b3ab5994c2dcef8b58a316ce962a5f --idl contracts/a2a-token/target/wasm32-gear/release/a2a_token.idl --network testnet
```
