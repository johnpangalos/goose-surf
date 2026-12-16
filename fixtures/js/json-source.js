// A nested reviver and an interrupted parse must leave the outer source intact.
T(() => {
  const sources = [];
  JSON.parse('{"one":1,"two":0,"two":2e+2,"three":-0}', function (key, value, context) {
    if (key === 'one') {
      try { JSON.parse('[1,', () => 0); } catch {}
      JSON.parse(' [ 3.000 ] ', (k, v, c) => { if (k) sources.push(c.source); return v; });
      this.three = 0;
    }
    sources.push([key, context.source]);
    return value;
  });
  return sources;
});
T(() => {
  const text = '[123456789012345678901234567890,-0,1.00e+2,"\\u0041",true,null]';
  const values = JSON.parse(text, (k, v, context) => k ? JSON.rawJSON(context.source) : v);
  const wrapped = new Proxy(values[0], {});
  return [JSON.stringify(values), JSON.isRawJSON(wrapped), Object.isFrozen(values[0]),
    JSON.stringify(wrapped), JSON.stringify({x:1}, (k, v) => k === 'x' ? values[1] : v)];
});
T(() => {
  BigInt.prototype.toJSON = function (k) { return k + ':' + this; };
  try { return JSON.stringify([5n, 6n]); } finally { delete BigInt.prototype.toJSON; }
});
