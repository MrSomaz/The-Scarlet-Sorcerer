const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const ADDR = "tb1p" + "q".repeat(58);           // 62-char taproot-shaped testnet address
const ADDR2 = "tb1p" + "z".repeat(58);
const PRICE = ethers.parseEther("0.001");

async function deploy(opts = {}) {
  const now = (await ethers.provider.getBlock("latest")).timestamp;
  const [owner, a, b] = await ethers.getSigners();
  const F = await ethers.getContractFactory("RuneSale");
  const c = await F.deploy("BLOCK•WARDEN", PRICE, 1000, opts.max ?? 10, opts.perWallet ?? 5, now - 1, now + 3600, "tb1p");
  return { c, owner, a, b, now };
}
const warp = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };

describe("RuneSale", () => {
  it("sells at the fixed price and records the allocation", async () => {
    const { c, a } = await deploy();
    await expect(c.connect(a).buy(3, ADDR, { value: PRICE * 3n })).to.emit(c, "Bought").withArgs(0, a.address, 3, PRICE * 3n, ADDR);
    const al = await c.allocation(0);
    expect(al.buyer).to.eq(a.address);
    expect(al.units).to.eq(3n);
    expect(al.btcAddress).to.eq(ADDR);
    expect(await c.unitsSold()).to.eq(3n);
    expect(await c.allocationsOf(a.address)).to.deep.eq([0n]);
  });

  it("rejects wrong payment, bad BTC addresses, wallet limit and sell-out", async () => {
    const { c, a, b } = await deploy({ max: 6, perWallet: 5 });
    await expect(c.connect(a).buy(1, ADDR, { value: PRICE * 2n })).to.be.revertedWithCustomError(c, "BadAmount");
    await expect(c.connect(a).buy(1, "bc1p" + "q".repeat(58), { value: PRICE })).to.be.revertedWithCustomError(c, "BadBtcAddress");
    await expect(c.connect(a).buy(1, "tb1pQQ" + "q".repeat(56), { value: PRICE })).to.be.revertedWithCustomError(c, "BadBtcAddress");
    await expect(c.connect(a).buy(1, "tb1pshort", { value: PRICE })).to.be.revertedWithCustomError(c, "BadBtcAddress");
    await expect(c.connect(a).buy(6, ADDR, { value: PRICE * 6n })).to.be.revertedWithCustomError(c, "WalletLimit");
    await c.connect(a).buy(5, ADDR, { value: PRICE * 5n });
    await expect(c.connect(b).buy(2, ADDR, { value: PRICE * 2n })).to.be.revertedWithCustomError(c, "SoldOut");
    await c.connect(b).buy(1, ADDR, { value: PRICE });
    expect(await c.isOpen()).to.eq(false);
  });

  it("stops selling after end time", async () => {
    const { c, a } = await deploy();
    await warp(3700);
    await expect(c.connect(a).buy(1, ADDR, { value: PRICE })).to.be.revertedWithCustomError(c, "SaleNotOpen");
  });

  it("lets the buyer change address until settled, then settles with a BTC txid", async () => {
    const { c, owner, a, b } = await deploy();
    await c.connect(a).buy(1, ADDR, { value: PRICE });
    await expect(c.connect(b).updateBtcAddress(0, ADDR2)).to.be.revertedWithCustomError(c, "NotBuyer");
    await c.connect(a).updateBtcAddress(0, ADDR2);
    expect((await c.allocation(0)).btcAddress).to.eq(ADDR2);
    const txid = ethers.keccak256("0x1234");
    await expect(c.connect(a).settle([0], txid)).to.be.revertedWithCustomError(c, "NotOwner");
    await expect(c.connect(owner).settle([0], txid)).to.emit(c, "Settled").withArgs(0, txid);
    await expect(c.connect(owner).settle([0], txid)).to.be.revertedWithCustomError(c, "AlreadySettled");
    await expect(c.connect(a).updateBtcAddress(0, ADDR)).to.be.revertedWithCustomError(c, "AlreadySettled");
  });

  it("withdraws only once closed or ended, and then can't be cancelled", async () => {
    const { c, owner, a } = await deploy();
    await c.connect(a).buy(2, ADDR, { value: PRICE * 2n });
    await expect(c.withdraw(owner.address)).to.be.revertedWithCustomError(c, "NotClosed");
    await c.close();
    await expect(c.connect(a).buy(1, ADDR, { value: PRICE })).to.be.revertedWithCustomError(c, "SaleNotOpen");
    await expect(c.withdraw(owner.address)).to.changeEtherBalances([c, owner], [-PRICE * 2n, PRICE * 2n]);
    await expect(c.cancel()).to.be.revertedWithCustomError(c, "NotClosed");
  });

  it("refunds every buyer once if cancelled", async () => {
    const { c, owner, a, b } = await deploy();
    await c.connect(a).buy(2, ADDR, { value: PRICE * 2n });
    await c.connect(b).buy(1, ADDR2, { value: PRICE });
    await expect(c.connect(a).refund(0)).to.be.revertedWithCustomError(c, "NotCancelled");
    await c.cancel();
    await expect(c.withdraw(owner.address)).to.be.revertedWithCustomError(c, "NotClosed");
    await expect(c.connect(b).refund(0)).to.be.revertedWithCustomError(c, "NotBuyer");
    await expect(c.connect(a).refund(0)).to.changeEtherBalances([c, a], [-PRICE * 2n, PRICE * 2n]);
    await expect(c.connect(a).refund(0)).to.be.revertedWithCustomError(c, "AlreadyRefunded");
    await c.connect(b).refund(1);
    expect(await ethers.provider.getBalance(c)).to.eq(0n);
  });

  it("pages allocations", async () => {
    const { c, a, b } = await deploy();
    await c.connect(a).buy(1, ADDR, { value: PRICE });
    await c.connect(b).buy(2, ADDR2, { value: PRICE * 2n });
    const page = await c.allocations(1, 10);
    expect(page.length).to.eq(1);
    expect(page[0].buyer).to.eq(b.address);
    expect((await c.allocations(5, 10)).length).to.eq(0);
  });
});
