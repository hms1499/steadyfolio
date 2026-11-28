// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {RebalanceGuard} from "../src/RebalanceGuard.sol";

/// @notice Deploys the immutable RebalanceGuard on Celo mainnet. The guardian is the address of GUARDIAN_KEY.
/// Dry run: GUARDIAN_KEY=... forge script script/Deploy.s.sol --fork-url $CELO_RPC_URL
/// Mainnet (human checkpoint): add --broadcast --verify and a deployer signer (--account / --private-key).
contract Deploy is Script {
    address constant ROUTER = 0x5615CDAb10dc425a742d643d949a7F474C01abc4; // SwapRouter02
    address constant FACTORY = 0xAfE208a311B21f13EF87E33A90049fC17A7acDEc;
    address constant USDT = 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e;
    address constant USDC = 0xcebA9300f2b948710d2653dD7B07f33A8B32118C;
    address constant CELO = 0x471EcE3750Da237f93B8E339c536989b8978a438;
    address constant XAUT0 = 0xaf37E8B6C9ED7f6318979f56Fc287d76c30847ff;

    function run() external returns (RebalanceGuard guard) {
        require(block.chainid == 42220, "Celo mainnet only");
        address guardian = vm.addr(vm.envUint("GUARDIAN_KEY"));

        address[] memory portfolio = new address[](3);
        portfolio[0] = USDT;
        portfolio[1] = XAUT0;
        portfolio[2] = CELO;

        RebalanceGuard.Hop[] memory hops = new RebalanceGuard.Hop[](4);
        hops[0] = RebalanceGuard.Hop(XAUT0, USDT, 3000, 0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9);
        hops[1] = RebalanceGuard.Hop(CELO, USDT, 100, 0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac);
        hops[2] = RebalanceGuard.Hop(CELO, USDC, 100, 0xA1777e082fA1746eB78DD9C1fbB515419CF6e538);
        hops[3] = RebalanceGuard.Hop(USDC, USDT, 100, 0x1a810e0B6c2dd5629AFa2f0c898b9512C6F78846);

        vm.broadcast();
        guard = new RebalanceGuard(ROUTER, FACTORY, USDT, USDC, portfolio, hops, guardian, 1800, 75, 1e6);
        console.log("RebalanceGuard", address(guard));
        console.log("guardian", guardian);
    }
}
