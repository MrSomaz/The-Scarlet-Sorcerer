(() => {
  const C = window.BW_CONFIG || {};
  const MEMPOOL = 'https://mempool.space/api';
  const $ = (id) => document.getElementById(id);
  const state = { netHash: 0, height: 0, avgBlockMs: 600000, lastHash: '', lastTop: 0 };
  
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
  window.BW_FMT = { num: (n, d) => num(n, d), esc };
  const ehs = (h) => num(h / 1e18, 0) + ' EH/s';
  const ago = (ts) => {
    const s = Math.max(0, Date.now() / 1000 - ts);
    if (s < 60) return Math.floor(s) + 's ago';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm ago';
  };
  const getJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });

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
    } catch (e) { console.warn('network', e); }
  }

  // ---------- race ----------
  async function loadRace() {
    try {
      const d = await getJSON(MEMPOOL + '/v1/mining/pools/1w');
      const total = d.blockCount || d.pools.reduce((s, p) => s + p.blockCount, 0);
      const top = d.pools.slice(0, 6);
      const max = top[0].blockCount;
      $('race-list').innerHTML = top.map((p, i) => racer(i + 1, p.name, p.blockCount / max, `${num((p.blockCount / total) * 100, 1)}%`, `${p.blockCount} blocks`)).join('');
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
      window.dispatchEvent(new CustomEvent('bw:block', { detail: { height: newTop, hash: blocks[0].id } }));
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

  // ---------- tour ----------
  const STOPS = [
    ['trenches', 'The trenches. Meet the warden and his Rune, BLOCK•WARDEN. Fight here while the sale runs.'],
    ['race', 'The race. The whole network fights for one block every ten minutes. One of them will etch his Rune.'],
    ['tower', 'The watchtower. Every block lands here live. The etching and every delivery will too.'],
    ['forge', 'The forge. One fixed ETH price for BLOCK•WARDEN. Your allocation and Bitcoin address are written on Ethereum.'],
    ['altar', 'The altar. The newest Bitcoin block hash draws one allocation. Anyone can check it.'],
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
  loadNetwork().then(loadRace);
  loadBlocks();
  setInterval(loadBlocks, 30000);
  setInterval(loadNetwork, 120000);
  setInterval(() => { renderSummit(); }, 60000);
})();
