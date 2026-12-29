import { appendFileSync } from 'node:fs';
process.stdin.setRawMode(true);
process.stdin.on('data', (data) => appendFileSync('/tmp/raw.log', JSON.stringify([Date.now(), data.toString()]) + '\n'));
console.log('RAW');
