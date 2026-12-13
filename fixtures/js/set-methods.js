// Expose an observable set-like object. A fast path must still read all
// three properties before choosing which operand to enumerate.
T(() => {
  const calls = [];
  const other = {
    get size() { calls.push('size'); return 3; },
    get has() { calls.push('has'); return k => k === 4; },
    get keys() { calls.push('keys'); return () => { throw Error('unexpected'); }; }
  };
  const s = new Set([2,4]);
  s[Symbol.iterator] = s.has = s.add = () => { throw Error('unexpected'); };
  return [s.intersection(other), s.difference(other), s.isSubsetOf(other), calls];
});
T(() => {
  // Mutation during has() affects a live intersection, but not the
  // snapshot used to compute a difference.
  function run(method) {
    const s = new Set([1, 2]);
    return s[method]({
      size: 4, keys() {},
      has(n) {
        if (n === 1) { s.delete(2); s.add(3); }
        return n % 2 !== 0;
      }
    });
  }
  return [run('intersection'), run('difference')];
});
T(() => {
  let closed = 0;
  const other = {
    size: 1, has() {},
    *keys() { try { yield 2; yield 2; yield 3; } finally { closed++; } }
  };
  const s = new Set([1, 2]);
  return [s.union(other), s.symmetricDifference(other), s.isDisjointFrom(other),
    s.isSupersetOf(other), closed];
});
