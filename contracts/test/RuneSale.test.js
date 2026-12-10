const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const ADDR = "tb1p" + "q".repeat(58);           // 62-char taproot-shaped testnet address
const ADDR2 = "tb1p" + "z".repeat(58);
const PRICE = ethers.parseEther("0.001");
const DAY = 86400;

async function deploy(opts = {}) {
  const now = (await ethers.provider.getBlock("latest")).timestamp;
  const [owner, a, b, c] = await ethers.getSigners();
  const F = await ethers.getContractFactory("RuneSale");
  const s = await F.deploy("BLOCK•WARDEN", PRICE, 1000, opts.max ?? 10, opts.perWallet ?? 5, now - 1, now + 3600, opts.prefix ?? "tb1p");
  return { c: s, owner, a, b, x: c, now };
}
const warp = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };
const TX = ethers.keccak256("0x1234");

describe("RuneSale", () => {
  it("rejects bad constructor config (prefix, zero values)", async () => {
    const F = await ethers.getContractFactory("RuneSale");
    await expect(F.deploy("X", PRICE, 1, 1, 1, 0, 10, "bc1q")).to.be.revertedWithCustomError(F, "BadConfig");
    await expect(F.deploy("X", 0, 1, 1, 1, 0, 10, "bc1p")).to.be.revertedWithCustomError(F, "BadConfig");
    await expect(F.deploy("", PRICE, 1, 1, 1, 0, 10, "bc1p")).to.be.revertedWithCustomError(F, "BadConfig");
    await F.deploy("X", PRICE, 1, 1, 1, 0, 10, "bc1p");
  });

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

  it("only accepts real taproot-shaped addresses", async () => {
    const { c, a } = await deploy();
    const bad = [
      "bc1p" + "q".repeat(58),            // wrong network
      "tb1p" + "q".repeat(38),            // 42 chars (anyone-can-spend length)
      "tb1p" + "q".repeat(59),            // 63 chars
      "tb1pQ" + "q".repeat(57),           // uppercase
      "tb1pb" + "q".repeat(57),           // 'b' not in bech32 charset
      "tb1p1" + "q".repeat(57),           // '1' not in data charset
      "tb1po" + "q".repeat(57),           // 'o'
      "tb1q" + "q".repeat(58),            // segwit v0, not taproot
    ];
    for (const s of bad) await expect(c.connect(a).buy(1, s, { value: PRICE })).to.be.revertedWithCustomError(c, "BadBtcAddress");
    await c.connect(a).buy(1, "tb1p" + "qpzry9x8gf2tvdw0s3jn54khce6mua7l".repeat(2).slice(0, 58), { value: PRICE });
  });

  it("rejects wrong payment, wallet limit and sell-out", async () => {
    const { c, a, b } = await deploy({ max: 6, perWallet: 5 });
    await expect(c.connect(a).buy(1, ADDR, { value: PRICE * 2n })).to.be.revertedWithCustomError(c, "BadAmount");
    await expect(c.connect(a).buy(6, ADDR, { value: PRICE * 6n })).to.be.revertedWithCustomError(c, "WalletLimit");
    await c.connect(a).buy(5, ADDR, { value: PRICE * 5n });
    await expect(c.connect(b).buy(2, ADDR, { value: PRICE * 2n })).to.be.revertedWithCustomError(c, "SoldOut");
    await c.connect(b).buy(1, ADDR, { value: PRICE });
    expect(await c.isOpen()).to.eq(false);
    expect(await c.isOver()).to.eq(true);
  });

  it("stops selling after end time", async () => {
    const { c, a } = await deploy();
    await warp(3700);
    await expect(c.connect(a).buy(1, ADDR, { value: PRICE })).to.be.revertedWithCustomError(c, "SaleNotOpen");
  });

  it("freezes addresses once the sale is over, settles only after it", async () => {
    const { c, owner, a, b } = await deploy();
    await c.connect(a).buy(1, ADDR, { value: PRICE });
    await expect(c.connect(b).updateBtcAddress(0, ADDR2)).to.be.revertedWithCustomError(c, "NotBuyer");
    await c.connect(a).updateBtcAddress(0, ADDR2);
    expect((await c.allocation(0)).btcAddress).to.eq(ADDR2);
    await expect(c.settle([0], TX)).to.be.revertedWithCustomError(c, "SaleNotOver");
    await c.close();
    await expect(c.connect(a).updateBtcAddress(0, ADDR)).to.be.revertedWithCustomError(c, "SaleNotOpen");
    await expect(c.connect(a).settle([0], TX)).to.be.revertedWithCustomError(c, "NotOwner");
    await expect(c.settle([0], ethers.ZeroHash)).to.be.revertedWithCustomError(c, "BadTxid");
    await expect(c.connect(owner).settle([0], TX)).to.emit(c, "Settled").withArgs(0, TX);
    await expect(c.settle([0], TX)).to.be.revertedWithCustomError(c, "AlreadySettled");
    expect(await c.settledCount()).to.eq(1n);
  });

  it("withdraws only once over; then it can't be cancelled", async () => {
    const { c, owner, a } = await deploy();
    await c.connect(a).buy(2, ADDR, { value: PRICE * 2n });
    await expect(c.withdraw(owner.address)).to.be.revertedWithCustomError(c, "NotClosed");
    await c.close();
    await expect(c.connect(a).buy(1, ADDR, { value: PRICE })).to.be.revertedWithCustomError(c, "SaleNotOpen");
    await expect(c.withdraw(ethers.ZeroAddress)).to.be.revertedWithCustomError(c, "BadConfig");
    await expect(c.withdraw(owner.address)).to.changeEtherBalances([c, owner], [-PRICE * 2n, PRICE * 2n]);
    await expect(c.cancel()).to.be.revertedWithCustomError(c, "NotClosed");
  });

  it("can't cancel once something is delivered (no locked ETH)", async () => {
    const { c, a } = await deploy();
    await c.connect(a).buy(2, ADDR, { value: PRICE * 2n });
    await c.close();
    await c.settle([0], TX);
    await expect(c.cancel()).to.be.revertedWithCustomError(c, "NotClosed");
  });

  it("refunds every buyer once if cancelled", async () => {
    const { c, owner, a, b } = await deploy();
    await c.connect(a).buy(2, ADDR, { value: PRICE * 2n });
    await c.connect(b).buy(1, ADDR2, { value: PRICE });
    await expect(c.connect(a).refund(0)).to.be.revertedWithCustomError(c, "NotRefundable");
    await c.cancel();
    await expect(c.withdraw(owner.address)).to.be.revertedWithCustomError(c, "NotClosed");
    await expect(c.settle([0], TX)).to.be.revertedWithCustomError(c, "SaleNotOver");
    await expect(c.connect(b).refund(0)).to.be.revertedWithCustomError(c, "NotBuyer");
    await expect(c.connect(a).refund(0)).to.changeEtherBalances([c, a], [-PRICE * 2n, PRICE * 2n]);
    await expect(c.connect(a).refund(0)).to.be.revertedWithCustomError(c, "AlreadyRefunded");
    await c.connect(b).refund(1);
    expect(await ethers.provider.getBalance(c)).to.eq(0n);
  });

  it("rescue: buyers recover ETH if the owner never withdraws", async () => {
    const { c, owner, a, b } = await deploy();
    await c.connect(a).buy(2, ADDR, { value: PRICE * 2n });
    await c.connect(b).buy(1, ADDR2, { value: PRICE });
    await c.close();
    await c.settle([1], TX);                                  // b got delivered
    await warp(3600 + 29 * DAY);
    expect(await c.canRefund(0)).to.eq(false);
    await warp(2 * DAY);
    expect(await c.canRefund(0)).to.eq(true);
    expect(await c.canRefund(1)).to.eq(false);                // delivered: not refundable
    await expect(c.connect(a).refund(0)).to.changeEtherBalances([c, a], [-PRICE * 2n, PRICE * 2n]);
    await expect(c.connect(b).refund(1)).to.be.revertedWithCustomError(c, "NotRefundable");
    await expect(c.withdraw(owner.address)).to.changeEtherBalances([c, owner], [-PRICE, PRICE]);
  });

  it("no rescue once the owner has withdrawn", async () => {
    const { c, owner, a } = await deploy();
    await c.connect(a).buy(1, ADDR, { value: PRICE });
    await c.close();
    await c.withdraw(owner.address);
    await warp(40 * DAY);
    expect(await c.canRefund(0)).to.eq(false);
  });

  it("two-step ownership", async () => {
    const { c, owner, a, b } = await deploy();
    await expect(c.transferOwnership(ethers.ZeroAddress)).to.be.revertedWithCustomError(c, "BadConfig");
    await c.transferOwnership(a.address);
    expect(await c.owner()).to.eq(owner.address);
    await expect(c.connect(b).acceptOwnership()).to.be.revertedWithCustomError(c, "NotOwner");
    await c.connect(a).acceptOwnership();
    expect(await c.owner()).to.eq(a.address);
    await expect(c.close()).to.be.revertedWithCustomError(c, "NotOwner");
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
