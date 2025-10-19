import { network } from "hardhat";

const networkName = process.env.HARDHAT_NETWORK || "localhost";
const rngAddress = process.env.RNG_CONTRACT_ADDRESS as `0x${string}`;

if (!rngAddress) {
  console.error("Set RNG_CONTRACT_ADDRESS in .env");
  process.exit(1);
}

const { viem } = await network.connect({ network: networkName });
const publicClient = await viem.getPublicClient();
const [walletClient] = await viem.getWalletClients();

async function main() {
  console.log(`Committing to random number on ${networkName}...`);
  console.log("Contract:", rngAddress);
  console.log("Committer:", walletClient.account.address);
  
  const rng = await viem.getContractAt("ZilliqaRandomNumber2", rngAddress);
  
  // Get current block
  const currentBlock = await publicClient.getBlockNumber();
  console.log("Current block:", currentBlock);
  
  // Parameters from environment or defaults
  const blocksAhead = parseInt(process.env.BLOCKS_AHEAD || "10");
  const minRandom = parseInt(process.env.MIN_RANDOM || "1");
  const maxRandom = parseInt(process.env.MAX_RANDOM || "100");
  
  const targetBlock = currentBlock + BigInt(blocksAhead);
  
  console.log("\n📋 Commitment Parameters:");
  console.log("Target block:", targetBlock.toString());
  console.log("Blocks to wait:", blocksAhead);
  console.log("Random range:", `${minRandom} to ${maxRandom}`);
  
  // Check for existing commitment
  const existingCommitment = await rng.read.getCommitment([walletClient.account.address]);
  if (existingCommitment.targetBlock !== 0n) {
    console.log("\n⚠️  Warning: You have an existing commitment:");
    console.log("Target block:", existingCommitment.targetBlock.toString());
    console.log("Range:", `${existingCommitment.minRandom} to ${existingCommitment.maxRandom}`);
    console.log("\nReveal or cancel it first before making a new commitment.");
    process.exit(1);
  }
  
  // Commit
  console.log("\n🎲 Committing to random number...");
  const hash = await rng.write.commit([
    targetBlock,
    BigInt(minRandom),
    BigInt(maxRandom)
  ]);
  
  console.log("Transaction hash:", hash);
  console.log("⏳ Waiting for confirmation...");
  
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  
  if (receipt.status === "success") {
    console.log("✅ Commitment successful!");
    
    // Calculate reveal time (Zilliqa has 1-second blocks)
    const waitTimeSeconds = blocksAhead;
    console.log(`\n⏰ You can reveal in ~${waitTimeSeconds} seconds`);
    console.log("Target block:", targetBlock.toString());
    
    console.log("\n📋 To reveal:");
    console.log(`export RNG_CONTRACT_ADDRESS=${rngAddress}`);
    console.log("npm run reveal:local");
    console.log("(or npm run reveal:testnet for testnet)");
  } else {
    console.error("❌ Commitment failed");
    process.exit(1);
  }
}

main().catch(console.error);
