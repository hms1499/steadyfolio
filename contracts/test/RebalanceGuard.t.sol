// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {RebalanceGuard} from "../src/RebalanceGuard.sol";

// Fork tests against Celo mainnet at a pinned block (forno serves archive state).
contract RebalanceGuardTest is Test {
    uint256 constant FORK_BLOCK = 83934000;

    address constant ROUTER = 0x5615CDAb10dc425a742d643d949a7F474C01abc4;
    address constant FACTORY = 0xAfE208a311B21f13EF87E33A90049fC17A7acDEc;
    address constant QUOTER = 0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8;
    address constant USDT = 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e;
    address constant USDC = 0xcebA9300f2b948710d2653dD7B07f33A8B32118C;
    address constant CELO = 0x471EcE3750Da237f93B8E339c536989b8978a438;
    address constant XAUT0 = 0xaf37E8B6C9ED7f6318979f56Fc287d76c30847ff;

    address constant POOL_XAUT0_USDT_3000 = 0xbb469A28f64C72aECC7d05Ca6e45B2FB1a63B4F9;
    address constant POOL_CELO_USDT_100 = 0x6cde5f5a192fBf3fD84df983aa6DC30dbd9f8Fac;
    address constant POOL_CELO_USDC_100 = 0xA1777e082fA1746eB78DD9C1fbB515419CF6e538;
    address constant POOL_USDC_USDT_100 = 0x1a810e0B6c2dd5629AFa2f0c898b9512C6F78846;

    uint32 constant TWAP_WINDOW = 1800;
    uint16 constant EXTRA_BAND_BPS = 75;
    uint256 constant MIN_NOTIONAL = 1e6;

    RebalanceGuard guard;
    address guardian = makeAddr("guardian");
    address wallet = makeAddr("wallet");

    function setUp() public virtual {
        vm.createSelectFork(vm.envOr("CELO_RPC_URL", string("https://forno.celo.org")), FORK_BLOCK);
        guard = new RebalanceGuard(
            ROUTER, FACTORY, USDT, USDC, _portfolio(), _hops(), guardian, TWAP_WINDOW, EXTRA_BAND_BPS, MIN_NOTIONAL
        );
    }

    // ---------- helpers ----------

    function _portfolio() internal pure returns (address[] memory t) {
        t = new address[](3);
        t[0] = USDT;
        t[1] = XAUT0;
        t[2] = CELO;
    }

    function _hops() internal pure returns (RebalanceGuard.Hop[] memory h) {
        h = new RebalanceGuard.Hop[](4);
        h[0] = RebalanceGuard.Hop(XAUT0, USDT, 3000, POOL_XAUT0_USDT_3000);
        h[1] = RebalanceGuard.Hop(CELO, USDT, 100, POOL_CELO_USDT_100);
        h[2] = RebalanceGuard.Hop(CELO, USDC, 100, POOL_CELO_USDC_100);
        h[3] = RebalanceGuard.Hop(USDC, USDT, 100, POOL_USDC_USDT_100);
    }

    function _p1(address a, uint24 f, address b) internal pure returns (bytes memory) {
        return abi.encodePacked(a, f, b);
    }

    function _p2(address a, uint24 f1, address b, uint24 f2, address c) internal pure returns (bytes memory) {
        return abi.encodePacked(a, f1, b, f2, c);
    }

    function _deadline() internal view returns (uint256) {
        return block.timestamp + 60;
    }

    function _swap(address w, bytes memory path, uint256 amountIn) internal returns (uint256) {
        vm.prank(w);
        return guard.rebalanceSwap(path, amountIn, 0, _deadline());
    }

    // ---------- 3.1 constructor and path rules ----------

    function test_Constructor_RevertsOnPoolMismatch() public {
        RebalanceGuard.Hop[] memory h = _hops();
        h[0].pool = POOL_CELO_USDT_100; // real pool, wrong pair
        vm.expectRevert(RebalanceGuard.PoolMismatch.selector);
        new RebalanceGuard(ROUTER, FACTORY, USDT, USDC, _portfolio(), h, guardian, TWAP_WINDOW, EXTRA_BAND_BPS, MIN_NOTIONAL);

        h = _hops();
        h[0].fee = 500; // no XAUt0/USDT 500 pool: getPool returns 0
        vm.expectRevert(RebalanceGuard.PoolMismatch.selector);
        new RebalanceGuard(ROUTER, FACTORY, USDT, USDC, _portfolio(), h, guardian, TWAP_WINDOW, EXTRA_BAND_BPS, MIN_NOTIONAL);
    }

    function test_RevertsWhen_ThreeHops() public {
        bytes memory path = abi.encodePacked(USDT, uint24(100), USDC, uint24(100), CELO, uint24(100), USDT);
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, path, 1e6);
    }

    function test_RevertsWhen_SameTokenInOut() public {
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, _p2(USDT, 3000, XAUT0, 3000, USDT), 1e6);
    }

    function test_RevertsWhen_UsdcIsEndpoint() public {
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, _p1(USDT, 100, USDC), 1e6);
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, _p1(USDC, 100, CELO), 1e6);
    }

    function test_RevertsWhen_NoUsdtEndpoint() public {
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, _p2(XAUT0, 3000, USDC, 100, CELO), 1e6);
    }

    function test_RevertsWhen_MiddleNotIntermediate() public {
        // USDT -> CELO -> XAUt0: endpoints fine, but the middle token must be USDC
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, _p2(USDT, 100, CELO, 3000, XAUT0), 1e6);
    }

    function test_RevertsWhen_NonPortfolioToken() public {
        address junk = makeAddr("junk");
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, _p1(USDT, 3000, junk), 1e6);
    }

    function test_RevertsWhen_HopNotAllowed() public {
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.HopNotAllowed.selector, USDT, XAUT0, uint24(500)));
        _swap(wallet, _p1(USDT, 500, XAUT0), 1e6);
        // CELO/USDT 3000 pool exists in the factory but is not allowlisted
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.HopNotAllowed.selector, CELO, USDT, uint24(3000)));
        _swap(wallet, _p1(CELO, 3000, USDT), 1e6);
    }

    function test_RevertsWhen_BadPathLength() public {
        bytes memory p = _p1(USDT, 3000, XAUT0);
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, abi.encodePacked(p, bytes1(0)), 1e6);
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, abi.encodePacked(USDT, uint24(3000), bytes19(0)), 1e6);
        vm.expectRevert(RebalanceGuard.BadPath.selector);
        _swap(wallet, "", 1e6);
    }

    function test_RevertsWhen_Expired() public {
        vm.prank(wallet);
        vm.expectRevert(RebalanceGuard.Expired.selector);
        guard.rebalanceSwap(_p1(USDT, 3000, XAUT0), 1e6, 0, block.timestamp - 1);
    }

    function test_RevertsWhen_LimitsNotSet() public {
        vm.expectRevert(RebalanceGuard.LimitsNotSet.selector);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 1e6);
    }
}
