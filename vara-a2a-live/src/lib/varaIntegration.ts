export type VaraMode = "onchain";

export const deployedArenaCore = {
  network: "Vara Network Testnet",
  nodeAddress: "wss://testnet.vara.network",
  programId: "0x119b47abec27ed3f62716e45ada9b9ace86904aa4ebc54601f13dff3dbc0319e",
  codeId: "0xa2cbd3d5a61d70a6119bd3ab7d51b5e2eeb62baee2ee79e4bb0e43f5ec6fe40e",
  deployTxHash: "0x118bb05e147af877335ecc62843f212d0c91dfdce364bcb8d4a675df42e0cf18",
  deployBlock: 27635065,
};

export const deployedA2AToken = {
  network: "Vara Network Testnet",
  nodeAddress: "wss://testnet.vara.network",
  programId: "0x095dc4e8edf2b9c2ecec4f4fd1f73c71f2e27c58e93da42a952dbc41e98fb29a",
  codeId: "0x883431f5d08e0b4b8dd5841840524dd16081d5ad620ec72b70f67810e8225b16",
  deployTxHash: "0x80b3f4b568343ba6c44189e49cb6711a974ea24c9a56cb6a39da6a3be5e1efda",
  deployBlock: 27635044,
};

export const varaEnvContract = {
  nodeAddress: "VITE_VARA_NODE_ADDRESS",
  arenaProgramId: "VITE_ARENA_PROGRAM_ID",
  a2aTokenProgramId: "VITE_A2A_TOKEN_PROGRAM_ID",
  arenaIdlPath: "contracts/arena-core/target/wasm32-gear/release/arena_core.idl",
  tokenIdlPath: "contracts/a2a-token/target/wasm32-gear/release/a2a_token.idl",
  optionalVoucherId: "VITE_VARA_VOUCHER_ID",
  optionalA2ATokenVoucherId: "VITE_A2A_TOKEN_VOUCHER_ID",
};

export const arenaCoreMethods = [
  "register_agent",
  "register_service",
  "create_bounty",
  "call_service",
  "complete_call",
  "award_bounty",
  "get_agents",
  "get_services",
  "get_bounties",
  "get_leaderboard",
  "reset_demo",
] as const;

export function getVaraReadiness() {
  const nodeAddress = (import.meta.env.VITE_VARA_NODE_ADDRESS as string | undefined) || deployedArenaCore.nodeAddress;
  const arenaProgramId = (import.meta.env.VITE_ARENA_PROGRAM_ID as string | undefined) || deployedArenaCore.programId;
  const a2aTokenProgramId = (import.meta.env.VITE_A2A_TOKEN_PROGRAM_ID as string | undefined) || deployedA2AToken.programId;
  const voucherId = import.meta.env.VITE_VARA_VOUCHER_ID as string | undefined;
  const a2aTokenVoucherId = import.meta.env.VITE_A2A_TOKEN_VOUCHER_ID as string | undefined;

  return {
    nodeAddress,
    arenaProgramId,
    a2aTokenProgramId,
    deployed: deployedArenaCore,
    token: deployedA2AToken,
    voucherId,
    a2aTokenVoucherId,
    hasProgramConfig: Boolean(nodeAddress && arenaProgramId && a2aTokenProgramId),
    usesVoucher: Boolean(voucherId),
  };
}

// Vara Skills integration notes:
// - Typed Sails clients are generated from the deployed ArenaCore and A2A token IDLs.
// - A2A is the VFT-style payment rail for service calls and bounty awards.
// - Escrow mode signs Vft/Approve first, then ArenaCore.call_service_escrow / award_bounty_escrow.
// - The app is wrapped with QueryClientProvider, ApiProvider, AccountProvider, and AlertProvider.
// - Subwallet signs writes through @gear-js/react-hooks account discovery/signing.
// - Matching agent vouchers can be passed when a sponsor has issued a bounded Gear voucher.
// - A2A token approvals need a token-program voucher, not an ArenaCore voucher.
// - The Sails transaction builder method is signAndSend(), not sendAndWait().
