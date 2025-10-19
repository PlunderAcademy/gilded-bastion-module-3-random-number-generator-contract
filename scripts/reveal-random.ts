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
  console.log(`Revealing random number on ${networkName}...`);
  console.log("Contract:", rngAddress);
  console.log("Revealer:", walletClient.account.address);
  
  const rng = await viem.getContractAt("ZilliqaRandomNumber2", rngAddress);
  
  // Get current block
  const currentBlock = await publicClient.getBlockNumber();
  console.log("Current block:", currentBlock);
  
  // Check commitment
  const commitment = await rng.read.getCommitment([walletClient.account.address]);
  
  if (commitment.targetBlock === 0n) {
    console.error("\n❌ No commitment found!");
    console.log("You must commit first before revealing.");
    console.log("Run: npm run commit:local");
    process.exit(1);
  }
  
  console.log("\n📋 Your Commitment:");
  console.log("Target block:", commitment.targetBlock.toString());
  console.log("Range:", `${commitment.minRandom} to ${commitment.maxRandom}`);
  console.log("Revealed:", commitment.revealed);
  
  // Check if can reveal
  if (currentBlock < commitment.targetBlock) {
    const blocksToWait = Number(commitment.targetBlock - currentBlock);
    console.log(`\n⏰ Too early! Wait ${blocksToWait} more blocks (~${blocksToWait} seconds on Zilliqa)`);
    
    // If on local network, auto-mine blocks
    if (networkName === "localhost" || networkName.startsWith("hardhat")) {
      console.log(`\n💡 Auto-mining 15 blocks on local network...`);
      await networkHelpers.mine(15);
      const newBlock = await publicClient.getBlockNumber();
      console.log("✅ Advanced to block:", newBlock.toString());
      console.log("Proceeding with reveal...\n");
    } else {
      process.exit(1);
    }
  }
  
  if (commitment.revealed) {
    console.log("\n⚠️  This commitment has already been revealed!");
    process.exit(1);
  }
  
  // Reveal
  console.log("\n🎲 Revealing random number...");
  const hash = await rng.write.reveal();
  
  console.log("Transaction hash:", hash);
  console.log("⏳ Waiting for confirmation...");
  
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  
  if (receipt.status === "success") {
    console.log("✅ Reveal successful!");
    
    // Parse event to get the random number
    const logs = await publicClient.getLogs({
      address: rngAddress,
      event: {
        type: 'event',
        name: 'RandomnessRevealed',
        inputs: [
          { name: 'user', type: 'address', indexed: true },
          { name: 'randomNumber', type: 'uint256', indexed: false },
          { name: 'constrainedRandomNumber', type: 'uint256', indexed: false },
          { name: 'salt', type: 'bytes32', indexed: false },
          { name: 'prevrandao', type: 'uint256', indexed: false },
          { name: 'blockhash', type: 'bytes32', indexed: false },
          { name: 'minRandom', type: 'uint256', indexed: false },
          { name: 'maxRandom', type: 'uint256', indexed: false }
        ]
      },
      fromBlock: receipt.blockNumber,
      toBlock: receipt.blockNumber
    });
    
    if (logs.length > 0) {
      const log = logs[0];
      console.log("\n🎉 Random Number Generated!");
      console.log("═══════════════════════════════════════");
      
      // Type assertion to access decoded args
      const args = (log as any).args;
      
      console.log("Result:", args.constrainedRandomNumber.toString());
      console.log("Range:", `${args.minRandom} to ${args.maxRandom}`);
      console.log("\n📊 Entropy Sources:");
      console.log("Raw Random:", args.randomNumber.toString());
      console.log("Prevrandao:", args.prevrandao.toString());
      console.log("Blockhash:", args.blockhash);
      console.log("═══════════════════════════════════════");
    }
    
    console.log("\n✅ You can now make a new commitment!");
  } else {
    console.error("❌ Reveal failed");
    process.exit(1);
  }
}

main().catch(console.error);
