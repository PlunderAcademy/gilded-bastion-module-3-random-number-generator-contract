// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title ZilliqaRandomNumber2
 * @notice Commit-reveal random number generation contract with range constraints
 * @dev Designed for Zilliqa 2.0 - optimized for 1-second block times and Shanghai EVM
 * 
 * Security Features:
 * - Commit-reveal pattern prevents outcome prediction
 * - Multiple entropy sources (user, prevrandao, blockhash)
 * - Range committed upfront (prevents manipulation)
 * - Manipulation-resistant (uses finalized block data)
 * - Mathematically fair distribution
 * 
 * Usage:
 * 1. commit(futureBlock, minRandom, maxRandom) - Commit to future block and range
 * 2. Wait for target block
 * 3. reveal() - Generate and retrieve random number
 */
contract ZilliqaRandomNumber2 {
    struct Commitment {
        uint256 targetBlock;   // Future block for reveal
        uint256 minRandom;     // Minimum random value
        uint256 maxRandom;     // Maximum random value
        bool revealed;         // Reveal status
    }
    
    // Security constants
    uint256 public constant MIN_BLOCKS_DELAY = 5;        // Minimum blocks to wait (~5 seconds on Zilliqa)
    uint256 public constant MAX_BLOCKS_DELAY = 1000;     // Maximum blocks to wait (~16.7 minutes on Zilliqa)
    uint256 public constant MAX_RANDOM_LIMIT = 2_000_000_000; // Maximum random range (2 billion)
    
    // Achievement tracking for Plunder Academy
    address public immutable claimant;
    
    // One commitment per address
    mapping(address => Commitment) public commitments;
    
    // Events
    event CommitSubmitted(
        address indexed user,
        uint256 targetBlock,
        uint256 minRandom,
        uint256 maxRandom
    );
    
    event RandomnessRevealed(
        address indexed user,
        uint256 randomNumber,
        uint256 constrainedRandomNumber,
        bytes32 salt,
        uint256 prevrandao,
        bytes32 blockhash,
        uint256 minRandom,
        uint256 maxRandom
    );
    
    /**
     * @dev Constructor with claimant for achievement verification
     * @param _claimant Address of the Plunder Academy user (for achievement tracking)
     */
    constructor(address _claimant) {
        require(_claimant != address(0), "Invalid claimant address");
        claimant = _claimant;
    }
    
    /**
     * @notice Commit to generating a random number in a future block
     * @param futureBlockNumber Target block (must be at least MIN_BLOCKS_DELAY in future)
     * @param minRandom Minimum value for random number (must be > 0)
     * @param maxRandom Maximum value for random number (must be <= MAX_RANDOM_LIMIT)
     */
    function commit(
        uint256 futureBlockNumber,
        uint256 minRandom,
        uint256 maxRandom
    ) external {
        // Validate block timing
        require(
            futureBlockNumber > block.number + MIN_BLOCKS_DELAY,
            "Need minimum 5 blocks"
        );
        require(
            futureBlockNumber < block.number + MAX_BLOCKS_DELAY,
            "Too far in future"
        );
        
        // Check for existing commitment
        require(
            commitments[msg.sender].targetBlock == 0,
            "Existing commitment found"
        );
        
        // Validate random number range
        require(minRandom > 0, "Min random must be greater than 0");
        require(maxRandom <= MAX_RANDOM_LIMIT, "Max random exceeds limit");
        require(minRandom <= maxRandom, "Min random cannot be greater than max random");
        
        // Store commitment
        commitments[msg.sender] = Commitment({
            targetBlock: futureBlockNumber,
            minRandom: minRandom,
            maxRandom: maxRandom,
            revealed: false
        });
        
        emit CommitSubmitted(msg.sender, futureBlockNumber, minRandom, maxRandom);
    }
    
    /**
     * @notice Reveal the random number (must be called after target block)
     * @return constrainedRandomNumber The random number within the committed range
     */
    function reveal() external returns (uint256) {
        Commitment storage commitment = commitments[msg.sender];
        
        // Validate commitment
        require(commitment.targetBlock != 0, "No commitment found");
        require(block.number >= commitment.targetBlock, "Too early");
        require(!commitment.revealed, "Already revealed");

        // Generate random number using multiple entropy sources
        uint256 randomNumber = uint256(
            keccak256(
                abi.encodePacked(
                    msg.sender,                    // User-specific entropy
                    block.prevrandao,              // Validator entropy (works great on Zilliqa 2.0!)
                    blockhash(block.number - 1)    // Previous block hash (manipulation-resistant)
                )
            )
        );
        
        // Generate fair random number within the committed range
        uint256 constrainedRandomNumber = generateRandomNumber(
            randomNumber,
            commitment.minRandom,
            commitment.maxRandom
        );
        
        // Store values before cleanup
        uint256 minRandom = commitment.minRandom;
        uint256 maxRandom = commitment.maxRandom;
        
        // Mark as revealed and cleanup
        commitment.revealed = true;
        delete commitments[msg.sender];
        
        // Emit event with all entropy sources for verification
        emit RandomnessRevealed(
            msg.sender,
            randomNumber,                    // Raw random number
            constrainedRandomNumber,         // Constrained to range
            bytes32(0),                      // No salt needed in this version
            block.prevrandao,                // Block's prevrandao
            blockhash(block.number - 1),     // Previous block hash
            minRandom,
            maxRandom
        );
        
        return constrainedRandomNumber;
    }
    
    /**
     * @dev Internal function to map random number to specified range
     * @param randomNumber Raw random number from keccak256
     * @param minRandom Minimum value (inclusive)
     * @param maxRandom Maximum value (inclusive)
     * @return Random number within [minRandom, maxRandom]
     */
    function generateRandomNumber(
        uint256 randomNumber,
        uint256 minRandom,
        uint256 maxRandom
    ) internal pure returns (uint256) {
        uint256 range = maxRandom - minRandom + 1;
        return (randomNumber % range) + minRandom;
    }
    
    /**
     * @notice Cancel an unrevealed commitment after it expires
     * @dev Can only cancel if commitment is older than MAX_BLOCKS_DELAY
     */
    function cancelCommitment() external {
        Commitment storage commitment = commitments[msg.sender];
        
        require(commitment.targetBlock != 0, "No commitment found");
        require(!commitment.revealed, "Already revealed");
        require(
            block.number > commitment.targetBlock + MAX_BLOCKS_DELAY,
            "Too early to cancel"
        );
        
        delete commitments[msg.sender];
    }
    
    /**
     * @notice Get commitment details for an address
     * @param user Address to check
     * @return Commitment struct
     */
    function getCommitment(address user) external view returns (Commitment memory) {
        return commitments[user];
    }
}
