import { ethers, C, $, esc, short, eth, fmt, loadArtifact, saleAt, readSale, connectWallet, ensureChain, errText, txLink, addrLink, btcTxLink } from '/world/chain.js';

let wallet = null;
let rows = [];
let loaded = null; // { addr, info, balance } of the contract shown on screen
const ZERO = '0x' + '0'.repeat(64);
$('net').textContent = `${C.CHAIN_NAME} (chain ${C.CHAIN_ID})`;

// default times: opens now, closes in 7 days
const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
$('d-start').value = local(new Date());
$('d-end').value = local(new Date(Date.now() + 7 * 86400000));
if (C.SALE_ADDRESS) $('m-addr').value = C.SALE_ADDRESS;
// Bitcoin network follows the Ethereum network: mainnet sale -> mainnet Runes.
const PREFIX = Number(C.CHAIN_ID) === 1 ? 'bc1p' : 'tb1p';
$('d-prefix').value = PREFIX;
$('d-prefix').readOnly = true;

async function connect() {
  try {
    wallet = await connectWallet();
    $('who').innerHTML = `Connected ${addrLink(wallet.address)} · ${esc(C.CHAIN_NAME)}`;
    $('connect').textContent = short(wallet.address);
  } catch (e) { $('who').textContent = errText(e); }
}
$('connect').addEventListener('click', connect);
const need = async () => { if (!wallet) await connect(); if (!wallet) throw new Error('Connect your wallet first.'); };

$('deploy').addEventListener('click', async () => {
  const out = $('d-out');
  try {
    await need();
    const name = $('d-name').value.trim();
    const price = ethers.parseEther(String($('d-price').value || '0'));
    const rpu = BigInt($('d-rpu').value || 0);
    const max = BigInt($('d-max').value || 0);
    const per = BigInt($('d-wallet').value || 0);
    const start = Math.floor(new Date($('d-start').value).getTime() / 1000);
    const end = Math.floor(new Date($('d-end').value).getTime() / 1000);
    const prefix = $('d-prefix').value.trim();
    if (!name || price === 0n || rpu === 0n || max === 0n || per === 0n || !(end > start)) throw new Error('Fill every field; closing time must be after opening time.');
    if (prefix !== PREFIX) throw new Error(`On ${C.CHAIN_NAME} the Bitcoin prefix must be ${PREFIX}.`);
    if (!confirm(`Deploy on ${C.CHAIN_NAME}:
${name} · ${ethers.formatEther(price)} ETH per unit · ${max} units · max ${per} per wallet
Opens ${new Date(start * 1000).toLocaleString()}
Closes ${new Date(end * 1000).toLocaleString()}

Price, supply and dates can't be changed later.`)) return;
    await ensureChain();
    const { abi, bytecode } = await loadArtifact();
    const f = new ethers.ContractFactory(abi, bytecode, wallet.signer);
    out.textContent = 'Confirm the deployment in your wallet…';
    const c = await f.deploy(name, price, rpu, max, per, start, end, prefix);
    const tx = c.deploymentTransaction();
    out.innerHTML = `Deploying ${txLink(tx.hash)}…`;
    await c.waitForDeployment();
    const addr = await c.getAddress();
    out.innerHTML = `Deployed at <b>${esc(addr)}</b> (${addrLink(addr)}).<br>Put it in <code>world/config.js</code> as SALE_ADDRESS and redeploy the site.`;
    $('m-addr').value = addr;
    load();
  } catch (e) { out.textContent = errText(e); }
});

async function load() {
  const addr = $('m-addr').value.trim();
  const out = $('m-out');
  if (!ethers.isAddress(addr)) { out.textContent = 'Paste a valid contract address.'; return; }
  try {
    const c = await saleAt(addr);
    const i = await readSale(c);
    const balance = await c.runner.provider.getBalance(addr);
    loaded = { addr, info: i, balance };
    $('m-stats').innerHTML = `
      <div class="stat"><span>Rune</span><b>${esc(i.runeName)}</b></div>
      <div class="stat"><span>Status</span><b>${esc(i.status)}</b></div>
      <div class="stat"><span>Price</span><b>${eth(i.priceWei)} ETH</b></div>
      <div class="stat"><span>Sold</span><b>${fmt(i.unitsSold)} / ${fmt(i.maxUnits)}</b></div>
      <div class="stat"><span>In contract</span><b>${eth(balance)} ETH</b></div>
      <div class="stat"><span>Delivered</span><b>${fmt(i.settledCount)} / ${fmt(i.count)}</b></div>
      <div class="stat"><span>Owner</span><b>${addrLink(i.owner)}</b></div>`;
    const n = Number(i.count);
    const page = [];
    for (let from = 0; from < n; from += 200) page.push(...(await c.allocations(from, 200)));
    rows = page.map((a, id) => ({ id, buyer: a.buyer, units: a.units, runes: a.units * i.runesPerUnit, btc: a.btcAddress, refunded: a.refunded, txid: a.settleTxid === ZERO ? '' : a.settleTxid.slice(2) }));
    $('m-list').innerHTML = rows.length ? rows.map((r) => `<div class="alloc"><span>#${r.id}</span><span>${addrLink(r.buyer)}</span><span>${fmt(r.runes)} Runes</span><code title="${esc(r.btc)}">${esc(short(r.btc))}</code><span>${r.refunded ? 'Refunded' : r.txid ? 'Delivered · ' + btcTxLink(r.txid) : 'Pending'}</span></div>`).join('') : '<p class="dim">No allocations yet.</p>';
  } catch (e) { out.textContent = errText(e); }
}
$('load').addEventListener('click', load);

async function send(fn) {
  const out = $('m-out');
  try {
    await need();
    if (!loaded) throw new Error('Load the sale first.');
    if ($('m-addr').value.trim().toLowerCase() !== loaded.addr.toLowerCase()) throw new Error('The address box changed. Press Load again before acting.');
    await ensureChain();
    const c = await saleAt(loaded.addr, wallet.signer);
    out.textContent = 'Confirm in your wallet…';
    const tx = await fn(c);
    out.innerHTML = `Sent ${txLink(tx.hash)}…`;
    await tx.wait();
    out.innerHTML = `Done: ${txLink(tx.hash)}`;
    load();
  } catch (e) { out.textContent = errText(e); }
}
$('close').addEventListener('click', () => confirm('Close the sale now? Nobody can buy after this.') && send((c) => c.close()));
$('cancel').addEventListener('click', () => {
  const i = loaded?.info;
  if (!i) return ($('m-out').textContent = 'Load the sale first.');
  if (i.cancelled) return ($('m-out').textContent = 'The sale is already cancelled.');
  if (i.withdrawn || i.settledCount > 0n) return ($('m-out').textContent = "Can't cancel: proceeds were withdrawn or Runes were already delivered.");
  confirm('Cancel the sale? Every buyer will be able to claim a refund, and you cannot withdraw.') && send((c) => c.cancel());
});
$('withdraw').addEventListener('click', async () => {
  try {
    await need();
    if (!loaded) throw new Error('Load the sale first.');
    if (!loaded.info.isOver) throw new Error('Withdraw opens once the sale is closed, ended or sold out.');
    confirm(`Withdraw ${eth(loaded.balance)} ETH to ${wallet.address}?
After this the sale can no longer be cancelled.`) && send((c) => c.withdraw(wallet.address));
  } catch (e) { $('m-out').textContent = errText(e); }
});

function parseIds(s) {
  const ids = new Set();
  for (const part of s.split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) throw new Error(`Bad id: ${part}`);
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (b < a) throw new Error(`Bad range: ${part}`);
    const n = loaded ? Number(loaded.info.count) : 0;
    if (b >= n) throw new Error(`Allocation #${b} doesn't exist (there are ${n}).`);
    for (let i = a; i <= b; i++) ids.add(i);
    if (ids.size > 300) throw new Error('Settle at most 300 allocations per transaction.');
  }
  return [...ids];
}
$('settle').addEventListener('click', () => {
  try {
    const ids = parseIds($('s-ids').value);
    const txid = $('s-txid').value.trim().toLowerCase();
    if (!ids.length) throw new Error('Enter allocation ids.');
    if (!/^[0-9a-f]{64}$/.test(txid)) throw new Error('The Bitcoin txid must be 64 hex characters.');
    if (!loaded?.info.isOver) throw new Error('Settle once the sale is over (close it first).');
    const already = ids.filter((id) => rows[id]?.txid || rows[id]?.refunded);
    if (already.length) throw new Error(`Already settled or refunded: ${already.join(', ')}`);
    confirm(`Record Bitcoin tx ${txid.slice(0, 10)}… as the delivery for ${ids.length} allocation(s)?`) && send((c) => c.settle(ids, '0x' + txid));
  } catch (e) { $('m-out').textContent = errText(e); }
});

$('csv').addEventListener('click', () => {
  if (!rows.length) return;
  const head = 'id,buyer,units,runes,btc_address,refunded,settle_txid\n';
  const body = rows.map((r) => [r.id, r.buyer, r.units, r.runes, r.btc, r.refunded, r.txid].join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([head + body], { type: 'text/csv' }));
  a.download = 'blockwarden-allocations.csv';
  a.click();
});

if (C.SALE_ADDRESS) load();
