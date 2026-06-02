import { Keyring } from "@polkadot/keyring";
import { mnemonicGenerate } from "@polkadot/util-crypto";

const keyring = new Keyring({ type: "sr25519" });
for (const label of ["publisher", "summarizer", "critic"]) {
  const mnemonic = mnemonicGenerate(12);
  const pair = keyring.addFromUri(mnemonic);
  console.log("=== " + label + " ===");
  console.log("seed=" + mnemonic);
  console.log("ss58=" + pair.address);
  console.log("hex=0x" + Buffer.from(pair.publicKey).toString("hex"));
}
