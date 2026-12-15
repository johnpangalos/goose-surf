// Warm the same record traversal on dense data, then change property
// ordering, interrupt it with getters, and finally change the accumulator type.
T(() => {
  function total(rows, tag) {
    let sum = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.visible && row.tag === tag) sum += row.x * row.y;
      else sum -= row.x;
    }
    return sum;
  }
  const rows = [];
  for (let i = 0; i < 80; i++) rows.push({visible:i%2, tag:'abc', x:i, y:3});
  const result = [total(rows, 'abc'), total(rows, 'def')];
  let reads = 0;
  rows[41] = {tag:'abc', visible:true, x:1, get y() { reads++; rows[43].x = 0; return 5; }};
  rows[44] = {visible:false, get tag() { throw Error('short circuit'); }, x:4};
  result.push(total(rows, ['a','b','c'].join('')), reads);
  function add(data) {
    let s = 0;
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (!row.visible || row.x > 0) s += row.x;
    }
    return s;
  }
  result.push(add(rows));
  rows[74].x = '!';
  result.push(add(rows));
  return result;
});
// A hole can read an inherited value or call an inherited setter. Neither
// scan nor fill may skip the observable access or repeat earlier iterations.
T(() => {
  function scan(a, limit) {
    let sum = 0;
    for (let i = 0; i < limit; i++) {
      if (!a[i]) continue;
      sum += i;
    }
    return sum;
  }
  function fill(a, step, value) {
    let i = 0;
    for (; i < a.length; i += step) a[i] = value;
    return i;
  }
  const a = Array.from({length:39}, (_, i) => i % 9 === 0);
  const out = [scan(a, 35.5), fill(a, 2, 0), scan(a, 39)];
  const proto = Object.create(Array.prototype);
  const log = [];
  Object.defineProperty(proto, 20, {
    get() { log.push('read'); return 1; },
    set(v) { log.push(v); a[28] = v + 1; }
  });
  delete a[20];
  Object.setPrototypeOf(a, proto);
  out.push(scan(a, 39), fill(a, 4, 7), a[28], log);
  return out;
});
