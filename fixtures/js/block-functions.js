// Block functions are lexical. Only ordinary functions in non-strict
// code also get an outer var binding.
T(() => (0, eval)('"use strict"; { let x = typeof helper; async function helper() {} x }'));
T(() => (0, eval)('"use strict"; { function localOnly() {} } typeof localOnly'));
T(() => { 'use strict'; var f = 1; { function f() {} } return f; });
T(() => { var f = 2; { async function f() {} } return f; });
T(() => { var f = 3; switch (1) { case 1: function* f() {} } return f; });
T(() => { { function f() { return 4; } } return f(); });
