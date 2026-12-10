// Writes ABI + bytecode for the web app (deploy page + sale page).
const fs = require('fs');
const a = require('./artifacts/contracts/RuneSale.sol/RuneSale.json');
fs.writeFileSync('../world/runesale.json', JSON.stringify({ abi: a.abi, bytecode: a.bytecode }));
console.log('wrote world/runesale.json', a.bytecode.length / 2 - 1, 'bytes');
