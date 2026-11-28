// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

// Task 2.3 spike: CELO ERC-20 duality precompile and forge-std `deal` on a Celo mainnet fork.
contract CeloForkTest is Test {
    address constant CELO = 0x471EcE3750Da237f93B8E339c536989b8978a438;
    address constant USDT = 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e;
    address constant XAUT0 = 0xaf37E8B6C9ED7f6318979f56Fc287d76c30847ff;

    address owner = makeAddr("owner");
    address spender = makeAddr("spender");
    address other = makeAddr("other");

    function test_celoApproveTransferFrom() public {
        // Fails on a plain forge fork: CELO transfer precompile is not emulated (calls succeed, balances do not move). See docs/verification-results.md.
        vm.skip(true);
        vm.deal(owner, 10 ether);
        assertEq(owner.balance, 10 ether);
        assertEq(IERC20(CELO).balanceOf(owner), 10 ether);

        vm.prank(owner);
        IERC20(CELO).approve(spender, 3 ether);
        assertEq(IERC20(CELO).allowance(owner, spender), 3 ether);

        vm.prank(spender);
        IERC20(CELO).transferFrom(owner, other, 3 ether);

        assertEq(IERC20(CELO).balanceOf(owner), 7 ether);
        assertEq(IERC20(CELO).balanceOf(other), 3 ether);
        assertEq(owner.balance, 7 ether);
        assertEq(other.balance, 3 ether);
    }

    function test_dealUsdt() public {
        deal(USDT, owner, 100e6);
        assertEq(IERC20(USDT).balanceOf(owner), 100e6);
    }

    function test_dealXaut0() public {
        deal(XAUT0, owner, 1e6);
        assertEq(IERC20(XAUT0).balanceOf(owner), 1e6);
    }
}
