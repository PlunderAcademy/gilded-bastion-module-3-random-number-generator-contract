import { network } from "hardhat";

const networkName = process.env.HARDHAT_NETWORK || "localhost";
console.log(`Deploying RNG Contract to ${networkName}...`);

const { viem } = await network.connect({
  network: networkName,
});

const publicClient = await viem.getPublicClient();
const walletClients = await viem.getWalletClients();
const [walletClient] = walletClients;

async function main() {
  try {
    // Get claimant address from environment
    const claimantAddress = process.env.CLAIMANT_ADDRESS as `0x${string}`;
    
    if (!claimantAddress) {
      console.error("❌ CLAIMANT_ADDRESS not set in .env");
      console.log("Please set your training portal wallet address");
      process.exit(1);
    }
    
    console.log("Deploying from account:", walletClient.account.address);
    console.log("Claimant:", claimantAddress);
    
    // Show network info
    const chainId = await publicClient.getChainId();
    console.log("Network:", networkName);
    console.log("Chain ID:", chainId);
    
    // Deploy RNG contract
    console.log("\nDeploying ZilliqaRandomNumber2 contract...");
    
    const rngArtifact = (await import("../artifacts/contracts/ZilliqaRandomNumber2.sol/ZilliqaRandomNumber2.json")).default;
    
    const deploymentTx = await walletClient.deployContract({
      abi: rngArtifact.abi,
      bytecode: rngArtifact.bytecode as `0x${string}`,
      args: [claimantAddress],
    });
    
    console.log("⏳ Deployment transaction submitted...");
    console.log("Transaction hash:", deploymentTx);
    
    // Wait for transaction receipt
    const receipt = await publicClient.waitForTransactionReceipt({ 
      hash: deploymentTx 
    });
    
    const contractAddress = receipt.contractAddress!;
    console.log("✅ RNG Contract deployed to:", contractAddress);
    
    // Create contract instance
    const rng = await viem.getContractAt("ZilliqaRandomNumber2", contractAddress);
    
    // Display transaction ID for achievement submission
    console.log("\n🎯 Transaction ID for Achievement Submission:");
    console.log(deploymentTx);
    
    // Wait for contract activation
    console.log("\n⏳ Waiting for contract activation...");
    await new Promise(resolve => setTimeout(resolve, 5000));
    
    // Verify deployment
    console.log("\n📋 Verifying deployment...");
    try {
      const claimant = await rng.read.claimant();
      const minBlocksDelay = await rng.read.MIN_BLOCKS_DELAY();
      const maxBlocksDelay = await rng.read.MAX_BLOCKS_DELAY();
      const maxRandomLimit = await rng.read.MAX_RANDOM_LIMIT();
      
      console.log("Claimant:", claimant);
      console.log("Min Blocks Delay:", minBlocksDelay.toString());
      console.log("Max Blocks Delay:", maxBlocksDelay.toString());
      console.log("Max Random Limit:", maxRandomLimit.toString());
      
      // Verification check
      if (claimant.toLowerCase() !== claimantAddress.toLowerCase()) {
        console.error("⚠️  Warning: Claimant address mismatch!");
      } else {
        console.log("✅ Claimant verification passed!");
      }
      
    } catch (verificationError) {
      console.log("⚠️  Contract verification failed (may need more time to activate)");
      console.log("Contract deployed successfully. Verify manually later.");
    }
    
    console.log("\n🎉 Deployment completed successfully!");
    console.log("Contract address:", contractAddress);
    console.log("Transaction ID:", deploymentTx);
    console.log("Network:", networkName);
    console.log("Chain ID:", chainId);
    console.log("Deployer:", walletClient.account.address);
    console.log("Claimant:", claimantAddress);
    
    console.log("\n📋 Next Steps:");
    console.log("1. Test commit/reveal locally with helper scripts");
    console.log("2. Deploy to Zilliqa testnet");
    console.log("3. Test on testnet with real blocks");
    console.log("4. Submit deployment transaction for achievement verification");
    console.log("   https://plunderacademy.com/lessons/island4/random-number-generator-practical");
    
    console.log("\n💡 Save your contract address to .env:");
    console.log(`echo "RNG_CONTRACT_ADDRESS=${contractAddress}" >> .env`);
    
  } catch (error) {
    console.error("❌ Deployment failed:", error);
    process.exit(1);
  }
}

main().catch(console.error);
