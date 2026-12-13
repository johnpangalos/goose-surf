T(() => {
  const re = /(?:(?<x>a)|(?<y>b)|(?<x>c))(?<tail>d)/du;
  const capture = s => {
    const m = re.exec(s);
    return [m.groups, m.indices.groups, m.indices.groups.tail === m.indices[4]];
  };
  return [capture('ad'), capture('bd'), capture('cd')];
});
T(() => {
  const s = '𝌆';
  const low = /\udf06/u;
  const next = /./gu;
  next.lastIndex = 1;
  return [low.exec(s), s.split(low), next.exec(s).index, next.lastIndex];
});
T(() => {
  const log = [];
  const rx = {
    get [Symbol.match]() { log.push('match'); return true; },
    get flags() { log.push('flags'); return 'g'; },
    get source() { log.push('source'); return 'a'; },
    get lastIndex() { log.push('index'); return 1; }
  };
  const all = RegExp.prototype[Symbol.matchAll].call(rx, 'aba');
  return [all.next().value.index, all.next().done, log];
});
T(() => {
  const calls = [];
  const rx = /,/;
  let splitter;
  rx.constructor = { [Symbol.species]: function (original, flags) {
    calls.push([original === rx, flags]);
    return splitter = {
      exec(s) {
        calls.push(this.lastIndex);
        if (s[this.lastIndex] !== ',') return null;
        this.lastIndex++;
        return [',', 'capture'];
      }
    };
  }};
  return ['a,b'.split(rx), splitter.lastIndex, calls];
});
T(() => {
  // Warm the intrinsic splitter, then change a data property, an accessor,
  // and a method from the limit object's conversion.
  const log = [], rx = /,/;
  const proto = RegExp.prototype, exec = proto.exec;
  const old = Object.getOwnPropertyDescriptor(proto, 'ignoreCase');
  const split = limit => 'a,b'.split(rx, limit);
  try {
    split();
    proto.exec = function (s) { log.push(this.lastIndex); return exec.call(this, s); };
    split();
    proto.exec = exec;
    Object.defineProperty(proto, 'ignoreCase', {get() { log.push('get'); return false; }});
    split();
    Object.defineProperty(proto, 'ignoreCase', old);
    split();
    const out = split({ valueOf() { proto.exec = () => null; return 2; } });
    return [log, out];
  } finally {
    Object.defineProperty(proto, 'ignoreCase', old);
    proto.exec = exec;
  }
});
T(() => {
  const log = [];
  const e = new AggregateError(
    { *[Symbol.iterator]() { log.push('iterate'); yield 12; } },
    { toString() { log.push('message'); return 'bad'; } },
    { get cause() { log.push('cause'); return 1; } }
  );
  return [log, e.message, e.cause, e.errors];
});
T(() => {
  // A custom exec result can describe text other than the subject. Reading
  // a named group may also allocate strings while expanding the template.
  const rx = /x/;
  rx.exec = () => ({
    length: 1, index: 1, 0: 'z',
    groups: { get name() { return 'abcdef'.slice(1, 4).toUpperCase(); } }
  });
  return 'abc'.replace(rx, '[$&:$<name>]');
});
T(() => {
  const re = /[👨‍👩‍👧‍👦za]/v;
  return [re.test('👨'), re.test('z'), re.test('a'), re.test('e')];
});
T(() => {
  const log = [];
  const rx = {
    get flags() { log.push('flags'); return 'g'; },
    get [Symbol.match]() { log.push('match'); return true; },
    [Symbol.replace](s, t) { log.push('replace'); return s.key + t; }
  };
  return [String.prototype.replaceAll.call({key: 'value'}, rx, '!'), log];
});
