// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IQuoterV2} from "@uniswap/v3-periphery/contracts/interfaces/IQuoterV2.sol";
import {IV3SwapRouter, RebalanceGuard} from "../src/RebalanceGuard.sol";

/// @dev Exposes the internal TWAP quote for tests.
contract RebalanceGuardHarness is RebalanceGuard {
    constructor(
        address router_,
        address factory,
        address usdt_,
        address intermediate_,
        address[] memory portfolioTokens,
        Hop[] memory hops,
        address guardian_,
        uint32 twapWindow_,
        uint16 extraBandBps_,
        uint256 minNotional_
    )
        RebalanceGuard(
            router_, factory, usdt_, intermediate_, portfolioTokens, hops, guardian_, twapWindow_, extraBandBps_, minNotional_
        )
    {}

    function expectedOut(bytes calldata path, uint256 amountIn) external view returns (uint256, uint256) {
        return _expectedOut(path, amountIn);
    }
}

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

    RebalanceGuardHarness guard;
    address guardian = makeAddr("guardian");
    address wallet = makeAddr("wallet");

    function setUp() public virtual {
        vm.createSelectFork(vm.envOr("CELO_RPC_URL", string("https://forno.celo.org")), FORK_BLOCK);
        guard = new RebalanceGuardHarness(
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

    /// @dev Production allowlist (R12): direct hops only.
    function _hops() internal pure returns (RebalanceGuard.Hop[] memory h) {
        h = new RebalanceGuard.Hop[](2);
        h[0] = RebalanceGuard.Hop(XAUT0, USDT, 3000, POOL_XAUT0_USDT_3000);
        h[1] = RebalanceGuard.Hop(CELO, USDT, 100, POOL_CELO_USDT_100);
    }

    /// @dev Swaps `guard` for one that also allowlists the USDC hops, to keep the 2-hop logic tested.
    function _useUsdcHops() internal {
        RebalanceGuard.Hop[] memory h = new RebalanceGuard.Hop[](4);
        h[0] = RebalanceGuard.Hop(XAUT0, USDT, 3000, POOL_XAUT0_USDT_3000);
        h[1] = RebalanceGuard.Hop(CELO, USDT, 100, POOL_CELO_USDT_100);
        h[2] = RebalanceGuard.Hop(CELO, USDC, 100, POOL_CELO_USDC_100);
        h[3] = RebalanceGuard.Hop(USDC, USDT, 100, POOL_USDC_USDT_100);
        guard = new RebalanceGuardHarness(
            ROUTER, FACTORY, USDT, USDC, _portfolio(), h, guardian, TWAP_WINDOW, EXTRA_BAND_BPS, MIN_NOTIONAL
        );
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

    function _quote(bytes memory path, uint256 amountIn) internal returns (uint256 out) {
        (out,,,) = IQuoterV2(QUOTER).quoteExactInput(path, amountIn);
    }

    /// @dev Big limits, max approvals for every portfolio token, and `usdtAmount` USDT in the wallet.
    function _ready(address w, uint256 usdtAmount) internal {
        deal(USDT, w, usdtAmount);
        vm.startPrank(w);
        guard.setLimits(1_000_000e6, 24);
        IERC20(USDT).approve(address(guard), type(uint256).max);
        IERC20(XAUT0).approve(address(guard), type(uint256).max);
        IERC20(CELO).approve(address(guard), type(uint256).max);
        vm.stopPrank();
    }

    /// @dev The guard never keeps tokens or a router allowance after a call.
    function _assertGuardClean() internal view {
        address[4] memory tokens = [USDT, XAUT0, CELO, USDC];
        for (uint256 i; i < 4; ++i) {
            assertEq(IERC20(tokens[i]).balanceOf(address(guard)), 0, "guard balance");
            assertEq(IERC20(tokens[i]).allowance(address(guard), ROUTER), 0, "router allowance");
        }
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

    function test_Constructor_RevertsOnBadConfig() public {
        address[] memory t = _portfolio();
        RebalanceGuard.Hop[] memory h = _hops();
        // factory differs from the router's factory
        vm.expectRevert(RebalanceGuard.BadConfig.selector);
        new RebalanceGuard(ROUTER, makeAddr("factory"), USDT, USDC, t, h, guardian, TWAP_WINDOW, EXTRA_BAND_BPS, MIN_NOTIONAL);
        vm.expectRevert(RebalanceGuard.BadConfig.selector);
        new RebalanceGuard(ROUTER, FACTORY, USDT, USDC, t, h, address(0), TWAP_WINDOW, EXTRA_BAND_BPS, MIN_NOTIONAL);
        vm.expectRevert(RebalanceGuard.BadConfig.selector);
        new RebalanceGuard(ROUTER, FACTORY, USDT, USDC, t, h, guardian, 0, EXTRA_BAND_BPS, MIN_NOTIONAL);
        // fee 3000: 30 * 2 + 9940 = 10000 is rejected, 9939 is the largest accepted extra band
        vm.expectRevert(RebalanceGuard.BadConfig.selector);
        new RebalanceGuard(ROUTER, FACTORY, USDT, USDC, t, h, guardian, TWAP_WINDOW, 9940, MIN_NOTIONAL);
        new RebalanceGuard(ROUTER, FACTORY, USDT, USDC, t, h, guardian, TWAP_WINDOW, 9939, MIN_NOTIONAL);
    }

    function test_RevertsWhen_ViaUsdcNotAllowlisted() public {
        // production allowlist (R12) has no USDC hops
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.HopNotAllowed.selector, USDT, USDC, uint24(100)));
        _swap(wallet, _p2(USDT, 100, USDC, 100, CELO), 1e6);
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.HopNotAllowed.selector, CELO, USDC, uint24(100)));
        _swap(wallet, _p2(CELO, 100, USDC, 100, USDT), 1e6);
    }

    function test_RevertsWhen_SecondHopNotAllowed() public {
        _useUsdcHops();
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.HopNotAllowed.selector, USDC, CELO, uint24(500)));
        _swap(wallet, _p2(USDT, 100, USDC, 500, CELO), 1e6);
    }

    function test_RevertsWhen_AmountInZero() public {
        _ready(wallet, 10e6);
        vm.expectRevert(RebalanceGuard.BelowMinNotional.selector);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 0);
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

    // ---------- 3.2 swap with pinned recipient ----------

    function test_UsdtToXaut0_OutputToCaller() public {
        _ready(wallet, 50e6);
        bytes memory path = _p1(USDT, 3000, XAUT0);
        uint256 quoted = _quote(path, 10e6);
        uint256 out = _swap(wallet, path, 10e6);
        assertEq(out, quoted);
        assertGt(out, 0);
        assertEq(IERC20(XAUT0).balanceOf(wallet), out);
        assertEq(IERC20(USDT).balanceOf(wallet), 40e6);
        _assertGuardClean();
    }

    function test_Xaut0ToUsdt() public {
        _ready(wallet, 0);
        deal(XAUT0, wallet, 10_000); // 0.01 XAUt0, about $37
        bytes memory path = _p1(XAUT0, 3000, USDT);
        uint256 quoted = _quote(path, 10_000);
        uint256 out = _swap(wallet, path, 10_000);
        assertEq(out, quoted);
        assertEq(IERC20(USDT).balanceOf(wallet), out);
        assertEq(IERC20(XAUT0).balanceOf(wallet), 0);
        _assertGuardClean();
    }

    // R11: CELO output cannot be observed via balanceOf on a forge fork (precompile not
    // emulated), so CELO-output tests assert the returned amount and the event instead.
    function test_UsdtToCelo_Direct() public {
        _ready(wallet, 10e6);
        bytes memory path = _p1(USDT, 100, CELO);
        uint256 quoted = _quote(path, 10e6);
        vm.expectEmit(true, false, false, true, address(guard));
        emit RebalanceGuard.RebalanceSwap(wallet, USDT, CELO, 10e6, quoted, 10e6);
        uint256 out = _swap(wallet, path, 10e6);
        assertEq(out, quoted);
        assertGt(out, 100 ether);
        assertEq(IERC20(USDT).balanceOf(wallet), 0);
        _assertGuardClean();
    }

    function test_UsdtToCelo_ViaUsdc() public {
        _useUsdcHops();
        _ready(wallet, 10e6);
        bytes memory path = _p2(USDT, 100, USDC, 100, CELO);
        uint256 quoted = _quote(path, 10e6);
        vm.expectEmit(true, false, false, true, address(guard));
        emit RebalanceGuard.RebalanceSwap(wallet, USDT, CELO, 10e6, quoted, 10e6);
        uint256 out = _swap(wallet, path, 10e6);
        assertEq(out, quoted);
        assertEq(IERC20(USDT).balanceOf(wallet), 0);
        _assertGuardClean();
        assertEq(IERC20(USDC).balanceOf(ROUTER), 0, "router keeps no intermediate");
    }

    function test_CeloToUsdt_Direct() public {
        vm.skip(true); // CELO precompile not emulated by forge; covered by live check 3.6 Step 4
        _ready(wallet, 0);
        vm.deal(wallet, 200 ether);
        bytes memory path = _p1(CELO, 100, USDT);
        uint256 quoted = _quote(path, 200 ether);
        uint256 out = _swap(wallet, path, 200 ether);
        assertEq(out, quoted);
        assertEq(IERC20(USDT).balanceOf(wallet), out);
        assertEq(IERC20(CELO).balanceOf(wallet), 0);
        _assertGuardClean();
    }

    function test_CeloToUsdt_ViaUsdc() public {
        vm.skip(true); // CELO precompile not emulated by forge; covered by live check 3.6 Step 4
        _useUsdcHops();
        _ready(wallet, 0);
        vm.deal(wallet, 200 ether);
        bytes memory path = _p2(CELO, 100, USDC, 100, USDT);
        uint256 quoted = _quote(path, 200 ether);
        uint256 out = _swap(wallet, path, 200 ether);
        assertEq(out, quoted);
        assertEq(IERC20(USDT).balanceOf(wallet), out);
        assertEq(IERC20(CELO).balanceOf(wallet), 0);
        _assertGuardClean();
    }

    function test_RevertsWhen_MinOutNotMet() public {
        _ready(wallet, 10e6);
        bytes memory path = _p1(USDT, 3000, XAUT0);
        uint256 quoted = _quote(path, 10e6);
        vm.prank(wallet);
        vm.expectRevert(bytes("Too little received"));
        guard.rebalanceSwap(path, 10e6, quoted + 1, _deadline());
    }

    function test_RevertsWhen_BelowMinNotional() public {
        _ready(wallet, 10e6);
        vm.expectRevert(RebalanceGuard.BelowMinNotional.selector);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 999_999);
        // sell side: notional is the USDT received (100 XAUt0 units is about $0.37)
        deal(XAUT0, wallet, 100);
        vm.expectRevert(RebalanceGuard.BelowMinNotional.selector);
        _swap(wallet, _p1(XAUT0, 3000, USDT), 100);
    }

    function test_EmitsRebalanceSwap_WithNotional() public {
        _ready(wallet, 0);
        deal(XAUT0, wallet, 10_000);
        bytes memory path = _p1(XAUT0, 3000, USDT);
        uint256 quoted = _quote(path, 10_000);
        vm.expectEmit(true, false, false, true, address(guard));
        emit RebalanceGuard.RebalanceSwap(wallet, XAUT0, USDT, 10_000, quoted, quoted); // sell: notional = out
        _swap(wallet, path, 10_000);
    }

    function test_SweepsStrayTokenInToCaller() public {
        _ready(wallet, 10e6);
        deal(USDT, address(guard), 3e6); // stray donation
        uint256 out = _swap(wallet, _p1(USDT, 3000, XAUT0), 10e6);
        assertGt(out, 0);
        assertEq(IERC20(USDT).balanceOf(wallet), 3e6);
        _assertGuardClean();
    }

    function test_CannotSpendAnotherWalletsFunds() public {
        _ready(wallet, 10e6);
        address attacker = makeAddr("attacker");
        vm.prank(attacker);
        guard.setLimits(1_000_000e6, 24);
        // the guard only pulls from msg.sender: the attacker has nothing, so the pull fails
        vm.prank(attacker);
        vm.expectRevert(bytes("ERC20: transfer amount exceeds balance"));
        guard.rebalanceSwap(_p1(USDT, 3000, XAUT0), 10e6, 0, _deadline());
        assertEq(IERC20(USDT).balanceOf(wallet), 10e6);
    }

    // ---------- 3.3 fee-aware TWAP band ----------

    /// @dev TWAP expectedOut is within the path's fees + 10 bps of the QuoterV2 quote
    /// (catches token-order and 6/18-decimal mistakes, which would be off by orders of magnitude).
    function _checkExpected(bytes memory path, uint256 amountIn, uint256 wantFeeBps) internal {
        (uint256 expected, uint256 feeBps) = guard.expectedOut(path, amountIn);
        assertEq(feeBps, wantFeeBps, "fee bps");
        uint256 quoted = _quote(path, amountIn);
        assertApproxEqRel(quoted, expected, (feeBps + 10) * 1e14, "expectedOut vs quoter");
    }

    function test_ExpectedOut_UsdtToXaut0() public {
        _checkExpected(_p1(USDT, 3000, XAUT0), 10e6, 30);
    }

    function test_ExpectedOut_Xaut0ToUsdt() public {
        _checkExpected(_p1(XAUT0, 3000, USDT), 10_000, 30);
    }

    function test_ExpectedOut_UsdtToCelo_Direct() public {
        _checkExpected(_p1(USDT, 100, CELO), 10e6, 1);
    }

    function test_ExpectedOut_CeloToUsdt_Direct() public {
        _checkExpected(_p1(CELO, 100, USDT), 150 ether, 1);
    }

    function test_ExpectedOut_UsdtToCelo_ViaUsdc() public {
        _useUsdcHops();
        // $1: the CELO/USDC pool is only ~$5k deep, so $10 already costs ~20 bps of impact
        _checkExpected(_p2(USDT, 100, USDC, 100, CELO), 1e6, 2);
    }

    function test_ExpectedOut_CeloToUsdt_ViaUsdc() public {
        _useUsdcHops();
        _checkExpected(_p2(CELO, 100, USDC, 100, USDT), 20 ether, 2);
    }

    /// @dev Someone swaps `usdtIn` USDT along `path` straight on the router (not through the guard).
    function _push(bytes memory path, uint256 usdtIn) internal {
        address whale = makeAddr("whale");
        deal(USDT, whale, usdtIn);
        vm.startPrank(whale);
        IERC20(USDT).approve(ROUTER, usdtIn);
        IV3SwapRouter(ROUTER).exactInput(
            IV3SwapRouter.ExactInputParams({
                path: path, recipient: whale, amountIn: usdtIn, amountOutMinimum: 0
            })
        );
        vm.stopPrank();
    }

    function test_RevertsWhen_SpotPushedBeyondBand() public {
        _ready(wallet, 10e6);
        bytes memory path = _p1(USDT, 3000, XAUT0);
        (uint256 expectedBefore,) = guard.expectedOut(path, 10e6);
        _push(path, 20_000e6);
        (uint256 expectedAfter,) = guard.expectedOut(path, 10e6);
        assertEq(expectedAfter, expectedBefore, "same-block push does not move the TWAP");
        assertLt(_quote(path, 10e6) * 10000, expectedBefore * (10000 - 30 - 75), "push left spot beyond band");
        vm.expectPartialRevert(RebalanceGuard.PriceDeviation.selector);
        _swap(wallet, path, 10e6);
    }

    function test_RevertsWhen_CeloSpotPushedBeyondBand() public {
        _ready(wallet, 10e6);
        bytes memory path = _p1(USDT, 100, CELO);
        (uint256 expectedBefore,) = guard.expectedOut(path, 10e6);
        _push(path, 20_000e6);
        (uint256 expectedAfter,) = guard.expectedOut(path, 10e6);
        assertEq(expectedAfter, expectedBefore, "same-block push does not move the TWAP");
        assertLt(_quote(path, 10e6) * 10000, expectedBefore * (10000 - 1 - 75), "push left spot beyond band");
        vm.expectPartialRevert(RebalanceGuard.PriceDeviation.selector);
        _swap(wallet, path, 10e6);
    }

    function test_AllowsTradeWithinBand() public {
        _ready(wallet, 10e6);
        bytes memory path = _p1(USDT, 3000, XAUT0);
        uint256 quoteBefore = _quote(path, 10e6);
        _push(path, 200e6);
        uint256 quoteAfter = _quote(path, 10e6);
        assertLt(quoteAfter, quoteBefore, "spot moved");
        uint256 out = _swap(wallet, path, 10e6);
        assertEq(out, quoteAfter);
    }

    /// @dev The literal "cardinality-1 pool" case, using a separate guard whose only hop is the
    /// real CELO/USDT fee-3000 pool (cardinality 1, last observation ~13.5 h old at FORK_BLOCK; dust
    /// liquidity, hence a 99% extra band). The guard's swap writes a new observation at
    /// block.timestamp, after which observe([1800, 0]) reverts OLD; the guard swap succeeding
    /// as the first swap in the block proves expectedOut is computed before the swap.
    function test_ExpectedOutComputedBeforeSwap() public {
        address pool = 0x1219b06380157f0eA0468F4f714D66e7F89D6956;
        RebalanceGuard.Hop[] memory h = new RebalanceGuard.Hop[](1);
        h[0] = RebalanceGuard.Hop(CELO, USDT, 3000, pool);
        RebalanceGuardHarness g =
            new RebalanceGuardHarness(ROUTER, FACTORY, USDT, USDC, _portfolio(), h, guardian, TWAP_WINDOW, 9900, MIN_NOTIONAL);
        vm.roll(block.number + 1);
        vm.warp(block.timestamp + 1);

        (,,, uint16 cardinality,,,) = IUniswapV3PoolState(pool).slot0();
        assertEq(cardinality, 1);
        bytes memory path = _p1(USDT, 3000, CELO);
        (uint256 expected,) = g.expectedOut(path, 1e6);
        assertGt(expected, 0);

        deal(USDT, wallet, 1e6);
        vm.startPrank(wallet);
        g.setLimits(1_000_000e6, 24);
        IERC20(USDT).approve(address(g), 1e6);
        uint256 out = g.rebalanceSwap(path, 1e6, 0, _deadline());
        vm.stopPrank();
        assertGt(out, 0);

        vm.expectRevert(bytes("OLD")); // computing the TWAP after the swap would have failed
        g.expectedOut(path, 1e6);
    }

    // ---------- 3.4 per-wallet limits ----------

    struct L {
        uint256 max;
        uint16 swaps;
        uint256 used;
        uint16 today;
        uint256 pMax;
        uint16 pSwaps;
        uint64 pAt;
    }

    function _limits(address w) internal view returns (L memory l) {
        (l.max, l.swaps, l.used, l.today, l.pMax, l.pSwaps, l.pAt) = guard.limitsOf(w);
    }

    function _set(address w, uint256 max, uint16 swaps) internal {
        vm.prank(w);
        guard.setLimits(max, swaps);
    }

    function test_FirstSetLimits_Immediate() public {
        vm.expectEmit(true, false, false, true, address(guard));
        emit RebalanceGuard.LimitsSet(wallet, 5e6, 24, uint64(block.timestamp));
        _set(wallet, 5e6, 24);
        L memory l = _limits(wallet);
        assertEq(l.max, 5e6);
        assertEq(l.swaps, 24);
        assertEq(l.pMax, 0);
        assertEq(l.pSwaps, 0);
        assertEq(l.pAt, 0);
        // usable right away
        deal(USDT, wallet, 5e6);
        vm.prank(wallet);
        IERC20(USDT).approve(address(guard), 5e6);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 5e6);
        assertEq(_limits(wallet).used, 5e6);
        assertEq(_limits(wallet).today, 1);
    }

    function test_DecreaseLimits_Immediate() public {
        _set(wallet, 10e6, 24);
        vm.expectEmit(true, false, false, true, address(guard));
        emit RebalanceGuard.LimitsSet(wallet, 5e6, 10, uint64(block.timestamp));
        _set(wallet, 5e6, 10);
        L memory l = _limits(wallet);
        assertEq(l.max, 5e6);
        assertEq(l.swaps, 10);
        assertEq(l.pAt, 0);
    }

    function test_IncreaseLimits_DelayedOneDay() public {
        _ready(wallet, 20e6);
        _set(wallet, 5e6, 24);
        uint256 t0 = block.timestamp;
        vm.expectEmit(true, false, false, true, address(guard));
        emit RebalanceGuard.LimitsSet(wallet, 20e6, 30, uint64(t0 + 86400));
        _set(wallet, 20e6, 30);
        L memory l = _limits(wallet);
        assertEq(l.max, 5e6);
        assertEq(l.swaps, 24);
        assertEq(l.pMax, 20e6);
        assertEq(l.pSwaps, 30);
        assertEq(l.pAt, t0 + 86400);

        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.DailyNotionalExceeded.selector, 0, 5e6));
        _swap(wallet, _p1(USDT, 3000, XAUT0), 6e6);

        vm.warp(t0 + 86399);
        assertEq(_limits(wallet).max, 5e6);
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.DailyNotionalExceeded.selector, 0, 5e6));
        _swap(wallet, _p1(USDT, 3000, XAUT0), 6e6);

        vm.warp(t0 + 86400);
        l = _limits(wallet);
        assertEq(l.max, 20e6);
        assertEq(l.swaps, 30);
        assertEq(l.pAt, 0);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 6e6);
        assertEq(_limits(wallet).used, 6e6);
    }

    function test_MixedLimits_DecreaseNowIncreaseLater() public {
        _set(wallet, 10e6, 10);
        _set(wallet, 4e6, 20); // notional down (now), swaps up (in 24 h)
        L memory l = _limits(wallet);
        assertEq(l.max, 4e6);
        assertEq(l.swaps, 10);
        assertEq(l.pMax, 4e6);
        assertEq(l.pSwaps, 20);
        assertEq(l.pAt, block.timestamp + 86400);
        vm.warp(block.timestamp + 86400);
        l = _limits(wallet);
        assertEq(l.max, 4e6);
        assertEq(l.swaps, 20);
    }

    function test_DecreaseCancelsPendingIncrease() public {
        _set(wallet, 5e6, 24);
        _set(wallet, 50e6, 24);
        _set(wallet, 5e6, 24); // back to current: pending dropped
        vm.warp(block.timestamp + 2 days);
        L memory l = _limits(wallet);
        assertEq(l.max, 5e6);
        assertEq(l.pAt, 0);
    }

    function test_RevertsWhen_DailyNotionalExceeded() public {
        _ready(wallet, 10e6);
        _set(wallet, 5e6, 24);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 3e6);
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.DailyNotionalExceeded.selector, 3e6, 5e6));
        _swap(wallet, _p1(USDT, 3000, XAUT0), 3e6);
        // sells count their USDT output: ~$2.9 of XAUt0 pushes 3 + 2.9 over 5
        uint256 xaut = IERC20(XAUT0).balanceOf(wallet);
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.DailyNotionalExceeded.selector, 3e6, 5e6));
        _swap(wallet, _p1(XAUT0, 3000, USDT), xaut);
    }

    function test_RevertsWhen_DailySwapsExceeded() public {
        _ready(wallet, 25e6);
        for (uint256 i; i < 24; ++i) {
            _swap(wallet, _p1(USDT, 3000, XAUT0), 1e6);
        }
        assertEq(_limits(wallet).today, 24);
        vm.expectRevert(RebalanceGuard.DailySwapsExceeded.selector);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 1e6);
    }

    function test_CountersResetNextDay() public {
        _ready(wallet, 10e6);
        _set(wallet, 5e6, 24);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 5e6); // exactly the cap is allowed
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.DailyNotionalExceeded.selector, 5e6, 5e6));
        _swap(wallet, _p1(USDT, 3000, XAUT0), 1e6);

        vm.warp((block.timestamp / 1 days + 1) * 1 days);
        L memory l = _limits(wallet);
        assertEq(l.used, 0);
        assertEq(l.today, 0);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 5e6);
        assertEq(_limits(wallet).used, 5e6);
    }

    function test_TwoSwapsSameBlockAllowed() public {
        _ready(wallet, 10e6);
        uint256 out = _swap(wallet, _p1(USDT, 3000, XAUT0), 10e6);
        _swap(wallet, _p1(XAUT0, 3000, USDT), out);
        assertEq(_limits(wallet).today, 2);
        _assertGuardClean();
    }

    function test_LimitsArePerWallet() public {
        address other = makeAddr("other");
        _ready(wallet, 5e6);
        _ready(other, 5e6);
        _set(wallet, 5e6, 24);
        _set(other, 5e6, 24);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 5e6);
        assertEq(_limits(wallet).used, 5e6);
        assertEq(_limits(other).used, 0);
        _swap(other, _p1(USDT, 3000, XAUT0), 5e6);
        assertEq(_limits(other).used, 5e6);

        address fresh = makeAddr("fresh");
        deal(USDT, fresh, 5e6);
        vm.prank(fresh);
        IERC20(USDT).approve(address(guard), 5e6);
        vm.expectRevert(RebalanceGuard.LimitsNotSet.selector);
        _swap(fresh, _p1(USDT, 3000, XAUT0), 5e6);
    }

    // ---------- 3.5 guardian pause ----------

    function test_GuardianCanPauseAndUnpause() public {
        _ready(wallet, 10e6);
        vm.expectEmit(false, false, false, true, address(guard));
        emit RebalanceGuard.PauseSet(true);
        vm.prank(guardian);
        guard.pause();
        assertTrue(guard.paused());
        vm.expectEmit(false, false, false, true, address(guard));
        emit RebalanceGuard.PauseSet(false);
        vm.prank(guardian);
        guard.unpause();
        assertFalse(guard.paused());
        assertGt(_swap(wallet, _p1(USDT, 3000, XAUT0), 10e6), 0);
    }

    function test_RevertsWhen_Paused() public {
        _ready(wallet, 10e6);
        vm.prank(guardian);
        guard.pause();
        vm.expectRevert(RebalanceGuard.Paused.selector);
        _swap(wallet, _p1(USDT, 3000, XAUT0), 10e6);
        // owners can still tighten their limits while paused
        _set(wallet, 1e6, 1);
        assertEq(_limits(wallet).max, 1e6);
    }

    function test_NonGuardianCannotPause() public {
        vm.prank(wallet);
        vm.expectRevert(RebalanceGuard.NotGuardian.selector);
        guard.pause();
        vm.prank(guardian);
        guard.pause();
        vm.prank(wallet);
        vm.expectRevert(RebalanceGuard.NotGuardian.selector);
        guard.unpause();
        assertTrue(guard.paused());
    }

    function test_GuardianHasNoOtherPowers() public {
        _ready(wallet, 10e6);
        _set(wallet, 5e6, 24);
        // setLimits from the guardian only touches the guardian's own entry
        _set(guardian, 1_000_000e6, 24);
        assertEq(_limits(wallet).max, 5e6);
        assertEq(_limits(wallet).swaps, 24);
        assertEq(_limits(guardian).max, 1_000_000e6);
        // rebalanceSwap from the guardian pulls from the guardian (empty), never from the wallet
        vm.prank(guardian);
        vm.expectRevert(bytes("ERC20: transfer amount exceeds balance"));
        guard.rebalanceSwap(_p1(USDT, 3000, XAUT0), 10e6, 0, _deadline());
        assertEq(IERC20(USDT).balanceOf(wallet), 10e6);
        assertEq(_limits(wallet).used, 0);
    }
}

interface IUniswapV3PoolState {
    function slot0() external view returns (uint160, int24, uint16, uint16, uint16, uint8, bool);
}
