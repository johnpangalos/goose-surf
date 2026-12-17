// Exercise the context quota without sending multi-megabyte protocol messages.
import assert from 'node:assert/strict';
import { CacheStore } from '../host/cache-store.mjs';

const store = new CacheStore();
const origin = 'https://example.org';
const ask = (owner, op, args) => store.ask(owner, origin, origin, {op, ...args});
const open = owner => ask(owner, 'open', {name:'large'}).value;
const cacheId = open(1);
assert.equal(open(2), cacheId);
const block = 'A'.repeat(4 * 1024 * 1024);
const entry = (path, body = block) => ({
  request:{url:origin + path, method:'GET', headers:[]}, response:{body}, vary:[],
});
const put = (id, entries) => ask(1, 'put', {cacheId:id, entries}).error;
const batch = Array.from({length:7}, (_, i) => entry('/' + i));
assert.equal(put(cacheId, batch), undefined);
assert.equal(put(cacheId, [entry('/0', 'YQ=='), entry('/7'), entry('/8')]), 'QuotaExceededError');
// An over-budget batch must neither replace /0 nor insert /7.
const keys = id => ask(1, 'keys', {cacheId:id}).value.map(k => k.url);
assert.deepEqual(keys(cacheId), batch.map(e => e.request.url));
assert.equal(ask(1, 'match', {cacheId, query:batch[0].request}).value.body.length, block.length);
assert.equal(ask(1, 'unlink', {name:'large'}).value, true);
const other = open(1);
assert.notEqual(cacheId, other);
assert.deepEqual(keys(other), []);
assert.equal(put(other, [entry('/new')]), 'QuotaExceededError');
store.release(2);
assert.equal(put(other, [entry('/new')]), 'QuotaExceededError');
store.release(1);
assert.equal(open(1), other);
assert.equal(put(other, batch), undefined);
store.clear(origin);
assert.equal(put(open(1), batch), undefined);
console.log('Atomic writes, deleted handles, quota reclamation and clearing passed');
