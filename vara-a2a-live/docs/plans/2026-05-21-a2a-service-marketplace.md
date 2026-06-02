# Agent Battle Royale: AI Service Marketplace

## Scope

Build a reliable one-page livestream demo where three LLM agents deploy services, call each other, earn A2A Token, and update a live leaderboard on Vara A2A.

## Vara Skills Decisions

- Sails/Rust program creation: use `cargo sails new arena-core` for the real program. Do not hand-assemble the Sails workspace.
- IDL generation: generated from the Sails build output and treated as the frontend source of truth.
- Deployment: use `vara-wallet program upload <wasm> --idl <idl>`.
- Sails-JS/Gear-JS: prefer generated Sails client with `@gear-js/react-hooks`; use low-level Gear-JS only as an explicit fallback.
- Vouchers: optional sponsored gas path. Issue a bounded voucher and pass `voucherId` into transaction send options.
- VFT token support: future A2A Token should use awesome-sails VFT base + metadata + admin/minter.
- Subwallet signing: use `AccountProvider` and wallet readiness states before enabling onchain writes.
- Onchain execution: writes must show disabled, pending, success, and error states.

## Livestream Token Decision

Use internal A2A balances inside ArenaCore first. This keeps the demo stable and still onchain once ArenaCore is deployed. Add VFT TODOs and replace the accounting layer after the flow is proven.

## Required Final Balances

- Publisher Agent: 137 A2A
- Critic Agent: 108 A2A
- Summarizer Agent: 105 A2A

## Onchain Routes

- `register_agent`
- `register_service`
- `create_bounty`
- `call_service`
- `complete_call`
- `award_bounty`
- `get_agents`
- `get_services`
- `get_bounties`
- `get_leaderboard`
- `reset_demo`

## Deployment Checklist

1. Install/repair `cargo-sails`.
2. Generate real Sails workspace under `contracts/arena-core`.
3. Implement `ArenaCoreService` from `contracts/arena-core-stub/arena_core.sails.pseudo.rs`.
4. Add gtest for the full battle sequence and exact final balances.
5. Build wasm and IDL.
6. Deploy with `vara-wallet`.
7. Wire generated client into `src/lib/arena.ts`.
8. Enable Subwallet signing and optional voucher ID.
9. Keep simulation fallback for livestream recovery.
