// Fails when two native functions have the same number: node test/rounds/numbers.mjs
// Sessions that work at the same time can both take the next free one, and git merges that quietly.
import { readFileSync, readdirSync } from 'node:fs';
const names = new Map();
for (const f of readdirSync('src').filter(f => f.endsWith('.goose')))
  for (const [, name, id] of readFileSync(`src/${f}`, 'utf8').matchAll(/\bweb_fn\(es, \w+, "([^"]+)", (\d+)/g)) names.set(id, new Set([...names.get(id) ?? [], name]));
const twice = [...names].filter(([, n]) => n.size > 1);
for (const [id, n] of twice) console.log(`FAIL native function number ${id} is taken by ${[...n].join(' and ')}: give one of them another`);
if (!twice.length) console.log(`ok   ${names.size} native function numbers, each taken once`);
process.exit(twice.length ? 1 : 0);
