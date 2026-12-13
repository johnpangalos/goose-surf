// Pass the same values through closures, property descriptors, holes and maps.
T(() => {
  const values = [null, undefined, -0, 0, true, false, NaN, -NaN, Infinity, -Infinity,
    Number.MIN_VALUE, -Number.MAX_VALUE, Symbol('s'), 12345678901234567890123n, 'a', {}, () => 1];
  const map = new Map, a = [], o = {};
  const read = x => () => x;
  for (const [i,v] of values.entries()) {
    Object.defineProperty(o, 'p'+i, {value:v, configurable:true});
    a[2*i] = read(v);
    map.set(v, i);
  }
  return [map.size, values.every((v,i) =>
    Object.is(v, o['p'+i]) && !(2*i+1 in a) && Object.is(v, a[2*i]()) && map.has(v)),
    map.get(-0), map.get(NaN), map.get(12345678901234567890122n + 1n)];
});
// A pending iterator can outlive both clear() and the last deletion.
// Keep other maps live while the key index grows several times.
T(() => {
  const m = new Map([[0,1],[2,3]]), other = new Map;
  const seen = m.entries(), fresh = m.keys();
  const first = seen.next().value;
  m.clear();
  for (let i=0; i<1200; ++i) {
    other.set(i, i + 1);
    m.set(i, i);
    m.delete(i);
  }
  m.set(77, 12);
  for (let i=0; i<1200; i+=2) other.delete(i);
  return [first, seen.next(), fresh.next(), m.size, other.size,
    [...other].every(([k,v]) => k%2 === 1 && v === k + 1)];
});
T(() => {
  const trace=[], s = new Set([1,2,3]);
  s.forEach(v => {
    trace.push(v);
    if (v === 1) { s.clear(); s.add(4); s.add(5); }
    if (v === 4) { s.delete(5); s.add(6); }
  });
  return [trace, [...s]];
});
// Verify a lazy accessor name, then switch between data and accessor values.
T(() => {
  const field = Symbol('a'), o = { get [field]() { return 7; } };
  const getter = Object.getOwnPropertyDescriptor(o,field).get;
  Object.defineProperty(o, field, {value:-0});
  const old = o[field];
  Object.defineProperty(o, field, {get:getter});
  Object.defineProperty(o, field, {enumerable:false});
  return [old, getter.name, o[field], Object.keys(o)];
});
