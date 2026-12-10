// Local smoke test: deploy + 3 buys on a running `hardhat node`, print the address.
const { ethers } = require("hardhat");
(async () => {
  const [o, a, b] = await ethers.getSigners();
  const now = (await ethers.provider.getBlock("latest")).timestamp;
  const c = await (await ethers.getContractFactory("RuneSale")).deploy("BLOCK•WARDEN", ethers.parseEther("0.001"), 10000, 1000, 20, now - 10, now + 7 * 86400, "tb1p");
  await c.waitForDeployment();
  await (await c.connect(a).buy(5, "tb1p" + "q".repeat(58), { value: ethers.parseEther("0.005") })).wait();
  await (await c.connect(b).buy(12, "tb1p" + "z".repeat(58), { value: ethers.parseEther("0.012") })).wait();
  await (await c.connect(a).buy(3, "tb1p" + "x".repeat(58), { value: ethers.parseEther("0.003") })).wait();
  await (await c.settle([0], "0x" + "ab".repeat(32))).wait();
  console.log("SALE", await c.getAddress());
})();
