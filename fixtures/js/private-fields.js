// A minifier may reuse the same spelling in a parent and a child.
T(() => {
  class Parent {
    #x = 1;
    read() { return this.#x; }
    has(o) { return #x in o; }
  }
  class Child extends Parent {
    #x = 2;
    ['#x'] = 3;
    readBoth() { return [super.read(), this.#x, this['#x']]; }
    change() { this.#x++; }
  }
  const c = Object.freeze(new Child());
  c.change();
  return [c.readBoth(), Reflect.ownKeys(c), Object.isFrozen(c), c.has(c),
    c.has(Object.create(c)), c.has(new Proxy(c, {}))];
});
T(() => {
  class M {
    #initial = this.#twice();
    #twice() { return this.#value * 2; }
    get #value() { return this.n || 7; }
    set #value(v) { this.n = v; }
    data() {
      this.#value = 5;
      return [this.#initial, this.#twice(), this.#twice.name, #value in this];
    }
  }
  return new M().data();
});
T(() => {
  const make = () => class { static #n = 1; #n2; static is(v) { return [#n in v, #n2 in v]; } };
  const A = make(), B = make();
  return [A.is(A), A.is(B), A.is(new A()), A.is(new B())];
});
T(() => {
  class Outer {
    #base = class { p() { return 7; } };
    nested() {
      return new class extends this.#base {
        #base = 2;
        read() { return [this.#base, this.p()]; }
      };
    }
  }
  return new Outer().nested().read();
});
T(() => { class C { #n; read() { return this.#n; } } return C.prototype.read.call({'#n':1}); });
T(() => { class C { static #n = 9; static read() { return this.#n; } } class Sub extends C {} return Sub.read(); });
T(() => { class C { #a\u200Cb = 4; #a\u200Db = 5; vals() { return [this.#a‌b, this.#a‍b]; } } return new C().vals(); });
for (const body of ['#n; #n;', 'read() { return this.#n; }', '#n; read() { delete this.#n; }',
  '#n; read() { return #n; }', '#constructor;', 'static get #a() {} set #a(v) {}']) {
  T(() => { new Function('class A {' + body + '}'); });
}
