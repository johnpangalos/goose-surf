// A strict WithStatement is an early error, even after a side effect or
// inside a function that will never be called.
function withResult(source) {
  let count = 0;
  try { eval(source); }
  catch (e) { return [e.name, count]; }
  return ['completed', count];
}
const body = 'count++; with ({ n: 7 }) { count += n; }';
T(() => withResult('"use strict"; ' + body));
T(() => withResult('"other"; \'use strict\'\n' + body));
T(() => withResult('"use strict"; count++; function f() { with ({}) {} }'));
T(() => withResult('count++; function f() { "use strict"; with ({}) {} }'));
T(() => withResult('count++; class C { m() { with ({}) {} } }'));
T(() => { 'use strict'; return eval('with ({}) {}'); });
T(() => { class C { m() { return eval('with ({ n: 7 }) { n }'); } } return new C().m(); });
T(() => ({ m() { return eval('with ({ n: 7 }) { n }'); } }).m());
T(() => withResult(body));
T(() => withResult('"use\\x20strict"; ' + body));
T(() => withResult('"use strict" + ""; ' + body));
T(() => withResult('function f() { "use strict"; } class C {} ' + body));
T(() => withResult('"use strict"; count = ({ with: 8 }).with;'));
