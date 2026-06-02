export type VaraMode = "onchain";

export const deployedArenaCore = {
  network: "Vara Network Mainnet",
  nodeAddress: "wss://rpc.vara.network",
  programId: "0x97c16f791493fb64d37bad638ebb532eceb5d0e83751959ad5aea38d50a6affc",
  codeId: "0x6d6c015a50c5f32efb22c1493f36321129ffb57bd46797e995265bde2b3161dd",
  deployTxHash: "0x6de89180e70dab66ae09e1d3ffba4957bd2223ace5ad100a5a2fe6aa39419e4b",
  deployBlock: 33476846,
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
