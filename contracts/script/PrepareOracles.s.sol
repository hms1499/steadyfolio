// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console} from "forge-std/Script.sol";

interface IOraclePool {
    function slot0() external view returns (uint160, int24, uint16, uint16 cardinality, uint16 cardinalityNext, uint8, bool);
    function increaseObservationCardinalityNext(uint16 observationCardinalityNext) external;
}

/// @notice Grows the TWAP history of every allowlisted pool to at least 150 observations.
/// Dry run: forge script script/PrepareOracles.s.sol --fork-url $CELO_RPC_URL
/// Mainnet (human checkpoint): add --broadcast and a signer (--account / --private-key).
contract PrepareOracles is Script {
    uint16 constant MIN_CARDINALITY = 150;

    function run() external {
        address[4] memory pools = [
            0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9, // XAUt0/USDT 3000
            0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac, // CELO/USDT 100
            0xA1777e082fA1746eB78DD9C1fbB515419CF6e538, // CELO/USDC 100
            0x1a810e0B6c2dd5629AFa2f0c898b9512C6F78846 // USDC/USDT 100
        ];
        require(block.chainid == 42220, "Celo mainnet only");
        for (uint256 i; i < pools.length; ++i) {
            (,,, uint16 cardinality, uint16 next,,) = IOraclePool(pools[i]).slot0();
            console.log(pools[i], cardinality, next);
            if (next < MIN_CARDINALITY) {
                vm.broadcast();
                IOraclePool(pools[i]).increaseObservationCardinalityNext(MIN_CARDINALITY);
                console.log("  -> increaseObservationCardinalityNext(150)");
            }
        }
    }
}
