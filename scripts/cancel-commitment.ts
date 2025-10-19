import { network } from "hardhat";

const networkName = process.env.HARDHAT_NETWORK || "localhost";
const rngAddress = process.env.RNG_CONTRACT_ADDRESS as `0x${string}`;

if (!rngAddress) {
  console.error("Set RNG_CONTRACT_ADDRESS in .env");
  process.exit(1);
}

const { viem, networkHelpers } = await network.connect({ network: networkName });
const publicClient = await viem.getPublicClient();
const [walletClient] = await viem.getWalletClients();

async function main() {
  console.log(`Canceling commitment on ${networkName}...`);
  console.log("Contract:", rngAddress);
  console.log("User:", walletClient.account.address);
  
  const rng = await viem.getContractAt("ZilliqaRandomNumber2", rngAddress);
  
  // Get current block
  const currentBlock = await publicClient.getBlockNumber();
  console.log("Current block:", currentBlock);
  
  // Check commitment
  const commitment = await rng.read.getCommitment([walletClient.account.address]);
  
  if (commitment.targetBlock === 0n) {
    console.error("\n❌ No commitment found!");
    process.exit(1);
  }
  
  console.log("\n📋 Your Commitment:");
  console.log("Target block:", commitment.targetBlock.toString());
  console.log("Range:", `${commitment.minRandom} to ${commitment.maxRandom}`);
  
  // Check if can cancel
  const maxDelay = await rng.read.MAX_BLOCKS_DELAY();
  const cancelBlock = commitment.targetBlock + maxDelay;
  
  if (currentBlock <= cancelBlock) {
    const blocksToWait = Number(cancelBlock - currentBlock + 1n);
    console.log(`\n⏰ Too early to cancel! Wait ${blocksToWait} more blocks`);
    console.log("You can only cancel after block:", cancelBlock.toString());
    
    // If on local network, offer to mine blocks
    if (networkName === "localhost" || networkName.startsWith("hardhat")) {
      console.log(`\n💡 Auto-mining 15 blocks on local network...`);
      await networkHelpers.mine(15);
      const newBlock = await publicClient.getBlockNumber();
      console.log("✅ Advanced to block:", newBlock.toString());
      console.log("Proceeding with cancellation...\n");
    } else {
      console.log("\nOr reveal your commitment instead:");
      console.log("npm run reveal:local");
      process.exit(1);
    }
  }
  
  // Cancel
  console.log("\n🗑️  Canceling commitment...");
  const hash = await rng.write.cancelCommitment();
  
  console.log("Transaction hash:", hash);
  console.log("⏳ Waiting for confirmation...");
  
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  
  if (receipt.status === "success") {
    console.log("✅ Commitment canceled!");
    console.log("\nYou can now make a new commitment:");
    console.log("npm run commit:local");
  } else {
    console.error("❌ Cancellation failed");
    process.exit(1);
  }
}

main().catch(console.error);
