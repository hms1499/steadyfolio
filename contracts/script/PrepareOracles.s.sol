// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console} from "forge-std/Script.sol";

interface IOraclePool {
    function slot0() external view returns (uint160, int24, uint16, uint16 cardinality, uint16 cardinalityNext, uint8, bool);
    function increaseObservationCardinalityNext(uint16 observationCardinalityNext) external;
}

/// @notice Grows the TWAP history of every allowlisted pool to at least 2000 observations
/// (Celo has ~1 s blocks, so a 1800 s window needs up to 1800 observations, plus margin).
/// Dry run: forge script script/PrepareOracles.s.sol --fork-url $CELO_RPC_URL
/// Mainnet (human checkpoint): add --broadcast and a signer (--account / --private-key).
contract PrepareOracles is Script {
    uint16 constant MIN_CARDINALITY = 2000;

    function run() external {
        address[2] memory pools = [
            0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9, // XAUt0/USDT 3000
            0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac // CELO/USDT 100
        ];
        require(block.chainid == 42220, "Celo mainnet only");
        for (uint256 i; i < pools.length; ++i) {
            (,,, uint16 cardinality, uint16 next,,) = IOraclePool(pools[i]).slot0();
            console.log(pools[i], cardinality, next);
            if (next < MIN_CARDINALITY) {
                vm.broadcast();
                IOraclePool(pools[i]).increaseObservationCardinalityNext(MIN_CARDINALITY);
                console.log("  -> increaseObservationCardinalityNext(2000)");
            }
        }
    }
}
