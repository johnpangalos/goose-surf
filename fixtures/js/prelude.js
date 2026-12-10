function R(v, d) {
  d = d || 0;
  if (v === null) return 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v);
  if (typeof v === 'symbol') return v.toString();
  if (typeof v === 'function') return 'fn:' + v.name;
  if (typeof v !== 'object') return String(v);
  if (d > 4) return '...';
  if (Array.isArray(v)) { var o = []; for (var i = 0; i < v.length; i++) o.push(i in v ? R(v[i], d + 1) : '<hole>'); return '[' + o.join(',') + ']'; }
  if (v instanceof Error) return v.name + ':' + v.message;
  if (v instanceof Map) return 'Map' + R([...v], d + 1);
  if (v instanceof Set) return 'Set' + R([...v], d + 1);
  return '{' + Object.keys(v).map(k => k + ':' + R(v[k], d + 1)).join(',') + '}';
}
var caseNo = 0;
function T(f) {
  caseNo++;
  var n = caseNo;
  try { console.log(n + ' ' + R(f())); } catch (e) { console.log(n + ' THROW ' + (e && e.name)); }
}
