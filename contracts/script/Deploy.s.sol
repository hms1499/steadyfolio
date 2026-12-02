// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {RebalanceGuard} from "../src/RebalanceGuard.sol";
import {GuardV2Config as C} from "./GuardV2Config.sol";

/// @notice Deploys the immutable RebalanceGuard v2 (USDT / XAUt0 / WBTC / WETH, CELO sell-only) on Celo mainnet.
/// The guardian is GUARDIAN_ADDRESS. Guard v1 (USDT / XAUt0 / CELO) is 0x78316fE341703DFCE5028Bb58fE02903AeB80116.
/// Dry run: GUARDIAN_ADDRESS=0x... forge script script/Deploy.s.sol --fork-url $CELO_RPC_URL
/// Mainnet (human checkpoint): add --broadcast --verify and a deployer signer (--account / --private-key).
contract Deploy is Script {
    function run() external returns (RebalanceGuard guard) {
        require(block.chainid == 42220, "Celo mainnet only");
        address guardian = vm.envAddress("GUARDIAN_ADDRESS");

        vm.broadcast();
        guard = new RebalanceGuard(
            C.ROUTER, C.FACTORY, C.USDT, C.USDC, C.portfolio(), C.hops(), guardian, C.TWAP_WINDOW, C.EXTRA_BAND_BPS, C.MIN_NOTIONAL
        );
        console.log("RebalanceGuard", address(guard));
        console.log("guardian", guardian);
    }
}
