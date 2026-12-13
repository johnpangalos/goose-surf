// Named descriptors and dense slots share the same position in an array.
T(() => {
  const values = [10, 20, 30, 40];
  const events = [];
  let value = 0;
  Object.defineProperty(values, '1', {
    configurable: true, get() { events.push('get'); return value; },
    set(v) { events.push(this === values ? 'set' : 'wrong'); value = v; }
  });
  values[1] = 8;
  const copy = [...values];
  const keys = Object.keys(values);
  Object.defineProperty(values, '1', {value: 21, writable:true});
  const after = [values[1], Object.keys(values), delete values[1]];
  return [events, copy, keys, after, values];
});
T(() => {
  const values = [1,,3];
  const prototype = Object.create(Array.prototype);
  let seen = null;
  Object.defineProperty(prototype, 1, {
    get() { return this[0] + 4; },
    set(x) { seen = [this === values, x]; }
  });
  Object.setPrototypeOf(values, prototype);
  values[1] = 7;
  return [Object.hasOwn(values, 1), seen, values[1], [...values]];
});
T(() => {
  const values = [1,2,3];
  Object.defineProperty(values, 1, {writable: false});
  Object.defineProperty(values, 'length', {writable: false});
  const result = [Reflect.set(values, 1, 0), Reflect.set(values, 0, 7),
    Reflect.set(values, 3, 5), Reflect.defineProperty(values, 4, {value: 6}),
    Reflect.defineProperty(values, 'length', {value: 3})];
  try { values.push(6); } catch (e) { result.push(e.name); }
  return [values, result];
});
T(() => {
  const values = [1,2,3,4];
  Object.defineProperty(values, 2, {configurable: false});
  Object.defineProperty(values, 7, {value:5, configurable:true});
  const prior = [values.length, Object.getOwnPropertyNames(values)];
  const ok = Reflect.defineProperty(values, 'length', {value: 1, writable:false});
  return [prior, ok, values, Reflect.set(values, 'length', 8), delete values[2]];
});
T(() => {
  const a = [1, 2, 3];
  a[45000] = 12;
  a[9000] = 21;
  Object.defineProperty(a, 501, {get(){ return 7; }, enumerable:true, configurable:true});
  delete a[1];
  const before = [a.length, a[0], a[2], a[501], a[9000], a[45000], Object.keys(a)];
  a.length = 8800;
  a.length = 50000;
  return [before, Object.keys(a), a[501], 9000 in a, 45000 in a];
});
