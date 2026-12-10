// Local smoke test: deploy + buys on a running `hardhat node` with valid testnet Taproot addresses.
const { ethers } = require("hardhat");
const B32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function polymod(v) { const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]; let c = 1; for (const x of v) { const b = c >>> 25; c = ((c & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((b >>> i) & 1) c ^= G[i]; } return c >>> 0; }
function taproot(hrp, prog) {
  const d = [1]; let acc = 0, bits = 0;
  for (const byte of prog) { acc = (acc << 8) | byte; bits += 8; while (bits >= 5) { bits -= 5; d.push((acc >> bits) & 31); } }
  if (bits) d.push((acc << (5 - bits)) & 31);
  const exp = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
  const pm = polymod(exp.concat(d, [0, 0, 0, 0, 0, 0])) ^ 0x2bc830a3;
  for (let i = 0; i < 6; i++) d.push((pm >> (5 * (5 - i))) & 31);
  return hrp + "1" + d.map((x) => B32[x]).join("");
}
module.exports = { taproot };
if (require.main === module) (async () => {
  const [o, a, b] = await ethers.getSigners();
  const now = (await ethers.provider.getBlock("latest")).timestamp;
  const c = await (await ethers.getContractFactory("RuneSale")).deploy("BLOCK•WARDEN", ethers.parseEther("0.001"), 10000, 1000, 20, now - 10, now + 7 * 86400, "tb1p");
  await c.waitForDeployment();
  const A = [1, 2, 3].map((k) => taproot("tb", ethers.getBytes(ethers.keccak256(ethers.toUtf8Bytes("warden" + k)))));
  await (await c.connect(a).buy(5, A[0], { value: ethers.parseEther("0.005") })).wait();
  await (await c.connect(b).buy(12, A[1], { value: ethers.parseEther("0.012") })).wait();
  await (await c.connect(a).buy(3, A[2], { value: ethers.parseEther("0.003") })).wait();
  console.log("SALE", await c.getAddress());
  console.log("ADDR", taproot("tb", ethers.getBytes(ethers.keccak256(ethers.toUtf8Bytes("ui-buyer")))));
})();
