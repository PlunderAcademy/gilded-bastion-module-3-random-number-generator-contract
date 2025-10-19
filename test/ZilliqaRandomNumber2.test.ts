import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { getAddress, keccak256, encodePacked } from "viem";

describe("ZilliqaRandomNumber2", async function () {
  const { viem, networkHelpers } = await network.connect();
  const [deployer, user1, user2, claimant] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();

  // Helper function to deploy contract
  async function deployRNG() {
    return await viem.deployContract("ZilliqaRandomNumber2", [
      claimant.account.address,
    ]);
  }

  // Helper function to mine blocks
  async function mineBlocks(count: number) {
    await networkHelpers.mine(count);
  }

  describe("Deployment", function () {
    it("Should set the correct claimant", async function () {
      const rng = await deployRNG();
      const contractClaimant = await rng.read.claimant();
      
      assert.equal(
        getAddress(contractClaimant),
        getAddress(claimant.account.address)
      );
    });

    it("Should initialize with correct constants", async function () {
      const rng = await deployRNG();

      assert.equal(await rng.read.MIN_BLOCKS_DELAY(), 5n);
      assert.equal(await rng.read.MAX_BLOCKS_DELAY(), 1000n);
      assert.equal(await rng.read.MAX_RANDOM_LIMIT(), 2_000_000_000n);
    });

    it("Should revert if claimant is zero address", async function () {
      await assert.rejects(
        async () =>
          await viem.deployContract("ZilliqaRandomNumber2", [
            "0x0000000000000000000000000000000000000000",
          ]),
        /Invalid claimant address/
      );
    });

    it("Should have no commitments initially", async function () {
      const rng = await deployRNG();
      const commitment = await rng.read.getCommitment([user1.account.address]);
      
      assert.equal(commitment.targetBlock, 0n);
      assert.equal(commitment.minRandom, 0n);
      assert.equal(commitment.maxRandom, 0n);
      assert.equal(commitment.revealed, false);
    });
  });

  describe("Commit Function", function () {
    it("Should commit successfully with valid parameters", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      const commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.targetBlock, targetBlock);
      assert.equal(commitment.minRandom, 1n);
      assert.equal(commitment.maxRandom, 100n);
      assert.equal(commitment.revealed, false);
    });

    it("Should emit CommitSubmitted event", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      const hash = await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "CommitSubmitted",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "targetBlock", type: "uint256", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      assert.equal(logs.length, 1);
      const args = (logs[0] as any).args;
      assert.equal(getAddress(args.user), getAddress(user1.account.address));
      assert.equal(args.targetBlock, targetBlock);
      assert.equal(args.minRandom, 1n);
      assert.equal(args.maxRandom, 100n);
    });

    it("Should revert if target block is too soon", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 3n; // Only 3 blocks ahead (less than 5)

      await assert.rejects(
        async () =>
          await rng.write.commit([targetBlock, 1n, 100n], {
            account: user1.account,
          }),
        /Need minimum 5 blocks/
      );
    });

    it("Should revert if target block is too far", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 1500n; // More than 1000 blocks

      await assert.rejects(
        async () =>
          await rng.write.commit([targetBlock, 1n, 100n], {
            account: user1.account,
          }),
        /Too far in future/
      );
    });

    it("Should revert if minRandom is zero", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await assert.rejects(
        async () =>
          await rng.write.commit([targetBlock, 0n, 100n], {
            account: user1.account,
          }),
        /Min random must be greater than 0/
      );
    });

    it("Should revert if maxRandom exceeds limit", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await assert.rejects(
        async () =>
          await rng.write.commit([targetBlock, 1n, 3_000_000_000n], {
            account: user1.account,
          }),
        /Max random exceeds limit/
      );
    });

    it("Should revert if minRandom > maxRandom", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await assert.rejects(
        async () =>
          await rng.write.commit([targetBlock, 100n, 50n], {
            account: user1.account,
          }),
        /Min random cannot be greater than max random/
      );
    });

    it("Should revert if user has existing commitment", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // First commit
      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      // Second commit should fail
      await assert.rejects(
        async () =>
          await rng.write.commit([targetBlock + 5n, 1n, 100n], {
            account: user1.account,
          }),
        /Existing commitment found/
      );
    });

    it("Should allow different users to commit simultaneously", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // User1 commits
      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      // User2 commits (should succeed)
      await rng.write.commit([targetBlock, 1n, 50n], {
        account: user2.account,
      });

      const commitment1 = await rng.read.getCommitment([user1.account.address]);
      const commitment2 = await rng.read.getCommitment([user2.account.address]);

      assert.equal(commitment1.maxRandom, 100n);
      assert.equal(commitment2.maxRandom, 50n);
    });

    it("Should accept maximum allowed range", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 2_000_000_000n], {
        account: user1.account,
      });

      const commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.maxRandom, 2_000_000_000n);
    });

    it("Should accept various valid ranges", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();

      // Test range 1-10
      await rng.write.commit([currentBlock + 10n, 1n, 10n], {
        account: user1.account,
      });
      
      let commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.minRandom, 1n);
      assert.equal(commitment.maxRandom, 10n);

      // Clean up for next test
      await mineBlocks(1011);
      await rng.write.cancelCommitment({ account: user1.account });

      // Test range 50-150
      const newBlock = await publicClient.getBlockNumber();
      await rng.write.commit([newBlock + 10n, 50n, 150n], {
        account: user1.account,
      });

      commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.minRandom, 50n);
      assert.equal(commitment.maxRandom, 150n);
    });
  });

  describe("Reveal Function", function () {
    it("Should reveal successfully after target block", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // Commit
      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      // Mine blocks to reach target
      await mineBlocks(10);

      // Reveal
      await rng.write.reveal({ account: user1.account });

      // Commitment should be cleaned up
      const commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.targetBlock, 0n);
    });

    it("Should emit RandomnessRevealed event with all entropy sources", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // Commit
      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      // Mine blocks to reach target
      await mineBlocks(10);

      // Reveal
      const hash = await rng.write.reveal({ account: user1.account });

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      assert.equal(logs.length, 1);
      const args = (logs[0] as any).args;
      
      assert.equal(getAddress(args.user), getAddress(user1.account.address));
      assert.ok(args.randomNumber > 0n);
      assert.ok(args.constrainedRandomNumber >= 1n);
      assert.ok(args.constrainedRandomNumber <= 100n);
      assert.equal(args.minRandom, 1n);
      assert.equal(args.maxRandom, 100n);
    });

    it("Should return random number within specified range", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // Test range 1-100
      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      await mineBlocks(10);

      const hash = await rng.write.reveal({ account: user1.account });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      
      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      const result = (logs[0] as any).args.constrainedRandomNumber;
      
      assert.ok(result >= 1n, "Result should be at least min");
      assert.ok(result <= 100n, "Result should be at most max");
    });

    it("Should revert if no commitment found", async function () {
      const rng = await deployRNG();

      await assert.rejects(
        async () => await rng.write.reveal({ account: user1.account }),
        /No commitment found/
      );
    });

    it("Should revert if revealing too early", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      // Try to reveal immediately (before target block)
      await assert.rejects(
        async () => await rng.write.reveal({ account: user1.account }),
        /Too early/
      );
    });

    it("Should allow user to commit again after revealing", async function () {
      const rng = await deployRNG();
      let currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // First commit and reveal
      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });
      await mineBlocks(10);
      await rng.write.reveal({ account: user1.account });

      // Second commit should succeed
      currentBlock = await publicClient.getBlockNumber();
      await rng.write.commit([currentBlock + 10n, 1n, 50n], {
        account: user1.account,
      });

      const commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.maxRandom, 50n);
    });

    it("Should generate different results for different users", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // Both users commit for same block and range
      await rng.write.commit([targetBlock, 1n, 1000n], {
        account: user1.account,
      });
      await rng.write.commit([targetBlock, 1n, 1000n], {
        account: user2.account,
      });

      await mineBlocks(10);

      // Reveal for both users
      const hash1 = await rng.write.reveal({ account: user1.account });
      const hash2 = await rng.write.reveal({ account: user2.account });

      const receipt1 = await publicClient.waitForTransactionReceipt({ hash: hash1 });
      const receipt2 = await publicClient.waitForTransactionReceipt({ hash: hash2 });

      const logs1 = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt1.blockNumber,
        toBlock: receipt1.blockNumber,
      });

      const logs2 = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt2.blockNumber,
        toBlock: receipt2.blockNumber,
      });

      const result1 = (logs1[0] as any).args.constrainedRandomNumber;
      const result2 = (logs2[0] as any).args.constrainedRandomNumber;

      // Different users should get different results (with high probability)
      // Note: There's a tiny chance they could be equal, but very unlikely
      assert.notEqual(result1, result2);
    });
  });

  describe("Cancel Commitment Function", function () {
    it("Should cancel commitment after expiry", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // Commit
      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      // Mine past target + MAX_BLOCKS_DELAY
      await mineBlocks(1011);

      // Cancel
      await rng.write.cancelCommitment({ account: user1.account });

      // Commitment should be cleared
      const commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.targetBlock, 0n);
    });

    it("Should revert if no commitment to cancel", async function () {
      const rng = await deployRNG();

      await assert.rejects(
        async () =>
          await rng.write.cancelCommitment({ account: user1.account }),
        /No commitment found/
      );
    });

    it("Should revert if trying to cancel too early", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      // Try to cancel immediately
      await assert.rejects(
        async () =>
          await rng.write.cancelCommitment({ account: user1.account }),
        /Too early to cancel/
      );
    });

    it("Should revert if trying to cancel just after target block", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      // Mine to just after target block (but not past MAX_BLOCKS_DELAY)
      await mineBlocks(15);

      await assert.rejects(
        async () =>
          await rng.write.cancelCommitment({ account: user1.account }),
        /Too early to cancel/
      );
    });

    it("Should allow new commitment after cancellation", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // First commit
      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      // Mine past expiry and cancel
      await mineBlocks(1011);
      await rng.write.cancelCommitment({ account: user1.account });

      // New commit should succeed
      const newBlock = await publicClient.getBlockNumber();
      await rng.write.commit([newBlock + 10n, 1n, 50n], {
        account: user1.account,
      });

      const commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.maxRandom, 50n);
    });
  });

  describe("Security Properties", function () {
    it("Should use user address as part of entropy", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 1_000_000_000n], {
        account: user1.account,
      });

      await mineBlocks(10);

      const hash = await rng.write.reveal({ account: user1.account });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      const args = (logs[0] as any).args;
      
      // Verify randomness calculation includes user address
      const prevBlock = await publicClient.getBlock({
        blockNumber: receipt.blockNumber - 1n,
      });
      
      const expectedRandom = keccak256(
        encodePacked(
          ["address", "uint256", "bytes32"],
          [user1.account.address, args.prevrandao, prevBlock.hash!]
        )
      );

      assert.equal(BigInt(expectedRandom), args.randomNumber);
    });

    it("Should use block.prevrandao as entropy", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      await mineBlocks(10);

      const hash = await rng.write.reveal({ account: user1.account });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      const args = (logs[0] as any).args;
      
      // Prevrandao should be included in event
      assert.ok(args.prevrandao !== undefined);
    });

    it("Should use previous block hash as entropy", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      await mineBlocks(10);

      const hash = await rng.write.reveal({ account: user1.account });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      const args = (logs[0] as any).args;
      
      // Previous block hash should be included
      assert.ok(args.blockhash !== "0x0000000000000000000000000000000000000000000000000000000000000000");
    });

    it("Should prevent same-block commit and reveal", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 5n; // Minimum delay

      // This will fail because we need at least 5 blocks delay
      await assert.rejects(
        async () =>
          await rng.write.commit([currentBlock + 4n, 1n, 100n], {
            account: user1.account,
          }),
        /Need minimum 5 blocks/
      );
    });
  });

  describe("Edge Cases and Boundaries", function () {
    it("Should handle minimum valid range (1-1)", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 1n], {
        account: user1.account,
      });

      await mineBlocks(10);

      const hash = await rng.write.reveal({ account: user1.account });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      const result = (logs[0] as any).args.constrainedRandomNumber;
      assert.equal(result, 1n); // Only possible value
    });

    it("Should handle maximum valid range (1 to 2 billion)", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 2_000_000_000n], {
        account: user1.account,
      });

      await mineBlocks(10);

      const hash = await rng.write.reveal({ account: user1.account });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      const result = (logs[0] as any).args.constrainedRandomNumber;
      assert.ok(result >= 1n);
      assert.ok(result <= 2_000_000_000n);
    });

    it("Should handle minimum block delay (5 blocks)", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 7n; // Need > current + 5, so +7 ensures it works even after the commit tx

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      const commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.targetBlock, targetBlock);
    });

    it("Should handle near-maximum block delay", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 999n; // Just under maximum (1000)

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      const commitment = await rng.read.getCommitment([user1.account.address]);
      assert.equal(commitment.targetBlock, targetBlock);
    });

    it("Should handle large min value with small range", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      // Range 1,000,000 to 1,000,010
      await rng.write.commit([targetBlock, 1_000_000n, 1_000_010n], {
        account: user1.account,
      });

      await mineBlocks(10);

      const hash = await rng.write.reveal({ account: user1.account });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      const result = (logs[0] as any).args.constrainedRandomNumber;
      assert.ok(result >= 1_000_000n);
      assert.ok(result <= 1_000_010n);
    });
  });

  describe("Mathematical Correctness", function () {
    it("Should correctly constrain random numbers to range", async function () {
      const rng = await deployRNG();
      
      // Test multiple reveals to verify range constraints
      for (let i = 0; i < 5; i++) {
        const currentBlock = await publicClient.getBlockNumber();
        const targetBlock = currentBlock + 10n;

        await rng.write.commit([targetBlock, 10n, 20n], {
          account: user1.account,
        });

        await mineBlocks(10);

        const hash = await rng.write.reveal({ account: user1.account });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });

        const logs = await publicClient.getLogs({
          address: rng.address,
          event: {
            type: "event",
            name: "RandomnessRevealed",
            inputs: [
              { name: "user", type: "address", indexed: true },
              { name: "randomNumber", type: "uint256", indexed: false },
              { name: "constrainedRandomNumber", type: "uint256", indexed: false },
              { name: "salt", type: "bytes32", indexed: false },
              { name: "prevrandao", type: "uint256", indexed: false },
              { name: "blockhash", type: "bytes32", indexed: false },
              { name: "minRandom", type: "uint256", indexed: false },
              { name: "maxRandom", type: "uint256", indexed: false },
            ],
          },
          fromBlock: receipt.blockNumber,
          toBlock: receipt.blockNumber,
        });

        const args = (logs[0] as any).args;
        const result = args.constrainedRandomNumber;

        // Verify result is within range
        assert.ok(result >= 10n, `Result ${result} should be at least 10`);
        assert.ok(result <= 20n, `Result ${result} should be at most 20`);

        // Verify the math is correct
        const range = 20n - 10n + 1n; // 11
        const expectedResult = (args.randomNumber % range) + 10n;
        assert.equal(result, expectedResult);
      }
    });

    it("Should verify entropy calculation is correct", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      await mineBlocks(10);

      const hash = await rng.write.reveal({ account: user1.account });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      const logs = await publicClient.getLogs({
        address: rng.address,
        event: {
          type: "event",
          name: "RandomnessRevealed",
          inputs: [
            { name: "user", type: "address", indexed: true },
            { name: "randomNumber", type: "uint256", indexed: false },
            { name: "constrainedRandomNumber", type: "uint256", indexed: false },
            { name: "salt", type: "bytes32", indexed: false },
            { name: "prevrandao", type: "uint256", indexed: false },
            { name: "blockhash", type: "bytes32", indexed: false },
            { name: "minRandom", type: "uint256", indexed: false },
            { name: "maxRandom", type: "uint256", indexed: false },
          ],
        },
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      });

      const args = (logs[0] as any).args;
      
      // Manually calculate what the random number should be
      const prevBlock = await publicClient.getBlock({
        blockNumber: receipt.blockNumber - 1n,
      });

      const calculatedRandom = keccak256(
        encodePacked(
          ["address", "uint256", "bytes32"],
          [user1.account.address, args.prevrandao, prevBlock.hash!]
        )
      );

      // Verify the contract calculated the same thing
      assert.equal(BigInt(calculatedRandom), args.randomNumber);
    });
  });

  describe("Gas Efficiency", function () {
    it("Should have reasonable gas costs for commit", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      const hash = await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      const gasUsed = receipt.gasUsed;

      // Commit should be relatively cheap (under 100k gas)
      assert.ok(gasUsed < 100_000n, `Gas used (${gasUsed}) should be less than 100k`);
    });

    it("Should have reasonable gas costs for reveal", async function () {
      const rng = await deployRNG();
      const currentBlock = await publicClient.getBlockNumber();
      const targetBlock = currentBlock + 10n;

      await rng.write.commit([targetBlock, 1n, 100n], {
        account: user1.account,
      });

      await mineBlocks(10);

      const hash = await rng.write.reveal({ account: user1.account });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      const gasUsed = receipt.gasUsed;

      // Reveal should be reasonably cheap (under 100k gas)
      assert.ok(gasUsed < 100_000n, `Gas used (${gasUsed}) should be less than 100k`);
    });
  });
});
