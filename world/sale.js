import { ethers, C, $, esc, short, eth, fmt, saleAt, readSale, until, connectWallet, ensureChain, isTaproot, errText, txLink, addrLink, btcTxLink } from '/world/chain.js';

let sale = null;      // read-only contract
let info = null;      // last readSale()
let wallet = null;    // { signer, address }
let lastBlock = null; // { height, hash }

const ZERO = '0x' + '0'.repeat(64);

function notDeployed() {
  $('t-status').textContent = 'coming soon';
  $('sale-stats').innerHTML = '<div class="pending" style="grid-column:1/-1">The sale contract isn\'t deployed yet. Price, supply and the buy button appear here the moment it is.</div>';
  $('sale-meta').textContent = '';
  $('token-card').innerHTML = `<h3>BLOCK•WARDEN</h3><p class="dim">A Bitcoin Rune</p>
    <div class="pending">The sale opens soon at one fixed ETH price. Allocations are written on Ethereum and delivered on Bitcoin.</div>`;
  $('connect-btn').disabled = true;
  $('connect-btn').textContent = 'Sale opens soon';
  $('altar-pick').textContent = 'The draw starts with the first allocation';
}

async function refresh() {
  try {
    info = await readSale(sale);
  } catch (e) {
    console.warn('sale', e);
    $('sale-stats').innerHTML = '<p class="dim">Couldn\'t read the sale contract right now.</p>';
    return;
  }
  const pct = info.maxUnits ? Number((info.unitsSold * 10000n) / info.maxUnits) / 100 : 0;
  const timeLine = info.status === 'Not started' ? `Opens in ${until(info.startTime)}` : info.status === 'Open' ? `Closes in ${until(info.endTime)}` : info.status;
  $('t-status').textContent = info.status.toLowerCase();
  $('sale-stats').innerHTML = `
    <div class="stat"><span>Price per unit</span><b>${eth(info.priceWei)} ETH</b></div>
    <div class="stat"><span>Runes per unit</span><b>${fmt(info.runesPerUnit)}</b></div>
    <div class="stat"><span>Status</span><b>${esc(info.status)}</b></div>
    <div class="stat"><span>Sold</span><b>${fmt(info.unitsSold)} / ${fmt(info.maxUnits)}</b></div>
    <div class="stat"><span>Max per wallet</span><b>${fmt(info.maxPerWallet)}</b></div>
    <div class="stat"><span>Time</span><b>${esc(timeLine)}</b></div>`;
  $('sale-bar').style.width = pct + '%';
  $('sale-meta').innerHTML = `${pct}% sold · ${fmt(info.count)} allocations · contract ${addrLink(C.SALE_ADDRESS)} on ${esc(C.CHAIN_NAME)}`;

  const perRune = info.runesPerUnit > 0n ? info.priceWei / info.runesPerUnit : 0n;
  $('token-card').innerHTML = `<h3>${esc(info.runeName)}</h3><p class="dim">A Bitcoin Rune · sold in ETH on ${esc(C.CHAIN_NAME)}</p>
    <div class="stats">
      <div class="stat"><span>Fixed price</span><b>${eth(info.priceWei)} ETH</b></div>
      <div class="stat"><span>Per Rune</span><b>${perRune ? eth(perRune, 10) : '—'} ETH</b></div>
      <div class="stat"><span>Runes on sale</span><b>${fmt(info.maxUnits * info.runesPerUnit)}</b></div>
      <div class="stat"><span>Sold</span><b>${pct}%</b></div>
      <div class="stat"><span>Buyers</span><b>${fmt(info.count)}</b></div>
      <div class="stat"><span>Status</span><b>${esc(info.status)}</b></div>
    </div>
    <p class="fine"><a href="#forge">Go to the forge →</a></p>`;

  $('unit-hint').textContent = `(${fmt(info.runesPerUnit)} Runes each, max ${fmt(info.maxPerWallet)})`;
  $('btc-hint').textContent = `(starts with ${info.btcPrefix})`;
  $('btc').placeholder = info.btcPrefix + '…';
  $('units').max = String(info.maxPerWallet);
  updateSum();
  renderAltar();
  if (wallet) renderMine();
}

function updateSum() {
  if (!info) return;
  const u = BigInt(Math.max(0, Math.floor(Number($('units').value) || 0)));
  $('buy-sum').innerHTML = `
    <div class="stat"><span>You pay</span><b>${eth(info.priceWei * u)} ETH</b></div>
    <div class="stat"><span>You get</span><b>${fmt(u * info.runesPerUnit)} Runes</b></div>`;
  $('buy-btn').disabled = !info.isOpen;
  $('buy-btn').textContent = info.isOpen ? 'Buy' : `Sale ${info.status.toLowerCase()}`;
}

async function connect() {
  $('buy-note').textContent = '';
  try {
    wallet = await connectWallet();
    $('connect-btn').hidden = true;
    $('buy-form').hidden = false;
    $('wallet-line').innerHTML = `Connected ${addrLink(wallet.address)} on ${esc(C.CHAIN_NAME)}`;
    updateSum();
    renderMine();
  } catch (e) { $('buy-note').textContent = errText(e); }
}

function checkBtc(a) {
  if (!a.startsWith(info.btcPrefix)) return `Use a Taproot address starting with ${info.btcPrefix}.`;
  if (!isTaproot(a, info.btcPrefix)) return "That isn't a valid Taproot address. Copy it again from your Bitcoin wallet.";
  return '';
}

async function buy() {
  const note = $('buy-note');
  const units = Math.floor(Number($('units').value) || 0);
  const btc = $('btc').value.trim();
  if (units < 1) return (note.textContent = 'Choose at least 1 unit.');
  const bad = checkBtc(btc);
  if (bad) return (note.textContent = bad);
  const btn = $('buy-btn');
  btn.disabled = true;
  try {
    await ensureChain();
    const c = await saleAt(C.SALE_ADDRESS, wallet.signer);
    note.textContent = 'Confirm in your wallet…';
    const tx = await c.buy(units, btc, { value: info.priceWei * BigInt(units) });
    note.innerHTML = `Sent ${txLink(tx.hash)}. Waiting for confirmation…`;
    await tx.wait();
    note.innerHTML = `Done. Your allocation is on Ethereum: ${txLink(tx.hash)}`;
    await refresh();
  } catch (e) {
    note.textContent = errText(e);
  } finally { btn.disabled = !info?.isOpen; }
}

async function renderMine() {
  const el = $('mine');
  try {
    const ids = await sale.allocationsOf(wallet.address);
    if (!ids.length) { el.innerHTML = '<p class="dim">No allocations yet for this wallet.</p>'; return; }
    const rows = await Promise.all(ids.map(async (id) => ({ id, a: await sale.allocation(id), refundable: await sale.canRefund(id) })));
    el.innerHTML = rows.map(({ id, a, refundable }) => {
      const settled = a.settleTxid !== ZERO;
      const st = a.refunded ? 'Refunded' : settled ? `Delivered · ${btcTxLink(a.settleTxid.slice(2))}` : info?.cancelled ? 'Cancelled' : 'Waiting for delivery';
      const act = refundable ? `<button class="btn small" data-refund="${id}">Claim refund</button>`
        : info?.isOpen && !a.refunded ? `<button class="btn small ghost" data-edit="${id}">Change address</button>` : '';
      return `<div class="alloc"><span>#${id}</span><span>${fmt(a.units)} units · ${fmt(a.units * (info?.runesPerUnit || 0n))} Runes</span><code title="${esc(a.btcAddress)}">${esc(short(a.btcAddress))}</code><span>${st}</span>${act}</div>`;
    }).join('');
  } catch (e) { el.innerHTML = `<p class="dim">${esc(errText(e))}</p>`; }
}

async function onMineClick(e) {
  const r = e.target.dataset.refund, ed = e.target.dataset.edit;
  if (r === undefined && ed === undefined) return;
  const note = $('buy-note');
  try {
    await ensureChain();
    const c = await saleAt(C.SALE_ADDRESS, wallet.signer);
    let tx;
    if (r !== undefined) {
      tx = await c.refund(r);
    } else {
      const addr = (prompt(`New Bitcoin Taproot address (starts with ${info.btcPrefix})`) || '').trim();
      if (!addr) return;
      const bad = checkBtc(addr);
      if (bad) return (note.textContent = bad);
      tx = await c.updateBtcAddress(ed, addr);
    }
    note.innerHTML = `Sent ${txLink(tx.hash)}…`;
    await tx.wait();
    note.innerHTML = `Done: ${txLink(tx.hash)}`;
    await refresh();
  } catch (err) { note.textContent = errText(err); }
}

async function renderAltar() {
  if (!lastBlock || !info) return;
  const n = info.count;
  if (n === 0n) { $('altar-pick').textContent = 'The draw starts with the first allocation'; return; }
  const idx = BigInt('0x' + lastBlock.hash) % n;
  try {
    const a = await sale.allocation(idx);
    $('altar-pick').innerHTML = `Allocation #${idx} of ${fmt(n)} · ${addrLink(a.buyer)} · block #${fmt(lastBlock.height)}`;
  } catch { $('altar-pick').textContent = `Allocation #${idx} of ${fmt(n)}`; }
}

window.addEventListener('bw:block', (e) => { lastBlock = e.detail; renderAltar(); });

async function boot() {
  if (!C.SALE_ADDRESS || !ethers.isAddress(C.SALE_ADDRESS)) return notDeployed();
  sale = await saleAt(C.SALE_ADDRESS);
  $('connect-btn').addEventListener('click', connect);
  $('buy-btn').addEventListener('click', buy);
  $('units').addEventListener('input', updateSum);
  $('mine').addEventListener('click', onMineClick);
  if (window.ethereum) window.ethereum.on?.('accountsChanged', () => wallet && connect());
  await refresh();
  setInterval(refresh, 30000);
}
boot();
