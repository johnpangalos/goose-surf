// Explicit resource management: using and await using declarations.

T(() => {
  const log = [];
  {
    using a = { [Symbol.dispose]() { log.push('a'); } };
    using b = { [Symbol.dispose]() { log.push('b'); } };
    log.push('body');
  }
  return log;
});

T(() => {
  const log = [];
  {
    using a = { [Symbol.dispose]() { log.push('a'); } },
          b = { [Symbol.dispose]() { log.push('b'); } };
    log.push('body');
  }
  return log;
});

T(() => {
  let seen;
  {
    using a = null, b = undefined;
    seen = [a, b];
  }
  return seen;
});

T(() => {
  const log = [];
  let err;
  try {
    using a = { [Symbol.dispose]() { log.push('a'); } };
    using b = 42;
    log.push('never');
  } catch (e) { err = e.name; }
  return [err, log];
});

T(() => {
  try {
    using a = { [Symbol.dispose]() { throw 'da'; } };
    using b = { [Symbol.dispose]() { throw 'db'; } };
    throw 'body';
  } catch (e) {
    return [
      e instanceof SuppressedError,
      e.error,
      e.suppressed instanceof SuppressedError,
      e.suppressed.error,
      e.suppressed.suppressed,
    ];
  }
});

T(() => {
  const log = [];
  function f() {
    using a = { [Symbol.dispose]() { log.push('disp'); } };
    return (log.push('ret'), 99);
  }
  return [f(), log];
});

T(() => {
  function f() {
    using a = { [Symbol.dispose]() { throw 'boom'; } };
    return 99;
  }
  try { f(); return 'ok'; } catch (e) { return e; }
});

T(() => {
  const log = [];
  for (let i = 0; i < 3; i++) {
    using a = { [Symbol.dispose]() { log.push('d' + i); } };
    if (i === 0) continue;
    log.push('b' + i);
    if (i === 1) break;
  }
  return log;
});

T(() => {
  const log = [];
  const mk = id => ({ id, [Symbol.dispose]() { log.push('d' + id); } });
  for (using x of [mk(1), mk(2), mk(3)]) {
    log.push('i' + x.id);
    if (x.id === 1) continue;
    if (x.id === 2) break;
  }
  return log;
});

T(() => {
  const log = [];
  switch (1) {
    case 1: {
      using a = { [Symbol.dispose]() { log.push('a'); } };
      log.push('hit');
      break;
    }
    case 2: {
      using b = { [Symbol.dispose]() { log.push('b'); } };
      break;
    }
  }
  return log;
});

T(() => {
  const log = [];
  function* g() {
    using a = { [Symbol.dispose]() { log.push('gen-disp'); } };
    yield 1;
    log.push('never');
  }
  const it = g();
  const r1 = it.next();
  const r2 = it.return(42);
  return [r1.value, r2.value, r2.done, log];
});

T(() => {
  let assignErr;
  {
    using x = null;
    try { x = 1; } catch (e) { assignErr = e.name; }
  }
  return assignErr;
});

T(() => {
  let using = 10;
  using = 20;
  const arr = [];
  for (using of [1, 2]) arr.push(using);
  const of = [[3, 4]];
  for (using of of [0]) arr.push(using);
  return arr;
});

T(() => {
  const bad = [
    'using x = null;',
    'if (true) using x = null;',
    '{ using x; }',
    '{ using {a} = {}; }',
    '{ using let = null; }',
    'for (using x in {}) {}',
    'for (using x = null of [null]) {}',
    'function f() { await using x = null; }',
  ];
  return bad.map(code => {
    try { eval(code); return 'ok'; } catch (e) { return e.name; }
  });
});

(async () => {
  const log = [];
  {
    await using a = { async [Symbol.asyncDispose]() { log.push('a1'); await Promise.resolve(); log.push('a2'); } };
    await using b = { [Symbol.dispose]() { log.push('b-sync'); } };
    await using c = null;
    using d = { [Symbol.dispose]() { log.push('d-sync'); } };
    log.push('body');
  }
  console.log('async1 ' + R(log));

  try {
    await using a = { async [Symbol.asyncDispose]() { throw 'ea'; } };
    await using b = { [Symbol.dispose]() { throw 'eb'; } };
    throw 'ebody';
  } catch (e) {
    console.log('async2 ' + R([
      e instanceof SuppressedError,
      e.error,
      e.suppressed instanceof SuppressedError,
      e.suppressed.error,
      e.suppressed.suppressed,
    ]));
  }

  const rlog = [];
  async function af() {
    await using a = { async [Symbol.asyncDispose]() { await Promise.resolve(); rlog.push('adisp'); } };
    return (rlog.push('aret'), 77);
  }
  const rv = await af();
  console.log('async3 ' + R([rv, rlog]));

  const flog = [];
  for (await using x of [
    { async [Symbol.asyncDispose]() { await Promise.resolve(); flog.push('f1'); } },
    { async [Symbol.asyncDispose]() { await Promise.resolve(); flog.push('f2'); } },
  ]) {
    flog.push('body');
  }
  console.log('async4 ' + R(flog));
})();

// An assignment in the initializer observes the temporal dead zone.
// A closure made while evaluating the iterable keeps the uninitialized
// binding even after the per-iteration binding has been initialized.
T(() => {
  const log = [];
  try { using x = (x = null); } catch (e) { log.push(e.name); }
  let read;
  for (using x of (read = () => x, [null])) {
    log.push(x);
    try { x = null; } catch (e) { log.push(e.name); }
  }
  try { read(); } catch (e) { log.push(e.name); }
  return log;
});
