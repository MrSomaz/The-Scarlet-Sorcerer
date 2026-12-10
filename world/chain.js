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
export const fmt = (n) => Number(n).toLocaleString('en-US');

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
  const [runeName, priceWei, runesPerUnit, maxUnits, maxPerWallet, startTime, endTime, btcPrefix, unitsSold, closed, cancelled, isOpen, count, owner] = await Promise.all([
    c.runeName(), c.priceWei(), c.runesPerUnit(), c.maxUnits(), c.maxPerWallet(), c.startTime(), c.endTime(), c.btcPrefix(),
    c.unitsSold(), c.closed(), c.cancelled(), c.isOpen(), c.allocationCount(), c.owner(),
  ]);
  const now = Date.now() / 1000;
  let status = 'Open';
  if (cancelled) status = 'Cancelled';
  else if (closed) status = 'Closed';
  else if (unitsSold >= maxUnits) status = 'Sold out';
  else if (now < Number(startTime)) status = 'Not started';
  else if (now >= Number(endTime)) status = 'Ended';
  return { runeName, priceWei, runesPerUnit, maxUnits, maxPerWallet, startTime: Number(startTime), endTime: Number(endTime), btcPrefix, unitsSold, closed, cancelled, isOpen, count, owner, status };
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
  if (!window.ethereum) throw new Error('No wallet found. Install MetaMask or Rabby.');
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

export function errText(e) {
  return e?.shortMessage || e?.info?.error?.message || e?.reason || e?.message || String(e);
}

export const txLink = (h) => `<a href="${esc(C.ETH_EXPLORER)}/tx/${esc(h)}" target="_blank" rel="noopener">${short(h)}</a>`;
export const addrLink = (a) => `<a href="${esc(C.ETH_EXPLORER)}/address/${esc(a)}" target="_blank" rel="noopener">${short(a)}</a>`;
export const btcTxLink = (txid) => `<a href="${esc(C.BTC_EXPLORER || 'https://mempool.space')}/tx/${esc(txid)}" target="_blank" rel="noopener">${short(txid)}</a>`;
