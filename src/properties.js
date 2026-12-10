import data from './data/asset-pack.js';
import loadFiles from './preload.js';
import createTimer from './util/Timer.js';

const GAME = {
  WIDTH: 1296,
  HEIGHT: 720,
  DEBUG: false,
  PAUSE: false,
  MOUSE: { x: 0, y: 0, pressed: false, onMenu: false },
  KEYBOARD: new Set(),
  TIMER: new createTimer(),
  MUTE: true,
  VOLUME: 0.4,
  SCORE: 0,
  HIGHSCORE: Number(localStorage.getItem('bw-highscore')) || 0,
  GAMEOVER: false,
  showFps: false,
  showStats: false,
  immortal: false,
  BTC_HEIGHT: 0
};
// live Bitcoin tip height for the HUD (mempool.space public API)
function pollTip() {
  fetch('https://mempool.space/api/blocks/tip/height')
    .then(r => r.text()).then(t => { const n = Number(t); if (n) GAME.BTC_HEIGHT = n; })
    .catch(() => { });
}
pollTip();
setInterval(pollTip, 60000);
const ASSETS = loadFiles(data);
const DATA = data.spritesheets;

export {
  GAME,
  ASSETS,
  DATA,
};