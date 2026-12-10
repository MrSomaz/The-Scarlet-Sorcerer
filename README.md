# BLOCKWARDEN

A Bitcoin Rune (BLOCK•WARDEN) sold at one fixed ETH price. Allocations are written and settled on Ethereum; Runes are delivered on Bitcoin. Wrapped in a walkable world with live Bitcoin data and a playable platformer.

- `/` — the world: trenches, race, watchtower, forge (the sale), altar, summit, plus a 90-second tour
- `/admin` — deploy and run the sale from your own wallet (close, cancel, withdraw, settle, CSV)
- `/play` — the playable trenches (2D canvas platformer)

Live data: mempool.space and the sale contract. Configure the network and `SALE_ADDRESS` in `world/config.js`.

Contract: `contracts/contracts/RuneSale.sol` (Hardhat). `cd contracts && npm i && npm test`; `npm run build` refreshes `world/runesale.json`.

## Controls

W / ↑ / Space jump · A / ← left · S / ↓ drop · D / → right · Mouse click to cast

Based on The Scarlet Sorcerer by Deyan Stamboliev (MIT, see LICENSE).
