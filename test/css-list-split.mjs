// Run with node test/css-list-split.mjs. Use the same private CSS helpers as the browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = ['2-a-css-values', '2-b-css-properties'].map(name =>
  readFileSync(new URL('../src/web/' + name + '.js', import.meta.url), 'utf8')).join('\n');
const { splitList, splitTypedList } = new Function(source + '\nreturn CSSP;')();
const items = [' \u1680tea ', ' "a,b", steps(3, start), tea\ufeff '];
const expected = [['tea'], ['"a,b"', 'steps(3, start)', 'tea']];
assert.equal(splitList.length, 1);
assert.deepEqual(items.map(splitList), expected);
assert.deepEqual(splitList(items[1], () => assert.fail('extra argument used')), expected[1]);
assert.deepEqual(items.map(splitTypedList), [['\u1680tea'], ['"a,b"', 'steps(3, start)', 'tea\ufeff']]);
console.log('PASS CSS list callbacks');
