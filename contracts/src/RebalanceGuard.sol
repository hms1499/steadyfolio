// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IUniswapV3Factory} from "@uniswap/v3-core/contracts/interfaces/IUniswapV3Factory.sol";

/// @title RebalanceGuard
/// @notice Immutable, non-custodial swap guard. A wallet swaps its own portfolio assets through
/// allowlisted Uniswap V3 hops; the output always goes back to the calling wallet.
contract RebalanceGuard {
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
        returns (uint256 amountOut)
    {
        if (block.timestamp > deadline) revert Expired();
        _checkPath(path);
        if (!_limits[msg.sender].set) revert LimitsNotSet();
        amountIn;
        minOut;
        amountOut;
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

    function _hopKey(address a, address b, uint24 fee) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b, fee)) : keccak256(abi.encode(b, a, fee));
    }
}
