import { network } from "hardhat";

const networkName = process.env.HARDHAT_NETWORK || "localhost";
const rngAddress = process.env.RNG_CONTRACT_ADDRESS as `0x${string}`;
const checkAddress = process.env.CHECK_ADDRESS as `0x${string}` | undefined;

if (!rngAddress) {
  console.error("Set RNG_CONTRACT_ADDRESS in .env");
  process.exit(1);
}

const { viem, networkHelpers } = await network.connect({ network: networkName });
const publicClient = await viem.getPublicClient();

async function main() {
  console.log(`Checking commitment status on ${networkName}...`);
  console.log("Contract:", rngAddress);
  
  const rng = await viem.getContractAt("ZilliqaRandomNumber2", rngAddress);
  
  // Get current block
  let currentBlock = await publicClient.getBlockNumber();
  console.log("Initial block:", currentBlock);
  
  // Advance 10 blocks on local networks
  if (networkName === "localhost" || networkName.startsWith("hardhat")) {
    console.log("⚡ Advancing 15 blocks on local network...");
    await networkHelpers.mine(15);
    currentBlock = await publicClient.getBlockNumber();
    console.log("Advanced to block:", currentBlock);
  }
  
  console.log("Current block:", currentBlock);
  
  // Determine which address to check
  let addressToCheck: `0x${string}`;
  const walletClients = await viem.getWalletClients();
  
  if (checkAddress) {
    addressToCheck = checkAddress;
    console.log("Checking address:", addressToCheck, "(from env)");
  } else {
    addressToCheck = walletClients[0].account.address;
    console.log("Checking address:", addressToCheck, "(deployer)");
  }
  
  // Get commitment
  const commitment = await rng.read.getCommitment([addressToCheck]);
  
  if (commitment.targetBlock === 0n) {
    console.log("\n📋 No active commitment found for this address.");
    console.log("You can make a new commitment:");
    console.log("npm run commit:local");
  } else {
    console.log("\n📋 Active Commitment:");
    console.log("═══════════════════════════════════════");
    console.log("Target block:", commitment.targetBlock.toString());
    console.log("Random range:", `${commitment.minRandom} to ${commitment.maxRandom}`);
    console.log("Revealed:", commitment.revealed);
    
    const blocksUntilReveal = Number(commitment.targetBlock - currentBlock);
    
    if (blocksUntilReveal > 0) {
      console.log("\n⏰ Status: Waiting for target block");
      console.log("Blocks to wait:", blocksUntilReveal);
      console.log(`Time to wait: ~${blocksUntilReveal} seconds (Zilliqa 1-second blocks)`);
      
      // If on local network, offer to mine blocks
      if (networkName === "localhost" || networkName.startsWith("hardhat")) {
        console.log("\n💡 TIP: You're on a local network!");
        console.log("You can advance blocks instantly using network helpers:");
        console.log(`  await networkHelpers.mine(${blocksUntilReveal});`);
      } else {
        console.log("\nCome back after target block to reveal!");
      }
    } else if (!commitment.revealed) {
      console.log("\n✅ Status: Ready to reveal!");
      console.log("Run: npm run reveal:local");
    } else {
      console.log("\n✅ Status: Already revealed");
      console.log("You can make a new commitment!");
    }
    console.log("═══════════════════════════════════════");
  }
  
  // Show contract constants
  console.log("\n📊 Contract Parameters:");
  const minDelay = await rng.read.MIN_BLOCKS_DELAY();
  const maxDelay = await rng.read.MAX_BLOCKS_DELAY();
  const maxLimit = await rng.read.MAX_RANDOM_LIMIT();
  const claimant = await rng.read.claimant();
  
  console.log("Min Blocks Delay:", minDelay.toString(), `(~${minDelay} seconds)`);
  console.log("Max Blocks Delay:", maxDelay.toString(), `(~${Number(maxDelay) / 60} minutes)`);
  console.log("Max Random Limit:", maxLimit.toString());
  console.log("Claimant:", claimant);
}

main().catch(console.error);
