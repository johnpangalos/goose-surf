import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [upstream, executable = './out/utf8_chunks'] = process.argv.slice(2);
if (!upstream) throw new Error('Usage: node verify.mjs /path/to/pinned/kitesurf [executable]');
const { forEachUtf8Chunk } = await import(pathToFileURL(resolve(upstream, 'packages/engine/src/utf8-chunks.ts')));
const exec = resolve(executable);
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function run(text, limit) {
  const size = Buffer.alloc(4);
  size.writeUInt32LE(limit);
  const input = Buffer.concat([size, Buffer.from(text, 'utf16le')]);
  const result = spawnSync(exec, [], { input, maxBuffer: 16 * 1024 * 1024, timeout: 5000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, String(result.stderr));
  const output = result.stdout;
  const actual = [];
  for (let cursor = 0; cursor < output.length;) {
    assert.ok(cursor + 4 <= output.length);
    const length = output.readUInt32LE(cursor);
    cursor += 4;
    assert.ok(length > 0 && cursor + length <= output.length);
    const chunk = output.subarray(cursor, cursor + length);
    decode.decode(chunk);
    actual.push(chunk);
    cursor += length;
  }
  const expected = [];
  forEachUtf8Chunk(text, limit, chunk => expected.push(Buffer.from(chunk)));
  assert.deepEqual(actual, expected);
  assert.deepEqual(Buffer.concat(actual), Buffer.from(new TextEncoder().encode(text)));
}

const fixed = ['', 'hello', '\0a\n\ufeff', 'a😀é😀😀b\ud800c𝔽\udc00'.repeat(3),
  '\ud800\ud800\udc00\udc00', '\x7f\x80\u07ff\u0800\ud7ff\ue000\uffff\u{10ffff}',
  '<p>' + 'a'.repeat(32764) + '😀é漢</p>',
  'λ😀\udc00'.repeat(60000)];
const limits = [0, 1, 2, 3, 4, 5, 7, 64, 32768];
let count = 0;
for (const input of fixed) {
  for (const limit of (input.length > 10000 ? [4096, 32768] : limits)) {
    run(input, limit);
    count++;
  }
}
let seed = 0xd11f987a;
function next() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed;
}
for (let i = 0; i < 250; i++) {
  let text = '';
  for (let j = 0, n = next() % 147; j < n; j++) {
    text += String.fromCharCode((j % 4 === 0) ? 0xd800 + (next() % 2048) : next() >>> 16);
  }
  run(text, next() % 99);
  count++;
}
for (const input of [Buffer.alloc(0), Buffer.alloc(5), Buffer.alloc(4194310)]) {
  const result = spawnSync(exec, [], { input, timeout: 5000 });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout.length, 0);
}
console.log(`${count} byte-for-byte matches to Kitesurf and TextEncoder; 3 malformed inputs rejected`);
