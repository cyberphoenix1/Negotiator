// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title MockUSD
 * @notice Test ERC-20 token for BidPilot escrow on Tachi Signet.
 *         TEST TOKEN ONLY — NOT REAL BTC OR REAL USD.
 *         6 decimals so 1 USD cent = 10,000 smallest units.
 */
contract MockUSD {
    string public constant name = "BidPilot MockUSD (Test Token, Not Real BTC)";
    string public constant symbol = "mUSD";
    uint8 public constant decimals = 6;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    /**
     * @notice Public test faucet/mint for demo accounts (test token, not real BTC).
     */
    function faucetMint(address to, uint256 amount) external {
        require(to != address(0), "MockUSD: zero address");
        require(amount > 0, "MockUSD: zero amount");
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        return _transfer(msg.sender, to, amount);
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "MockUSD: insufficient allowance");
        if (allowed != type(uint256).max) {
            allowance[from][msg.sender] = allowed - amount;
        }
        return _transfer(from, to, amount);
    }

    function _transfer(address from, address to, uint256 amount) internal returns (bool) {
        require(to != address(0), "MockUSD: zero recipient");
        require(balanceOf[from] >= amount, "MockUSD: insufficient balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
        return true;
    }
}
