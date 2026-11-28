// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IUniswapV3Factory} from "@uniswap/v3-core/contracts/interfaces/IUniswapV3Factory.sol";
import {OracleLibrary} from "@uniswap/v3-periphery/contracts/libraries/OracleLibrary.sol";

/// @dev SwapRouter02 (no deadline field, unlike the original SwapRouter).
interface IV3SwapRouter {
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);
}

/// @title RebalanceGuard
/// @notice Immutable, non-custodial swap guard. A wallet swaps its own portfolio assets through
/// allowlisted Uniswap V3 hops; the output always goes back to the calling wallet.
contract RebalanceGuard is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Hop {
        address tokenA;
        address tokenB;
        uint24 fee;
        address pool;
    }

    struct Limits {
        uint256 maxNotional;
        uint256 pendingMaxNotional;
        uint256 usedNotional;
        uint64 pendingEffectiveAt;
        uint64 day;
        uint16 maxSwaps;
        uint16 pendingMaxSwaps;
        uint16 swapsToday;
        bool set;
    }

    event RebalanceSwap(
        address indexed wallet, address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOut, uint256 notionalUsdt
    );
    event LimitsSet(address indexed wallet, uint256 maxNotionalPerDay, uint16 maxSwapsPerDay, uint64 effectiveAt);

    error BadPath();
    error HopNotAllowed(address a, address b, uint24 fee);
    error Expired();
    error BelowMinNotional();
    error PriceDeviation(uint256 expectedOut, uint256 actualOut);
    error LimitsNotSet();
    error DailyNotionalExceeded(uint256 used, uint256 max);
    error DailySwapsExceeded();
    error Paused();
    error NotGuardian();
    error PoolMismatch();

    address public immutable router;
    address public immutable usdt;
    address public immutable intermediate;
    address public immutable guardian;
    uint32 public immutable twapWindow;
    uint16 public immutable extraBandBps;
    uint256 public immutable minNotional;

    mapping(address => bool) public isPortfolioToken;
    /// @dev keccak256(sorted tokens, fee) => pool
    mapping(bytes32 => address) internal _hopPool;
    mapping(address => Limits) internal _limits;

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
    ) {
        router = router_;
        usdt = usdt_;
        intermediate = intermediate_;
        guardian = guardian_;
        twapWindow = twapWindow_;
        extraBandBps = extraBandBps_;
        minNotional = minNotional_;
        for (uint256 i; i < portfolioTokens.length; ++i) {
            isPortfolioToken[portfolioTokens[i]] = true;
        }
        for (uint256 i; i < hops.length; ++i) {
            Hop memory h = hops[i];
            if (h.pool == address(0) || IUniswapV3Factory(factory).getPool(h.tokenA, h.tokenB, h.fee) != h.pool) {
                revert PoolMismatch();
            }
            _hopPool[_hopKey(h.tokenA, h.tokenB, h.fee)] = h.pool;
        }
    }

    function rebalanceSwap(bytes calldata path, uint256 amountIn, uint256 minOut, uint256 deadline)
        external
        nonReentrant
        returns (uint256 amountOut)
    {
        if (block.timestamp > deadline) revert Expired();
        (address tokenIn, address tokenOut) = _checkPath(path);
        if (!_limits[msg.sender].set) revert LimitsNotSet();
        // Before the swap: the guard's own swap must not feed the oracle it is checked against.
        (uint256 expectedOut, uint256 feeBps) = _expectedOut(path, amountIn);

        IERC20 tIn = IERC20(tokenIn);
        tIn.safeTransferFrom(msg.sender, address(this), amountIn);
        tIn.forceApprove(router, amountIn);
        amountOut = IV3SwapRouter(router).exactInput(
            IV3SwapRouter.ExactInputParams({path: path, recipient: msg.sender, amountIn: amountIn, amountOutMinimum: minOut})
        );
        tIn.forceApprove(router, 0);
        // A partial fill (pool hit its price limit) or a stray donation must not stay here.
        uint256 left = tIn.balanceOf(address(this));
        if (left != 0) tIn.safeTransfer(msg.sender, left);

        if (amountOut * 10000 < expectedOut * (10000 - feeBps - extraBandBps)) {
            revert PriceDeviation(expectedOut, amountOut);
        }
        uint256 notional = tokenIn == usdt ? amountIn : amountOut;
        if (notional < minNotional) revert BelowMinNotional();
        emit RebalanceSwap(msg.sender, tokenIn, tokenOut, amountIn, amountOut, notional);
    }

    function setLimits(uint256 maxNotionalPerDay, uint16 maxSwapsPerDay) external {
        Limits storage l = _limits[msg.sender];
        l.set = true;
        l.maxNotional = maxNotionalPerDay;
        l.maxSwaps = maxSwapsPerDay;
    }

    // ---------- internals ----------

    /// @dev Path = tokenIn | fee | [USDC | fee |] tokenOut, 1 or 2 hops (43 or 66 bytes).
    function _checkPath(bytes calldata path) internal view returns (address tokenIn, address tokenOut) {
        uint256 len = path.length;
        if (len != 43 && len != 66) revert BadPath();
        tokenIn = address(bytes20(path[:20]));
        tokenOut = address(bytes20(path[len - 20:]));
        if (
            tokenIn == tokenOut || !isPortfolioToken[tokenIn] || !isPortfolioToken[tokenOut]
                || (tokenIn != usdt && tokenOut != usdt)
        ) revert BadPath();
        if (len == 66 && address(bytes20(path[23:43])) != intermediate) revert BadPath();
        for (uint256 i; i < len - 20; i += 23) {
            _hop(path, i);
        }
    }

    /// @dev Returns the hop starting at byte offset `o`, reverting if it is not allowlisted.
    function _hop(bytes calldata path, uint256 o) internal view returns (address a, address b, uint24 fee, address pool) {
        a = address(bytes20(path[o:o + 20]));
        fee = uint24(bytes3(path[o + 20:o + 23]));
        b = address(bytes20(path[o + 23:o + 43]));
        pool = _hopPool[_hopKey(a, b, fee)];
        if (pool == address(0)) revert HopNotAllowed(a, b, fee);
    }

    /// @dev Chains each hop's `twapWindow` TWAP quote (no fees, no impact); `feeBps` = sum of hop fees in bps.
    function _expectedOut(bytes calldata path, uint256 amountIn)
        internal
        view
        returns (uint256 expectedOut, uint256 feeBps)
    {
        expectedOut = amountIn;
        for (uint256 o; o < path.length - 20; o += 23) {
            (address a, address b, uint24 fee, address pool) = _hop(path, o);
            (int24 tick,) = OracleLibrary.consult(pool, twapWindow);
            expectedOut = OracleLibrary.getQuoteAtTick(tick, SafeCast.toUint128(expectedOut), a, b);
            feeBps += fee / 100;
        }
    }

    function _hopKey(address a, address b, uint24 fee) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b, fee)) : keccak256(abi.encode(b, a, fee));
    }
}
