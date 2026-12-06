import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

describe("BidPilotEscrow + MockUSD (Cancun EVM)", function () {
  const COMMISSION_BPS = 1000; // 10%
  const REVIEW_WINDOW = 300; // 5 minutes
  const BUDGET = 1_200_000_000n; // $1,200.00 in 6-decimal MockUSD
  const PRICE = 800_000_000n; // $800.00
  const AGREEMENT_HASH = ethers.keccak256(ethers.toUtf8Bytes("canonical-agreement-v1"));
  const DELIVERY_HASH = ethers.keccak256(ethers.toUtf8Bytes("delivery-artifact-v1"));

  async function deployFixture() {
    const [owner, agent, arbiter, client, freelancer, outsider] = await ethers.getSigners();
    const MockUSD = await ethers.getContractFactory("MockUSD");
    const token = await MockUSD.deploy();
    await token.waitForDeployment();

    const Escrow = await ethers.getContractFactory("BidPilotEscrow");
    const escrow = await Escrow.deploy(
      await token.getAddress(),
      agent.address,
      arbiter.address
    );
    await escrow.waitForDeployment();

    await token.faucetMint(client.address, 5_000_000_000n);
    await token.connect(client).approve(await escrow.getAddress(), 5_000_000_000n);

    return { token, escrow, owner, agent, arbiter, client, freelancer, outsider };
  }

  it("executes happy path with exact commission and refund math", async function () {
    const { token, escrow, agent, client, freelancer } = await deployFixture();
    const dealId = ethers.id("deal-happy-1");

    const clientBefore = await token.balanceOf(client.address);

    await expect(escrow.connect(client).fund(dealId, BUDGET, COMMISSION_BPS, REVIEW_WINDOW))
      .to.emit(escrow, "Funded")
      .withArgs(dealId, client.address, BUDGET, COMMISSION_BPS);

    await expect(
      escrow.connect(agent).bindAgreement(dealId, freelancer.address, PRICE, AGREEMENT_HASH)
    )
      .to.emit(escrow, "AgreementBound")
      .withArgs(dealId, freelancer.address, PRICE, AGREEMENT_HASH);

    await expect(escrow.connect(freelancer).markSubmitted(dealId, DELIVERY_HASH))
      .to.emit(escrow, "Submitted")
      .withArgs(dealId, AGREEMENT_HASH, DELIVERY_HASH);

    await expect(escrow.connect(client).approve(dealId))
      .to.emit(escrow, "Approved")
      .withArgs(dealId, AGREEMENT_HASH, client.address);

    // Savings = 400_000_000 ($400), Commission = 40_000_000 ($40), Refund = 360_000_000 ($360)
    await expect(escrow.connect(client).settle(dealId))
      .to.emit(escrow, "Settled")
      .withArgs(dealId, AGREEMENT_HASH, PRICE, 40_000_000n, 360_000_000n);

    expect(await token.balanceOf(freelancer.address)).to.equal(PRICE);
    expect(await token.balanceOf(agent.address)).to.equal(40_000_000n);
    expect(await token.balanceOf(client.address)).to.equal(clientBefore - BUDGET + 360_000_000n);
  });

  it("rejects over-budget bindAgreement without reverting and emits PolicyViolation", async function () {
    const { escrow, agent, client, freelancer } = await deployFixture();
    const dealId = ethers.id("deal-overbudget");

    await escrow.connect(client).fund(dealId, BUDGET, COMMISSION_BPS, REVIEW_WINDOW);

    const tx = await escrow
      .connect(agent)
      .bindAgreement(dealId, freelancer.address, BUDGET + 1n, AGREEMENT_HASH);
    const receipt = await tx.wait();
    expect(receipt?.status).to.equal(1);

    await expect(tx)
      .to.emit(escrow, "PolicyViolation")
      .withArgs(dealId, agent.address, "Agreed price exceeds funded budget or is zero");

    const deal = await escrow.deals(dealId);
    expect(deal.state).to.equal(1); // Still FUNDED
  });

  it("blocks non-agent bindAgreement via PolicyViolation and blocks agent from settling", async function () {
    const { escrow, agent, client, freelancer, outsider } = await deployFixture();
    const dealId = ethers.id("deal-roles");

    await escrow.connect(client).fund(dealId, BUDGET, COMMISSION_BPS, REVIEW_WINDOW);

    await expect(
      escrow.connect(outsider).bindAgreement(dealId, freelancer.address, PRICE, AGREEMENT_HASH)
    )
      .to.emit(escrow, "PolicyViolation")
      .withArgs(dealId, outsider.address, "Caller is not agent");

    await escrow.connect(agent).bindAgreement(dealId, freelancer.address, PRICE, AGREEMENT_HASH);
    await escrow.connect(freelancer).markSubmitted(dealId, DELIVERY_HASH);
    await escrow.connect(client).approve(dealId);

    await expect(escrow.connect(agent).settle(dealId)).to.be.revertedWith(
      "Escrow: agent cannot release funds"
    );
  });

  it("blocks client cancel after AGREED and supports pre-AGREED cancel refund", async function () {
    const { token, escrow, agent, client, freelancer } = await deployFixture();
    const dealCancel = ethers.id("deal-cancel-ok");
    const balBefore = await token.balanceOf(client.address);

    await escrow.connect(client).fund(dealCancel, BUDGET, COMMISSION_BPS, REVIEW_WINDOW);
    await expect(escrow.connect(client).cancel(dealCancel))
      .to.emit(escrow, "Cancelled")
      .withArgs(dealCancel, ethers.ZeroHash, client.address, BUDGET);
    expect(await token.balanceOf(client.address)).to.equal(balBefore);

    const dealLocked = ethers.id("deal-locked");
    await escrow.connect(client).fund(dealLocked, BUDGET, COMMISSION_BPS, REVIEW_WINDOW);
    await escrow.connect(agent).bindAgreement(dealLocked, freelancer.address, PRICE, AGREEMENT_HASH);

    await expect(escrow.connect(client).cancel(dealLocked)).to.be.revertedWith(
      "Escrow: cancel only before AGREED"
    );
  });

  it("allows anyone to approve after review window expires", async function () {
    const { escrow, agent, client, freelancer, outsider } = await deployFixture();
    const dealId = ethers.id("deal-window");

    await escrow.connect(client).fund(dealId, BUDGET, COMMISSION_BPS, REVIEW_WINDOW);
    await escrow.connect(agent).bindAgreement(dealId, freelancer.address, PRICE, AGREEMENT_HASH);
    await escrow.connect(freelancer).markSubmitted(dealId, DELIVERY_HASH);

    await expect(escrow.connect(outsider).approve(dealId)).to.be.revertedWith(
      "Escrow: only client before review window expires"
    );

    await time.increase(REVIEW_WINDOW + 1);
    await expect(escrow.connect(outsider).approve(dealId))
      .to.emit(escrow, "Approved")
      .withArgs(dealId, AGREEMENT_HASH, outsider.address);
  });

  it("handles dispute and arbiter resolution with zero commission and enforces single settlement", async function () {
    const { token, escrow, agent, arbiter, client, freelancer } = await deployFixture();
    const dealId = ethers.id("deal-dispute");
    const clientBefore = await token.balanceOf(client.address);

    await escrow.connect(client).fund(dealId, BUDGET, COMMISSION_BPS, REVIEW_WINDOW);
    await escrow.connect(agent).bindAgreement(dealId, freelancer.address, PRICE, AGREEMENT_HASH);
    await escrow.connect(freelancer).markSubmitted(dealId, DELIVERY_HASH);

    await expect(escrow.connect(client).dispute(dealId))
      .to.emit(escrow, "Disputed")
      .withArgs(dealId, AGREEMENT_HASH, client.address);

    // Split agreed price 50/50 ($400 each), plus $400 unreserved savings back to client, 0 commission
    await expect(escrow.connect(arbiter).resolveDispute(dealId, 400_000_000n, 400_000_000n))
      .to.emit(escrow, "Resolved")
      .withArgs(dealId, AGREEMENT_HASH, 400_000_000n, 400_000_000n);

    expect(await token.balanceOf(freelancer.address)).to.equal(400_000_000n);
    expect(await token.balanceOf(agent.address)).to.equal(0n);
    expect(await token.balanceOf(client.address)).to.equal(clientBefore - 400_000_000n);

    // Repeated resolve or settle must fail
    await expect(
      escrow.connect(arbiter).resolveDispute(dealId, 400_000_000n, 400_000_000n)
    ).to.be.revertedWith("Escrow: deal not DISPUTED");
    await expect(escrow.connect(client).settle(dealId)).to.be.revertedWith(
      "Escrow: deal not APPROVED"
    );
  });
});
