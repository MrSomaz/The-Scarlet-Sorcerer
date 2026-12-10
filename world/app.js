(() => {
  const C = window.BW_CONFIG || {};
  const MEMPOOL = 'https://mempool.space/api';
  const $ = (id) => document.getElementById(id);
  const state = { netHash: 0, height: 0, avgBlockMs: 600000, lastHash: '', lastTop: 0 };
  const fleetKey = 'bw-fleet';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
  const usd = (n) => {
    n = Number(n);
    if (!isFinite(n)) return '—';
    if (n >= 1e9) return '$' + num(n / 1e9, 2) + 'B';
    if (n >= 1e6) return '$' + num(n / 1e6, 2) + 'M';
    if (n >= 1e3) return '$' + num(n / 1e3, 1) + 'K';
    if (n >= 1) return '$' + num(n, 2);
    return '$' + n.toPrecision(3);
  };
  const ehs = (h) => num(h / 1e18, 0) + ' EH/s';
  const ago = (ts) => {
    const s = Math.max(0, Date.now() / 1000 - ts);
    if (s < 60) return Math.floor(s) + 's ago';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm ago';
  };
  const getJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const isMint = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

  // ---------- warden status ----------
  $('t-status').textContent = C.MINING_LIVE ? `mining · ${num(C.RENTED_PHS, 2)} PH/s` : 'not mining yet';
  if (C.X_URL) $('x-link').innerHTML = `· <a href="${esc(C.X_URL)}" target="_blank" rel="noopener">X</a>`;

  // ---------- network ----------
  async function loadNetwork() {
    try {
      const [hr, diff, tip] = await Promise.all([
        getJSON(MEMPOOL + '/v1/mining/hashrate/3d'),
        getJSON(MEMPOOL + '/v1/difficulty-adjustment'),
        fetch(MEMPOOL + '/blocks/tip/height').then((r) => r.text()),
      ]);
      state.netHash = hr.currentHashrate;
      state.height = Number(tip);
      state.avgBlockMs = diff.timeAvg || 600000;
      $('t-height').textContent = '#' + num(state.height);
      $('t-hash').textContent = ehs(state.netHash);
      const ch = diff.difficultyChange;
      $('t-retarget').textContent = `${num(diff.remainingBlocks)} blocks · ${ch >= 0 ? '+' : ''}${num(ch, 2)}%`;
      renderSummit();
      renderCalc();
    } catch (e) { console.warn('network', e); }
  }

  // ---------- trenches: token ----------
  async function loadToken() {
    const el = $('token-card');
    if (!C.TOKEN_CA) {
      el.innerHTML = `<h3>$BLOCKWARDEN</h3>
        <div class="pending">The contract isn't live yet. When it launches, this card shows its price, volume and every trade feeding the hoard.</div>
        <h4>Where the hoard goes</h4>
        <ul class="rules" style="list-style:none;display:grid;gap:6px"><li>Trading fees fill the hoard.</li><li>The hoard rents SHA-256 hashrate.</li><li>The hashrate hunts a block for $BLOCKWARDEN holders.</li></ul>`;
      return;
    }
    try {
      const pairs = await getJSON('https://api.dexscreener.com/tokens/v1/solana/' + encodeURIComponent(C.TOKEN_CA));
      const p = (pairs || []).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
      if (!p) throw new Error('no pair');
      const t = p.txns?.h24 || {};
      el.innerHTML = `${tokHead(p)}
        <div class="stats">
          <div class="stat"><span>Price</span><b>${usd(p.priceUsd)}</b></div>
          <div class="stat"><span>Market cap</span><b>${usd(p.marketCap ?? p.fdv)}</b></div>
          <div class="stat"><span>24h volume</span><b>${usd(p.volume?.h24)}</b></div>
          <div class="stat"><span>24h buys</span><b>${num(t.buys || 0)}</b></div>
          <div class="stat"><span>24h sells</span><b>${num(t.sells || 0)}</b></div>
          <div class="stat"><span>Liquidity</span><b>${usd(p.liquidity?.usd)}</b></div>
        </div>
        <p class="fine">CA <code>${esc(C.TOKEN_CA)}</code> · <a href="${esc(p.url)}" target="_blank" rel="noopener">chart</a></p>`;
    } catch (e) {
      el.innerHTML = `<h3>$BLOCKWARDEN</h3><div class="pending">No trading pair found yet for <code>${esc(C.TOKEN_CA)}</code>.</div>`;
    }
  }
  const tokHead = (p) => `<div class="tok">${p.info?.imageUrl ? `<img src="${esc(p.info.imageUrl)}" alt="">` : ''}<div><h3>${esc(p.baseToken?.name)}</h3><span class="dim">$${esc(p.baseToken?.symbol)}</span></div></div>`;

  // ---------- race ----------
  async function loadRace() {
    try {
      const d = await getJSON(MEMPOOL + '/v1/mining/pools/1w');
      const total = d.blockCount || d.pools.reduce((s, p) => s + p.blockCount, 0);
      const top = d.pools.slice(0, 6);
      const max = top[0].blockCount;
      const me = C.MINING_LIVE && state.netHash ? (C.RENTED_PHS * 1e15) / state.netHash : 0;
      $('race-list').innerHTML = top.map((p, i) => racer(i + 1, p.name, p.blockCount / max, `${num((p.blockCount / total) * 100, 1)}%`, `${p.blockCount} blocks`)).join('')
        + `<div class="racer me"><span class="rk">—</span><span class="nm">BLOCKWARDEN</span><span class="tr"><span class="fl" data-w="${me > 0 ? Math.max((me / (max / total)) * 100, 0.5) : 0}" style="display:block"></span></span><span class="sh">${me > 0 ? num(me * 100, 4) + '%' : 'warming up'}</span></div>`;
      requestAnimationFrame(() => document.querySelectorAll('#race-list .fl').forEach((f) => (f.style.width = f.dataset.w + '%')));
    } catch (e) { $('race-list').innerHTML = '<p class="dim">The race feed is unreachable right now.</p>'; }
  }
  const racer = (rk, name, frac, share, title) => `<div class="racer" title="${esc(title)}"><span class="rk">${rk}</span><span class="nm">${esc(name)}</span><span class="tr"><span class="fl" data-w="${frac * 100}" style="display:block"></span></span><span class="sh">${share}</span></div>`;

  // ---------- watchtower ----------
  async function loadBlocks() {
    try {
      const blocks = await getJSON(MEMPOOL + '/v1/blocks');
      const newTop = blocks[0].height;
      $('blocks').innerHTML = blocks.slice(0, 8).map((b) => `<div class="blk${b.height > state.lastTop && state.lastTop ? ' new' : ''}">
        <div class="h">#${num(b.height)}</div>
        <div>${esc(b.extras?.pool?.name || 'Unknown')}</div>
        <div class="dim">${num(b.tx_count)} tx · ${b.extras?.reward ? num(b.extras.reward / 1e8, 3) + ' BTC' : ''}</div>
        <div class="dim">${ago(b.timestamp)}</div></div>`).join('');
      state.lastTop = newTop;
      state.lastHash = blocks[0].id;
      if (newTop > state.height) { state.height = newTop; $('t-height').textContent = '#' + num(newTop); renderSummit(); }
      renderAltar();
    } catch (e) { $('blocks').innerHTML = '<p class="dim">The watchtower feed is unreachable right now.</p>'; }
  }

  // ---------- summit ----------
  function renderSummit() {
    if (!state.height) return;
    const left = Math.max(0, 1_000_000 - state.height);
    $('sum-left').textContent = num(left);
    $('sum-bar').style.width = (state.height / 1_000_000) * 100 + '%';
    const eta = new Date(Date.now() + left * state.avgBlockMs);
    $('sum-eta').textContent = eta.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  // ---------- harbour ----------
  const priceEl = $('h-price');
  priceEl.value = C.PRICE_PER_PH_DAY_USD || 55;
  ['h-phs', 'h-days', 'h-price'].forEach((id) => $(id).addEventListener('input', renderCalc));
  function renderCalc() {
    const phs = Math.max(0, Number($('h-phs').value) || 0);
    const days = Math.max(1, Math.floor(Number($('h-days').value) || 1));
    const price = Math.max(0, Number(priceEl.value) || 0);
    if (!state.netHash) { $('calc-out').innerHTML = '<p class="dim">Waiting for network data…</p>'; return; }
    const share = (phs * 1e15) / state.netHash;
    const blocks = (days * 86400000) / state.avgBlockMs;
    const chance = 1 - Math.pow(1 - share, blocks);
    const oneIn = chance > 0 ? Math.round(1 / chance) : Infinity;
    $('calc-out').innerHTML = `
      <div class="stat"><span>Share of network</span><b>${(share * 100).toPrecision(3)}%</b></div>
      <div class="stat"><span>Chance in ${days}d</span><b>${(chance * 100).toPrecision(3)}%</b></div>
      <div class="stat"><span>Roughly 1 in</span><b>${isFinite(oneIn) ? num(oneIn) : '—'}</b></div>
      <div class="stat"><span>Est. cost</span><b>${usd(phs * days * price)}</b></div>`;
  }

  async function lookup() {
    const ca = $('ca').value.trim();
    const out = $('coin-out');
    if (!isMint(ca)) { out.innerHTML = '<p class="err">That doesn\'t look like a Solana mint address.</p>'; return; }
    out.innerHTML = '<p class="dim">Looking it up…</p>';
    try {
      const pairs = await getJSON('https://api.dexscreener.com/tokens/v1/solana/' + encodeURIComponent(ca));
      const p = (pairs || []).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
      if (!p) { out.innerHTML = '<p class="err">No trading pair found for that coin.</p>'; return; }
      state.coin = { ca, name: p.baseToken?.name, symbol: p.baseToken?.symbol, img: p.info?.imageUrl || '' };
      out.innerHTML = `${tokHead(p)}<div class="stats"><div class="stat"><span>Market cap</span><b>${usd(p.marketCap ?? p.fdv)}</b></div><div class="stat"><span>24h volume</span><b>${usd(p.volume?.h24)}</b></div><div class="stat"><span>Liquidity</span><b>${usd(p.liquidity?.usd)}</b></div></div>`;
      $('hire-btn').textContent = `Hire him for $${p.baseToken?.symbol}`;
      updateHire();
    } catch (e) { out.innerHTML = '<p class="err">Couldn\'t reach the coin data. Try again.</p>'; }
  }
  $('ca-go').addEventListener('click', lookup);
  $('ca').addEventListener('keydown', (e) => e.key === 'Enter' && lookup());

  function updateHire() {
    const btn = $('hire-btn');
    if (C.HARBOUR_OPEN) { $('hire-note').textContent = ''; return; }
    btn.textContent = state.coin ? `Mark $${state.coin.symbol} for the first voyage` : 'Hire him';
    $('hire-note').textContent = 'Hiring with SOL opens when the first rigs go live. Marked coins are saved on this device and enter the altar draw.';
  }
  $('hire-btn').addEventListener('click', () => {
    if (!state.coin) { $('ca').focus(); return; }
    const fleet = getFleet();
    if (!fleet.find((c) => c.ca === state.coin.ca)) fleet.push(state.coin);
    localStorage.setItem(fleetKey, JSON.stringify(fleet));
    renderFleet(); renderAltar();
    $('hire-note').textContent = `$${state.coin.symbol} is in your fleet.`;
  });
  const getFleet = () => { try { return JSON.parse(localStorage.getItem(fleetKey)) || []; } catch { return []; } };
  function renderFleet() {
    const f = getFleet();
    $('fleet').innerHTML = f.length ? f.map((c) => `<span class="chip">${c.img ? `<img src="${esc(c.img)}" alt="">` : ''}$${esc(c.symbol)}<button data-ca="${esc(c.ca)}" title="Remove">×</button></span>`).join('') : '<p class="dim">No coins yet. Look one up above.</p>';
  }
  $('fleet').addEventListener('click', (e) => {
    const ca = e.target.dataset?.ca; if (!ca) return;
    localStorage.setItem(fleetKey, JSON.stringify(getFleet().filter((c) => c.ca !== ca)));
    renderFleet(); renderAltar();
  });

  // ---------- altar ----------
  function renderAltar() {
    if (!state.lastHash) return;
    $('altar-hash').textContent = state.lastHash;
    const f = getFleet();
    if (!f.length) { $('altar-pick').textContent = 'Add coins in the harbour to enter the draw'; return; }
    const idx = Number(BigInt('0x' + state.lastHash) % BigInt(f.length));
    $('altar-pick').textContent = `$${f[idx].symbol}  (entry ${idx + 1} of ${f.length})`;
  }

  // ---------- tour ----------
  const STOPS = [
    ['trenches', 'The trenches. Every trade of $BLOCKWARDEN pays his hoard, and the hoard rents hashrate.'],
    ['race', 'The race. The whole network fights for one block every ten minutes. He enters with rented SHA-256 power.'],
    ['tower', 'The watchtower. Every block lands here live: height, miner, reward.'],
    ['harbour', 'The harbour. Paste any Solana coin and see its odds. Its block would go to its holders and traders.'],
    ['altar', 'The altar. The newest Bitcoin block hash picks the winners. Anyone can check the draw.'],
    ['summit', 'The summit. Block 1,000,000 waits at the top. He is climbing.'],
  ];
  const TOUR_MS = 90000, STEP = TOUR_MS / STOPS.length;
  let tourRAF = 0, tourStart = 0, tourIdx = -1;
  function startTour() {
    $('tour').hidden = false; tourStart = performance.now(); tourIdx = -1;
    cancelAnimationFrame(tourRAF); tourRAF = requestAnimationFrame(tick);
  }
  function stopTour() {
    cancelAnimationFrame(tourRAF); $('tour').hidden = true;
    document.querySelectorAll('.stop.lit').forEach((s) => s.classList.remove('lit'));
  }
  function tick(now) {
    const t = now - tourStart;
    if (t >= TOUR_MS) { stopTour(); document.getElementById('top').scrollIntoView(); return; }
    const i = Math.floor(t / STEP);
    if (i !== tourIdx) {
      tourIdx = i;
      const [id, text] = STOPS[i];
      document.querySelectorAll('.stop.lit').forEach((s) => s.classList.remove('lit'));
      const sec = document.getElementById(id); sec.classList.add('lit'); sec.scrollIntoView({ behavior: 'smooth' });
      $('tour-step').textContent = String(i + 1).padStart(2, '0');
      $('tour-text').textContent = text;
    }
    const pct = (t / TOUR_MS) * 100;
    $('tour-fill').style.width = pct + '%';
    $('tour-walker').style.left = pct + '%';
    tourRAF = requestAnimationFrame(tick);
  }
  $('tour-btn').addEventListener('click', startTour);
  $('tour-stop').addEventListener('click', stopTour);

  // ---------- boot ----------
  renderFleet(); updateHire(); loadToken();
  loadNetwork().then(loadRace);
  loadBlocks();
  setInterval(loadBlocks, 30000);
  setInterval(loadNetwork, 120000);
  setInterval(() => { renderSummit(); }, 60000);
})();
