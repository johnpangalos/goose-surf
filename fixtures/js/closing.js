const TRY = f => { try { console.log(f()); } catch (e) { console.log('THROW', e && e.message); } };
const source = log => ({ [Symbol.iterator]() { let i = 0; return { next() { if (i === 3) throw new Error('next'); return { value: i++, done: false }; }, return() { log.push('closed'); return {}; } }; } });
for (const body of [x => { throw new Error('body'); }, x => { if (x === 1) throw new Error('one'); }, x => {}]) {
  const log = [];
  TRY(() => { for (const x of source(log)) body(x); });
  console.log(String(log));
}
{ const log = []; TRY(() => { for (const { [q()]: z } of source(log)); }); console.log(String(log)); }
function q() { throw new Error('q'); }
{ const log = []; TRY(() => { outer: for (const a of source(log)) for (const b of source(log)) { if (b === 1) continue outer; if (a === 2) break outer; } }); console.log(String(log)); }
{ const log = []; TRY(() => { try { for (const a of source(log)) { try { throw new Error('in'); } finally { log.push('fin'); } } } catch (e) { log.push(e.message); } for (const b of source(log)) return 'done'; }); console.log(String(log)); }
function* gen(log) { for (const x of source(log)) yield x; }
{ const log = []; const g = gen(log); g.next(); console.log(JSON.stringify(g.return(7)), String(log)); }
{ const log = []; const g = gen(log); g.next(); TRY(() => g.throw(new Error('thrown'))); console.log(String(log)); }
const later = log => ({ [Symbol.asyncIterator]() { let i = 0; return { next() { return Promise.resolve({ value: i++, done: i > 4 }); }, return() { log.push('ret'); return new Promise(r => Promise.resolve().then(() => Promise.resolve()).then(() => { log.push('closed'); r({}); })); } }; } });
(async () => {
  const log = [];
  for await (const x of later(log)) break;
  log.push('after');
  try { for await (const x of later(log)) throw new Error('q'); } catch (e) { log.push(e.message); }
  const f = async () => { for await (const x of later(log)) return 5; };
  log.push(await f());
  let n = 0;
  for await (const x of later(log)) n += x;
  log.push(n);
  console.log(String(log));
})();
