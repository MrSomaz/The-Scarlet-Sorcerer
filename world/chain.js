// Shared Ethereum helpers for the sale page and the admin page.
import { ethers } from '/world/vendor/ethers.min.js';

export { ethers };
export const C = window.BW_CONFIG || {};
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
export const eth = (wei, d = 6) => {
  const s = ethers.formatEther(wei);
  const [i, f = ''] = s.split('.');
  const t = f.slice(0, d).replace(/0+$/, '');
  return t ? `${i}.${t}` : i;
};
export const fmt = (n) => (typeof n === 'bigint' ? n.toLocaleString('en-US') : Number(n).toLocaleString('en-US'));

// ---- Bitcoin Taproot address check (BIP350 bech32m, witness v1, 32-byte program) ----
const B32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function polymod(values) {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((b >>> i) & 1) chk ^= G[i];
  }
  return chk >>> 0;
}
/** True only for a valid Taproot address with the given prefix ("bc1p" or "tb1p"). */
export function isTaproot(addr, prefix) {
  if (typeof addr !== 'string' || addr.length !== 62 || !addr.startsWith(prefix)) return false;
  const hrp = prefix.slice(0, 2);
  const data = [];
  for (const ch of addr.slice(3)) {
    const v = B32.indexOf(ch);
    if (v < 0) return false;
    data.push(v);
  }
  if (data[0] !== 1) return false; // witness version 1
  const exp = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
  return polymod(exp.concat(data)) === 0x2bc830a3;
}

let artifact;
export async function loadArtifact() {
  if (!artifact) artifact = await fetch('/world/runesale.json').then((r) => r.json());
  return artifact;
}

export const readProvider = () => new ethers.JsonRpcProvider(C.RPC_URL, Number(C.CHAIN_ID), { staticNetwork: true });

export async function saleAt(address, runner) {
  const { abi } = await loadArtifact();
  return new ethers.Contract(address, abi, runner || readProvider());
}

export async function readSale(c) {
  const [runeName, priceWei, runesPerUnit, maxUnits, maxPerWallet, startTime, endTime, btcPrefix, unitsSold, closed, cancelled, isOpen, isOver, withdrawn, settledCount, count, owner] = await Promise.all([
    c.runeName(), c.priceWei(), c.runesPerUnit(), c.maxUnits(), c.maxPerWallet(), c.startTime(), c.endTime(), c.btcPrefix(),
    c.unitsSold(), c.closed(), c.cancelled(), c.isOpen(), c.isOver(), c.withdrawn(), c.settledCount(), c.allocationCount(), c.owner(),
  ]);
  const now = Date.now() / 1000;
  let status = 'Open';
  if (cancelled) status = 'Cancelled';
  else if (closed) status = 'Closed';
  else if (unitsSold >= maxUnits) status = 'Sold out';
  else if (now < Number(startTime)) status = 'Not started';
  else if (now >= Number(endTime)) status = 'Ended';
  return { runeName, priceWei, runesPerUnit, maxUnits, maxPerWallet, startTime: Number(startTime), endTime: Number(endTime), btcPrefix, unitsSold, closed, cancelled, isOpen, isOver, withdrawn, settledCount, count, owner, status };
}

export function until(ts) {
  let s = Math.max(0, Math.floor(ts - Date.now() / 1000));
  const d = Math.floor(s / 86400); s %= 86400;
  const h = Math.floor(s / 3600); s %= 3600;
  const m = Math.floor(s / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

const CHAINS = {
  11155111: { chainName: 'Sepolia', nativeCurrency: { name: 'Sepolia ETH', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com'], blockExplorerUrls: ['https://sepolia.etherscan.io'] },
};

/** Connects the browser wallet on the configured chain. Returns { signer, address }. */
export async function connectWallet() {
  if (!window.ethereum) {
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (mobile) {
      location.href = 'https://metamask.app.link/dapp/' + location.host + location.pathname + location.hash;
      throw new Error('Opening this page in the MetaMask app…');
    }
    throw new Error('No wallet found. Install MetaMask or Rabby, then reload.');
  }
  const bp = new ethers.BrowserProvider(window.ethereum);
  await bp.send('eth_requestAccounts', []);
  const want = Number(C.CHAIN_ID);
  const net = await bp.getNetwork();
  if (Number(net.chainId) !== want) {
    const hex = '0x' + want.toString(16);
    try {
      await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] });
    } catch (e) {
      if (e.code === 4902 && CHAINS[want]) {
        await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [{ chainId: hex, ...CHAINS[want] }] });
      } else throw e;
    }
  }
  const p = new ethers.BrowserProvider(window.ethereum);
  const signer = await p.getSigner();
  return { signer, address: await signer.getAddress() };
}

/** Throws unless the wallet is still on the configured chain (call right before every transaction). */
export async function ensureChain() {
  const id = parseInt(await window.ethereum.request({ method: 'eth_chainId' }), 16);
  if (id !== Number(C.CHAIN_ID)) throw new Error(`Switch your wallet to ${C.CHAIN_NAME} and try again.`);
}
if (window.ethereum?.on) window.ethereum.on('chainChanged', () => location.reload());

const FRIENDLY = {
  SaleNotOpen: 'The sale is not open.', SaleNotOver: 'The sale is not over yet.', BadAmount: 'Wrong ETH amount.',
  SoldOut: 'Not enough units left.', WalletLimit: 'That goes over the per-wallet limit.', BadBtcAddress: 'The contract rejected that Bitcoin address.',
  NotBuyer: 'Only the buyer can do that.', AlreadySettled: 'Already delivered.', NotRefundable: 'Not refundable right now.',
  AlreadyRefunded: 'Already refunded.', NotClosed: "Not allowed in the sale's current state.", NotOwner: 'Only the sale owner can do that.',
  BadTxid: 'Invalid Bitcoin txid.', BadConfig: 'Invalid settings.', TransferFailed: 'The ETH transfer failed.',
};
export function errText(e) {
  if (e?.code === 'ACTION_REJECTED' || e?.code === 4001) return 'You rejected it in your wallet.';
  const name = e?.revert?.name;
  if (name && FRIENDLY[name]) return FRIENDLY[name];
  return e?.shortMessage || e?.info?.error?.message || e?.reason || e?.message || String(e);
}

export const txLink = (h) => `<a href="${esc(C.ETH_EXPLORER)}/tx/${esc(h)}" target="_blank" rel="noopener">${short(h)}</a>`;
export const addrLink = (a) => `<a href="${esc(C.ETH_EXPLORER)}/address/${esc(a)}" target="_blank" rel="noopener">${short(a)}</a>`;
export const btcTxLink = (txid) => `<a href="${esc(C.BTC_EXPLORER || 'https://mempool.space')}/tx/${esc(txid)}" target="_blank" rel="noopener">${short(txid)}</a>`;
