// Pull the SKY object literal out of index.html and write it to data/sky.json.
// Run once, when splitting the original artifact into a static project.
// Node 20+, no dependencies.
//
//   node scripts/extract-sky.mjs [path/to/index.html]

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'index.html');

// Bracket matching, not a regex: the literal is over a megabyte of nested arrays.
export function extractObjectLiteral(src, declaration) {
  const at = src.indexOf(declaration);
  if (at === -1) throw new Error(`could not find ${declaration}`);
  const open = src.indexOf('{', at);
  if (open === -1) throw new Error(`no object literal after ${declaration}`);

  let depth = 0, inString = null, escaped = false;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (escaped) { escaped = false; continue; }
    if (inString) {
      if (c === '\\') escaped = true;
      else if (c === inString) inString = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { inString = c; continue; }
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return { text: src.slice(open, i + 1), start: open, end: i + 1 };
    }
  }
  throw new Error(`unbalanced literal after ${declaration}`);
}

const html = readFileSync(htmlPath, 'utf8');
const { text } = extractObjectLiteral(html, 'const SKY');
const sky = JSON.parse(text);

for (const key of ['e0', 'names', 'el', 'ty', 'co', 'coN', 'tyN']) {
  if (!(key in sky)) throw new Error(`SKY is missing ${key}`);
}
const n = sky.names.length;
if (sky.el.length !== n * 7) throw new Error(`el holds ${sky.el.length} numbers, expected ${n * 7}`);
if (sky.ty.length !== n || sky.co.length !== n) throw new Error('ty/co length does not match names');

mkdirSync(resolve(root, 'data'), { recursive: true });
writeFileSync(resolve(root, 'data/sky.json'), JSON.stringify(sky));
writeFileSync(resolve(root, 'data/meta.json'), JSON.stringify({
  generated: new Date(sky.e0).toISOString(),
  count: n,
  source: 'Original artifact snapshot'
}));

console.log(`extracted ${n} satellites, epoch ${new Date(sky.e0).toISOString()}`);
console.log(`data/sky.json ${(JSON.stringify(sky).length / 1e6).toFixed(2)} MB`);
