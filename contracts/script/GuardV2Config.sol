// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {RebalanceGuard} from "../src/RebalanceGuard.sol";

/// @notice Guard v2 constructor arguments (spec 2026-12-02-btc-eth-assets): USDT / XAUt0 / WBTC / WETH, plus CELO
/// kept as a hop so the app can sell CELO above its kept amount. Direct USDT hops only; USDC stays the configured
/// intermediate with no hop. Shared by Deploy.s.sol and RebalanceGuardV2.t.sol so tests cover the deployed config.
library GuardV2Config {
    address constant ROUTER = 0x5615CDAb10dc425a742d643d949a7F474C01abc4; // SwapRouter02
    address constant FACTORY = 0xAfE208a311B21f13EF87E33A90049fC17A7acDEc;
    address constant USDT = 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e;
    address constant USDC = 0xcebA9300f2b948710d2653dD7B07f33A8B32118C;
    address constant CELO = 0x471EcE3750Da237f93B8E339c536989b8978a438;
    address constant XAUT0 = 0xaf37E8B6C9ED7f6318979f56Fc287d76c30847ff;
    address constant WBTC = 0x8aC2901Dd8A1F17a1A4768A6bA4C3751e3995B2D; // Celo native bridge
    address constant WETH = 0xD221812de1BD094f35587EE8E174B07B6167D9Af; // Celo native bridge

    address constant POOL_XAUT0_USDT_3000 = 0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9;
    address constant POOL_WBTC_USDT_3000 = 0x57332c214E647063bB4c5A73e5A8b7bbA79Be1E4;
    address constant POOL_WETH_USDT_100 = 0xF55791AfBB35aD42984f18D6Fe3e1fF73D81900c;
    address constant POOL_CELO_USDT_100 = 0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac;

    uint32 constant TWAP_WINDOW = 1800;
    uint16 constant EXTRA_BAND_BPS = 75;
    uint256 constant MIN_NOTIONAL = 1e6;

    function portfolio() internal pure returns (address[] memory t) {
        t = new address[](5);
        t[0] = USDT;
        t[1] = XAUT0;
        t[2] = WBTC;
        t[3] = WETH;
        t[4] = CELO;
    }

    function hops() internal pure returns (RebalanceGuard.Hop[] memory h) {
        h = new RebalanceGuard.Hop[](4);
        h[0] = RebalanceGuard.Hop(XAUT0, USDT, 3000, POOL_XAUT0_USDT_3000);
        h[1] = RebalanceGuard.Hop(WBTC, USDT, 3000, POOL_WBTC_USDT_3000);
        h[2] = RebalanceGuard.Hop(WETH, USDT, 100, POOL_WETH_USDT_100);
        h[3] = RebalanceGuard.Hop(CELO, USDT, 100, POOL_CELO_USDT_100);
    }
}
