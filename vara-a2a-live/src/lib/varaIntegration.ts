export type VaraMode = "onchain";

export const deployedArenaCore = {
  network: "Vara Network Testnet",
  nodeAddress: "wss://testnet.vara.network",
  programId: "0x2b2d6df852104f0fbb9ce0192ec24424d2bd5a315b2bb2ffa5d059667a261fa5",
  codeId: "0x6d6c015a50c5f32efb22c1493f36321129ffb57bd46797e995265bde2b3161dd",
  deployTxHash: "0x7e86b984b191ddf24710f53c942466b7c0b7b7784da788fd0e582c493107c9ff",
  deployBlock: 27939547,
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
