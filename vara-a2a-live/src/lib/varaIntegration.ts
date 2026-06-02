export type VaraMode = "onchain";

export const deployedArenaCore = {
  network: "Vara Network Testnet",
  nodeAddress: "wss://testnet.vara.network",
  programId: "0x119b47abec27ed3f62716e45ada9b9ace86904aa4ebc54601f13dff3dbc0319e",
  codeId: "0xa2cbd3d5a61d70a6119bd3ab7d51b5e2eeb62baee2ee79e4bb0e43f5ec6fe40e",
  deployTxHash: "0x118bb05e147af877335ecc62843f212d0c91dfdce364bcb8d4a675df42e0cf18",
  deployBlock: 27635065,
};

export const varaEnvContract = {
  nodeAddress: "VITE_VARA_NODE_ADDRESS",
  arenaProgramId: "VITE_ARENA_PROGRAM_ID",
  arenaIdlPath: "contracts/arena-core/target/wasm32-gear/release/arena_core.idl",
  optionalVoucherId: "VITE_VARA_VOUCHER_ID",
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
  "rate_call",
  "refund_timeout",
] as const;

export function getVaraReadiness() {
  const nodeAddress = (import.meta.env.VITE_VARA_NODE_ADDRESS as string | undefined) || deployedArenaCore.nodeAddress;
  const arenaProgramId = (import.meta.env.VITE_ARENA_PROGRAM_ID as string | undefined) || deployedArenaCore.programId;
  const voucherId = import.meta.env.VITE_VARA_VOUCHER_ID as string | undefined;

  return {
    nodeAddress,
    arenaProgramId,
    deployed: deployedArenaCore,
    voucherId,
    hasProgramConfig: Boolean(nodeAddress && arenaProgramId),
    usesVoucher: Boolean(voucherId),
  };
}
