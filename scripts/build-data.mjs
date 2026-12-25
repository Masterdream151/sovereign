// Compiles the lichess-org/chess-openings tables (CC0) and packs Stockfish into one worker file.
import { Chess } from 'chess.js';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
const [eco, sf] = process.argv.slice(2);
const cyrb = (s) => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); };
const epd = (c) => c.fen().split(' ').slice(0, 4).join(' ');
const names = [], ni = new Map(), lines = [], keys = [], book = new Set();
for (const f of 'abcde') for (const row of readFileSync(`${eco}/${f}.tsv`, 'utf8').trim().split('\n').slice(1)) {
  const [code, name, pgn] = row.split('\t');
  const c = new Chess(); const san = pgn.replace(/\d+\.+\s*/g, '').trim().split(/\s+/);
  for (const m of san) { c.move(m); book.add(cyrb(epd(c))); }
  if (!ni.has(name)) { ni.set(name, names.length); names.push(name); }
  lines.push([code, ni.get(name), san.join(' ')]); keys.push(cyrb(epd(c)));
}
const k = new Set(keys);
mkdirSync('src/data', { recursive: true });
writeFileSync('src/data/eco.json', JSON.stringify({ names, lines, keys, book: [...book].filter((h) => !k.has(h)) }));
console.log('openings', lines.length, 'names', names.length, 'book positions', book.size);
mkdirSync('public/engine', { recursive: true });
let js = readFileSync(`${sf}/stockfish.wasm.js`, 'utf8');
const hook = 'locateFile:function(e){return e}';
if (!js.includes(hook)) throw new Error('hook missing');
js = js.replace(hook, hook + ',wasmBinary:self.__sfwasm');
const b64 = readFileSync(`${sf}/stockfish.wasm`).toString('base64');
writeFileSync('public/engine/stockfish.js', `/* Stockfish 10 (WebAssembly), GPL-3.0. Source: https://github.com/niklasf/stockfish.js\n   The WebAssembly module is embedded below so the engine is a single file. */\nself.__sfwasm=(function(s){var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a})("${b64}");\n${js}`);
copyFileSync(`${sf}/Copying.txt`, 'public/engine/COPYING.txt');
