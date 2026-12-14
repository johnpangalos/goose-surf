T(() => /(\d+)-(\d+)/.exec('a 12-34 b'));
T(() => { const m = /(?<y>\d{4})-(?<m>\d\d)/.exec('on 2024-05'); return [m.index, m.groups.y, m.groups.m, m.input]; });
T(() => 'aBc'.match(/b/i).index);
T(() => 'a1b22c333'.match(/\d+/g));
T(() => 'abc'.match(/x/g));
T(() => [...'a1b2'.matchAll(/([a-z])(\d)/g)].map(m => [m[0], m[1], m[2], m.index]));
T(() => 'John Smith'.replace(/(\w+)\s(\w+)/, '$2, $1 $$ $& $0'));
T(() => 'x1y2'.replace(/(?<l>[a-z])(?<n>\d)/g, '$<n>$<l>'));
T(() => 'abc'.replace(/b/, (m, o, s) => `[${m}${o}${s}]`));
T(() => 'a,b;c'.split(/[,;]/));
T(() => ['foobar'.match(/foo(?=bar)/)[0], 'foobaz'.match(/foo(?!bar)/)[0], 'price $42'.match(/(?<=\$)\d+/)[0], 'a1 b2'.match(/(?<!a)\d/)[0]]);
T(() => ['aaa'.match(/a*?/)[0], 'aaa'.match(/a+?/)[0], 'aaa'.match(/a{2}/)[0], 'aaaa'.match(/a{2,3}/)[0], 'aaaa'.match(/a{2,}?/)[0]]);
T(() => [/^b/m.test('a\nb'), /^b/.test('a\nb'), /a.b/.test('a\nb'), /a.b/s.test('a\nb'), /\bfoo\b/.test('a foo b'), /\Bo/.test('foo')]);
T(() => [/(a)\1/.test('aa'), /(?<q>['"]).*?\k<q>/.exec('x "y\' z" w')[0], /(?:ab)+/.exec('ababx')[0]]);
T(() => { const r = /a/g; const s = 'aXa'; return [r.test(s), r.lastIndex, r.test(s), r.lastIndex, r.test(s), r.lastIndex]; });
T(() => { const r = /a/y; r.lastIndex = 1; return [r.test('ba'), r.lastIndex, r.test('ba')]; });
T(() => [String(/a\/b/gi), /x/gimsuy.flags, new RegExp('a/b').source, new RegExp('').source, new RegExp(/x/g, 'i').flags]);
T(() => [/[\d-x]+/.exec('1-x')[0], /[^\w\s]/.exec('ab !')[0], /[\]]/.test(']'), /[a-c-e]+/.exec('a-e')[0], /[\b]/.test('\b')]);
T(() => ['😀'.match(/./u)[0].length, '😀'.match(/./)[0].length, /\u{1F600}/u.test('😀'), /^[😀]$/u.test('😀')]);
T(() => [/(z)((a+)?(b+)?(c))*/.exec('zaacbbbcac')]);
T(() => [/(?:)/.exec('a')[0], /a|ab/.exec('abc')[0], /((a)|(ab))((c)|(bc))/.exec('abc')]);
T(() => new RegExp('['));
T(() => new RegExp('a', 'gg'));
T(() => [/\x41B\t\cA/.test('AB\t\x01'), /[\s\S]/.test('\n'), /\0/.test('\0'), /a{,2}/.test('a{,2}')]);
T(() => ['aXbxc'.split(/x/i), ''.split(/x/), ''.split(''), 'abc'.split(/(?:)/)]);
T(() => ['abc'.search(/c/), 'abc'.search(/z/), 'x'.replace(/y/, 'z'), 'aaa'.replace(/a/g, ''), 'abc'.replace(/(?=b)/g, '-')]);
T(() => ['ÀÉ'.match(/[à-é]/gi), /ſ/i.test('s')]);
T(() => [/^(?:\+|-)?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test('-12.5E+3'), /^[\w.+-]+@[\w-]+\.[\w.]+$/.test('a.b+c@d-e.co.uk')]);
T(() => /^(a+)+$/.test('aaaaaaaaaaaaaaaaaaaaaa'));
T(() => 'x'.repeat(50000).replace(/x/g, 'yy').length);
T(() => ('a'.repeat(20000) + 'b').match(/(?:a|c)*b/)[0].length);
T(() => ('a'.repeat(50000) + 'b').match(/[^b]*b/)[0].length);
// Branches can start at different positions, consume nothing, or start with
// a supplementary character. Sticky matches must stay at the requested index.
T(() => {
  const sticky = /(?:[a-z]+|💡)/uy;
  sticky.lastIndex = 1;
  const miss = sticky.exec('  x💡');
  sticky.lastIndex = 3;
  const hit = sticky.exec('  x💡');
  return [miss, hit.index, sticky.lastIndex, 'a💡X'.match(/(?:-?\d+|💡|x)/igu),
    'yy'.search(/(?:^z|y$)/), 'x'.match(/(?:z|)/g),
    'a\nZ'.search(/(?:^b|^z)/im), ' !3'.search(/[+-]?(?:\.\d+|\d+)/)];
});
