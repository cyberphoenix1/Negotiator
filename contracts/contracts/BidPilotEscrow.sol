// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/**
 * @title BidPilotEscrow
 * @notice On-chain procurement escrow for BidPilot on Tachi (Bitcoin Signet EVM).
 *         Enforces spending caps, agreement hash anchoring, and deterministic settlement splits.
 *         Does NOT custody native BTC; settles in the configured ERC-20 token (e.g. MockUSD test token).
 */
contract BidPilotEscrow {
    enum DealState {
        NONE,
        FUNDED,
        AGREED,
        SUBMITTED,
        APPROVED,
        SETTLED,
        DISPUTED,
        CANCELLED
    }

    struct Deal {
        address client;
        address freelancer;
        uint256 budget;
        uint256 price;
        uint16 commissionBps;
        uint64 submittedAt;
        uint64 reviewWindowSeconds;
        bytes32 agreementHash;
        bytes32 deliveryHash;
        DealState state;
    }

    IERC20 public immutable token;
    address public immutable owner;
    address public agent;
    address public arbiter;

    mapping(bytes32 => Deal) public deals;

    event Funded(
        bytes32 indexed dealId,
        address indexed client,
        uint256 budget,
        uint16 commissionBps
    );
    event AgreementBound(
        bytes32 indexed dealId,
        address indexed freelancer,
        uint256 price,
        bytes32 agreementHash
    );
    event Submitted(
        bytes32 indexed dealId,
        bytes32 agreementHash,
        bytes32 deliveryHash
    );
    event Approved(
        bytes32 indexed dealId,
        bytes32 agreementHash,
        address indexed approver
    );
    event Settled(
        bytes32 indexed dealId,
        bytes32 agreementHash,
        uint256 freelancerPayout,
        uint256 agentCommission,
        uint256 clientRefund
    );
    event Disputed(
        bytes32 indexed dealId,
        bytes32 agreementHash,
        address indexed raisedBy
    );
    event Resolved(
        bytes32 indexed dealId,
        bytes32 agreementHash,
        uint256 toFreelancer,
        uint256 toClient
    );
    event Cancelled(
        bytes32 indexed dealId,
        bytes32 agreementHash,
        address indexed client,
        uint256 refundedAmount
    );
    event PolicyViolation(
        bytes32 indexed dealId,
        address indexed caller,
        string reason
    );

    constructor(address _token, address _agent, address _arbiter) {
        require(_token != address(0), "Escrow: zero token");
        require(_agent != address(0), "Escrow: zero agent");
        require(_arbiter != address(0), "Escrow: zero arbiter");
        token = IERC20(_token);
        owner = msg.sender;
        agent = _agent;
        arbiter = _arbiter;
    }

    /**
     * @notice Client funds escrow with max budget and fixed commission basis points.
     */
    function fund(
        bytes32 dealId,
        uint256 budget,
        uint16 commissionBps,
        uint64 reviewWindowSeconds
    ) external {
        require(dealId != bytes32(0), "Escrow: zero dealId");
        require(deals[dealId].state == DealState.NONE, "Escrow: deal already exists");
        require(budget > 0, "Escrow: zero budget");
        require(commissionBps <= 10000, "Escrow: invalid commissionBps");

        require(
            token.transferFrom(msg.sender, address(this), budget),
            "Escrow: transferFrom failed"
        );

        deals[dealId] = Deal({
            client: msg.sender,
            freelancer: address(0),
            budget: budget,
            price: 0,
            commissionBps: commissionBps,
            submittedAt: 0,
            reviewWindowSeconds: reviewWindowSeconds,
            agreementHash: bytes32(0),
            deliveryHash: bytes32(0),
            state: DealState.FUNDED
        });

        emit Funded(dealId, msg.sender, budget, commissionBps);
    }

    /**
     * @notice Agent binds the negotiated agreement hash and price.
     *         For policy violations (non-agent, wrong state, price > budget, zero price/hash),
     *         does NOT revert: returns false and emits PolicyViolation for on-chain auditability.
     */
    function bindAgreement(
        bytes32 dealId,
        address freelancer,
        uint256 price,
        bytes32 agreementHash
    ) external returns (bool) {
        Deal storage d = deals[dealId];

        if (msg.sender != agent) {
            emit PolicyViolation(dealId, msg.sender, "Caller is not agent");
            return false;
        }
        if (d.state != DealState.FUNDED) {
            emit PolicyViolation(dealId, msg.sender, "Deal not in FUNDED state");
            return false;
        }
        if (freelancer == address(0) || agreementHash == bytes32(0)) {
            emit PolicyViolation(dealId, msg.sender, "Invalid freelancer or agreementHash");
            return false;
        }
        if (price == 0 || price > d.budget) {
            emit PolicyViolation(dealId, msg.sender, "Agreed price exceeds funded budget or is zero");
            return false;
        }

        d.freelancer = freelancer;
        d.price = price;
        d.agreementHash = agreementHash;
        d.state = DealState.AGREED;

        emit AgreementBound(dealId, freelancer, price, agreementHash);
        return true;
    }

    /**
     * @notice Freelancer marks delivery submitted with off-chain delivery hash.
     */
    function markSubmitted(bytes32 dealId, bytes32 deliveryHash) external {
        Deal storage d = deals[dealId];
        require(d.state == DealState.AGREED, "Escrow: deal not AGREED");
        require(msg.sender == d.freelancer, "Escrow: caller is not freelancer");
        require(deliveryHash != bytes32(0), "Escrow: zero deliveryHash");

        d.deliveryHash = deliveryHash;
        d.submittedAt = uint64(block.timestamp);
        d.state = DealState.SUBMITTED;

        emit Submitted(dealId, d.agreementHash, deliveryHash);
    }

    /**
     * @notice Client approves delivery, or anyone approves after reviewWindowSeconds has elapsed.
     */
    function approve(bytes32 dealId) external {
        Deal storage d = deals[dealId];
        require(d.state == DealState.SUBMITTED, "Escrow: deal not SUBMITTED");
        require(msg.sender != agent, "Escrow: agent cannot approve/release");

        bool isClient = msg.sender == d.client;
        bool windowExpired = block.timestamp >= uint256(d.submittedAt) + uint256(d.reviewWindowSeconds);
        require(isClient || windowExpired, "Escrow: only client before review window expires");

        d.state = DealState.APPROVED;
        emit Approved(dealId, d.agreementHash, msg.sender);
    }

    /**
     * @notice Settles an APPROVED deal using integer-cent-equivalent floor rounding:
     *         savings = budget - price
     *         commission = (savings * commissionBps) / 10000
     *         clientRefund = savings - commission
     *         Agent can NEVER call settle.
     */
    function settle(bytes32 dealId) external {
        Deal storage d = deals[dealId];
        require(d.state == DealState.APPROVED, "Escrow: deal not APPROVED");
        require(msg.sender != agent, "Escrow: agent cannot release funds");
        require(
            msg.sender == d.client || msg.sender == d.freelancer || msg.sender == owner,
            "Escrow: unauthorized settler"
        );

        d.state = DealState.SETTLED;

        uint256 savings = d.budget - d.price;
        uint256 commission = (savings * uint256(d.commissionBps)) / 10000;
        uint256 clientRefund = savings - commission;

        require(token.transfer(d.freelancer, d.price), "Escrow: freelancer transfer failed");
        if (commission > 0) {
            require(token.transfer(agent, commission), "Escrow: commission transfer failed");
        }
        if (clientRefund > 0) {
            require(token.transfer(d.client, clientRefund), "Escrow: refund transfer failed");
        }

        emit Settled(dealId, d.agreementHash, d.price, commission, clientRefund);
    }

    /**
     * @notice Client or freelancer raises a dispute while SUBMITTED; funds stay reserved.
     */
    function dispute(bytes32 dealId) external {
        Deal storage d = deals[dealId];
        require(d.state == DealState.SUBMITTED, "Escrow: dispute only while SUBMITTED");
        require(
            msg.sender == d.client || msg.sender == d.freelancer,
            "Escrow: only client or freelancer"
        );

        d.state = DealState.DISPUTED;
        emit Disputed(dealId, d.agreementHash, msg.sender);
    }

    /**
     * @notice Arbiter resolves a DISPUTED deal.
     *         toFreelancer + toClient must equal agreed price; no commission is paid on disputed deals.
     *         Any remaining (budget - price) savings above agreed price is returned to client.
     */
    function resolveDispute(
        bytes32 dealId,
        uint256 toFreelancer,
        uint256 toClient
    ) external {
        Deal storage d = deals[dealId];
        require(msg.sender == arbiter, "Escrow: arbiter only");
        require(d.state == DealState.DISPUTED, "Escrow: deal not DISPUTED");
        require(toFreelancer + toClient == d.price, "Escrow: split must equal agreed price");

        d.state = DealState.SETTLED;

        uint256 unreservedSavings = d.budget - d.price;
        uint256 clientTotal = toClient + unreservedSavings;

        if (toFreelancer > 0) {
            require(token.transfer(d.freelancer, toFreelancer), "Escrow: freelancer payout failed");
        }
        if (clientTotal > 0) {
            require(token.transfer(d.client, clientTotal), "Escrow: client refund failed");
        }

        emit Resolved(dealId, d.agreementHash, toFreelancer, toClient);
    }

    /**
     * @notice Cancels a deal ONLY before AGREED (while FUNDED) and refunds full budget to client.
     */
    function cancel(bytes32 dealId) external {
        Deal storage d = deals[dealId];
        require(d.state == DealState.FUNDED, "Escrow: cancel only before AGREED");
        require(msg.sender == d.client || msg.sender == arbiter, "Escrow: only client or arbiter");

        d.state = DealState.CANCELLED;
        uint256 refundAmount = d.budget;

        require(token.transfer(d.client, refundAmount), "Escrow: cancel refund failed");
        emit Cancelled(dealId, d.agreementHash, d.client, refundAmount);
    }
}
