// BLOCKWARDEN — edit these values by hand, then redeploy.
window.BW_CONFIG = {
  // $BLOCKWARDEN Solana contract address. Leave '' until the token is live.
  TOKEN_CA: '',
  // X / Twitter profile URL (optional)
  X_URL: '',
  // Turn on only when real hashrate is rented and pointed at a solo pool.
  MINING_LIVE: false,
  // Hashrate currently rented for the warden, in PH/s (shown in the race).
  RENTED_PHS: 0,
  // Solo pool + Bitcoin address the warden mines to (shown when MINING_LIVE).
  POOL_NAME: '',
  WARDEN_BTC_ADDRESS: '',
  // Harbour: allow coins to hire him (payments). Keep false until the payment backend exists.
  HARBOUR_OPEN: false,
  // Rough market price of SHA-256 hashrate, USD per PH/s per day. Editable in the harbour.
  PRICE_PER_PH_DAY_USD: 55,
};
