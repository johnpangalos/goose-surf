// A conversion can replace a later dense element with an accessor, or
// make a hole visible through the prototype while join is running.
T(() => {
  const a = [{toString() {
    Object.defineProperty(a, 1, {get() { return 'accessor'; }});
    Object.setPrototypeOf(a, {2:'prototype'});
    return 'object';
  }}, 'old', , 4];
  return a.join('/');
});
T(() => {
  const log = [];
  const receiver = new Proxy({0:'a', 2:'b', 3:'c', length:4}, {
    has(target, key) { log.push('has ' + key); return key in target; },
    get(target, key) { log.push('get ' + key); return target[key]; },
    set(target, key, value) { log.push('set ' + key); target[key] = value; return true; },
    deleteProperty(target, key) { log.push('delete ' + key); return delete target[key]; }
  });
  Array.prototype.copyWithin.call(receiver, 1, 0, 3);
  Array.prototype.reverse.call(receiver);
  return [log.slice(), Object.keys(receiver)];
});
T(() => {
  const a = [1, , , 4];
  Object.setPrototypeOf(a, {1:2});
  return Array.prototype.reduce.call(a, (sum, n, i) => {
    if (i === 1) Object.getPrototypeOf(a)[2] = 3;
    return 10 * sum + n;
  });
});
T(() => {
  let calls = 0;
  const a = [3, 1, 2];
  const length = {valueOf() { return ++calls; }};
  try { Object.defineProperty(a, 'length', {value:length}); }
  catch (e) { return [e.name, calls, a.slice()]; }
});
T(() => {
  const arr = [3, , 2, undefined, 1];
  const sorted = arr.toSorted();
  const map = new Proxy(arr, {get(a, key) { return key === 'join' ? null : a[key]; }});
  return [arr.sort(), Object.keys(arr), Object.keys(sorted), Array.prototype.toString.call(map)];
});
// The length is captured before coercing the separator, but the coercion
// can make a previously empty slot observable.
T(() => {
  const a = Array(8193);
  const empty = a.join('🌊-');
  const mutated = a.join({toString() {
    Object.defineProperty(a, 4096, {get() { return 'middle'; }});
    return '';
  }});
  return [empty.length, empty.slice(-6), mutated];
});
T(() => {
  const a = Array(8193);
  const before = a.join('');
  Array.prototype[4000] = 'inherited';
  try { return [before, a.join('')]; } finally { delete Array.prototype[4000]; }
});
