// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IQuoterV2} from "@uniswap/v3-periphery/contracts/interfaces/IQuoterV2.sol";
import {IUniswapV3Factory} from "@uniswap/v3-core/contracts/interfaces/IUniswapV3Factory.sol";
import {RebalanceGuard} from "../src/RebalanceGuard.sol";
import {GuardV2Config as C} from "../script/GuardV2Config.sol";

/// @notice Guard v2 (USDT / XAUt0 / WBTC / WETH, CELO sell-only) built from the exact deploy configuration.
/// CELO paths are checked live: forge cannot move CELO on a fork.
contract RebalanceGuardV2Test is Test {
    address constant QUOTER = 0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8;

    RebalanceGuard guard;
    address guardian = makeAddr("guardian");
    address wallet = makeAddr("wallet");

    function setUp() public {
        // The WBTC/WETH pools are recent: fork the latest block.
        vm.createSelectFork(vm.envOr("CELO_RPC_URL", string("https://forno.celo.org")));
        guard = new RebalanceGuard(
            C.ROUTER, C.FACTORY, C.USDT, C.USDC, C.portfolio(), C.hops(), guardian, C.TWAP_WINDOW, C.EXTRA_BAND_BPS, C.MIN_NOTIONAL
        );
    }

    function _ready(uint256 usdtAmount) internal {
        deal(C.USDT, wallet, usdtAmount);
        vm.startPrank(wallet);
        guard.setLimits(1_000_000e6, 24);
        address[] memory t = C.portfolio();
        for (uint256 i; i < t.length; ++i) {
            IERC20(t[i]).approve(address(guard), type(uint256).max);
        }
        vm.stopPrank();
    }

    function _swap(bytes memory path, uint256 amountIn) internal returns (uint256) {
        vm.prank(wallet);
        return guard.rebalanceSwap(path, amountIn, 0, block.timestamp + 60);
    }

    function _quote(bytes memory path, uint256 amountIn) internal returns (uint256 out) {
        (out,,,) = IQuoterV2(QUOTER).quoteExactInput(path, amountIn);
    }

    function _assertGuardClean() internal view {
        address[5] memory t = [C.USDT, C.XAUT0, C.WBTC, C.WETH, C.USDC];
        for (uint256 i; i < 5; ++i) {
            assertEq(IERC20(t[i]).balanceOf(address(guard)), 0, "guard balance");
            assertEq(IERC20(t[i]).allowance(address(guard), C.ROUTER), 0, "router allowance");
        }
    }

    function _buyThenSell(address token, uint24 fee) internal {
        _ready(50e6);
        bytes memory buy = abi.encodePacked(C.USDT, fee, token);
        uint256 quoted = _quote(buy, 10e6);
        uint256 got = _swap(buy, 10e6);
        assertEq(got, quoted);
        assertGt(got, 0);
        assertEq(IERC20(token).balanceOf(wallet), got, "output to caller");
        assertEq(IERC20(C.USDT).balanceOf(wallet), 40e6);
        _assertGuardClean();

        bytes memory sell = abi.encodePacked(token, fee, C.USDT);
        uint256 back = _swap(sell, got);
        assertGt(back, 9e6, "sold back near the TWAP");
        assertEq(IERC20(token).balanceOf(wallet), 0);
        assertEq(IERC20(C.USDT).balanceOf(wallet), 40e6 + back);
        _assertGuardClean();
    }

    function test_UsdtToWbtcAndBack_OutputToCaller() public {
        _buyThenSell(C.WBTC, 3000);
    }

    function test_UsdtToWethAndBack_OutputToCaller() public {
        _buyThenSell(C.WETH, 100);
    }

    function test_UsdtToXaut0_StillAllowed() public {
        _ready(50e6);
        assertGt(_swap(abi.encodePacked(C.USDT, uint24(3000), C.XAUT0), 10e6), 0);
    }

    function test_RevertsWhen_WethUsdt3000NotAllowed() public {
        _ready(50e6);
        vm.expectRevert(abi.encodeWithSelector(RebalanceGuard.HopNotAllowed.selector, C.USDT, C.WETH, uint24(3000)));
        _swap(abi.encodePacked(C.USDT, uint24(3000), C.WETH), 10e6);
    }

    function test_Constructor_AcceptsV2Config() public view {
        RebalanceGuard.Hop[] memory h = C.hops();
        assertEq(h.length, 4);
        for (uint256 i; i < h.length; ++i) {
            assertEq(IUniswapV3Factory(C.FACTORY).getPool(h[i].tokenA, h[i].tokenB, h[i].fee), h[i].pool);
        }
        address[] memory t = C.portfolio();
        assertEq(t.length, 5);
        for (uint256 i; i < t.length; ++i) {
            assertTrue(guard.isPortfolioToken(t[i]));
        }
    }
}
