// ------------------------------------------------------------- geometry
const CLONED = [];
const GEOMETRY = $.symbol('geometry'); // names the interface, for cloning
const SHAPE = $.symbol('shape'); // the numbers of a geometry object
const toDouble = (v, dflt) => (v === undefined ? dflt : +v);
const dictionary = (v, what) => { if (v === undefined || v === null) return {}; if (typeof v !== 'object' && typeof v !== 'function') throw new TypeError(`${what}: The provided value is not of type 'object'.`); return v; };
const shapeOf = (o, k) => { const s = o !== null && typeof o === 'object' ? o[SHAPE] : undefined; if (!s || !(k in s)) throw new TypeError('Illegal invocation'); return s; };
const shaped = (proto, keys, writable) => {
  for (const k of keys) {
    const d = { get() { return shapeOf(this, k)[k]; }, enumerable: true, configurable: true };
    if (writable) d.set = function (v) { shapeOf(this, k)[k] = Number(v); };
    Object.defineProperty(proto, k, d);
  }
};
// Copied by cloning as the numbers of its shape.
const geometry = (cls, name) => { hide(cls.prototype, GEOMETRY, name); CLONED.push([name, cls]); return tag(cls, name); };

class DOMRectReadOnly {
  constructor(x = 0, y = 0, width = 0, height = 0) { hide(this, SHAPE, { x: toDouble(x, 0), y: toDouble(y, 0), width: toDouble(width, 0), height: toDouble(height, 0) }); }
  get top() { const s = shapeOf(this, 'width'); return nanMin(s.y, s.y + s.height); }
  get right() { const s = shapeOf(this, 'width'); return nanMax(s.x, s.x + s.width); }
  get bottom() { const s = shapeOf(this, 'width'); return nanMax(s.y, s.y + s.height); }
  get left() { const s = shapeOf(this, 'width'); return nanMin(s.x, s.x + s.width); }
  static fromRect(other = undefined) { const r = dictionary(other, "Failed to execute 'fromRect'"); return new this(r.x, r.y, r.width, r.height); }
  toJSON() { shapeOf(this, 'width'); const { x, y, width, height, top, right, bottom, left } = this; return { x, y, width, height, top, right, bottom, left }; }
}
const nanMin = (a, b) => (a !== a || b !== b ? NaN : a < b ? a : b);
const nanMax = (a, b) => (a !== a || b !== b ? NaN : a > b ? a : b);
shaped(DOMRectReadOnly.prototype, ['x', 'y', 'width', 'height'], false);
geometry(DOMRectReadOnly, 'DOMRectReadOnly');
class DOMRect extends DOMRectReadOnly {
  constructor(x = 0, y = 0, width = 0, height = 0) { super(x, y, width, height); }
  static fromRect(other = undefined) { const r = dictionary(other, "Failed to execute 'fromRect'"); return new this(r.x, r.y, r.width, r.height); }
}
shaped(DOMRect.prototype, ['x', 'y', 'width', 'height'], true);
geometry(DOMRect, 'DOMRect');

class DOMPointReadOnly {
  constructor(x = 0, y = 0, z = 0, w = 1) { hide(this, SHAPE, { x: toDouble(x, 0), y: toDouble(y, 0), z: toDouble(z, 0), w: toDouble(w, 1) }); }
  static fromPoint(other = undefined) { const p = dictionary(other, "Failed to execute 'fromPoint'"); return new this(p.x, p.y, p.z, p.w); }
  matrixTransform(matrix = undefined) { return new DOMPoint(...apply(matrixFrom(matrix), shapeOf(this, 'w'))); }
  toJSON() { shapeOf(this, 'w'); const { x, y, z, w } = this; return { x, y, z, w }; }
}
shaped(DOMPointReadOnly.prototype, ['x', 'y', 'z', 'w'], false);
geometry(DOMPointReadOnly, 'DOMPointReadOnly');
class DOMPoint extends DOMPointReadOnly {
  constructor(x = 0, y = 0, z = 0, w = 1) { super(x, y, z, w); }
  static fromPoint(other = undefined) { const p = dictionary(other, "Failed to execute 'fromPoint'"); return new this(p.x, p.y, p.z, p.w); }
}
shaped(DOMPoint.prototype, ['x', 'y', 'z', 'w'], true);
geometry(DOMPoint, 'DOMPoint');

class DOMQuad {
  constructor(p1 = undefined, p2 = undefined, p3 = undefined, p4 = undefined) { hide(this, SHAPE, { p1: DOMPoint.fromPoint(p1), p2: DOMPoint.fromPoint(p2), p3: DOMPoint.fromPoint(p3), p4: DOMPoint.fromPoint(p4) }); }
  static fromRect(other = undefined) { const r = dictionary(other, "Failed to execute 'fromRect'"), x = toDouble(r.x, 0), y = toDouble(r.y, 0), w = toDouble(r.width, 0), h = toDouble(r.height, 0); return new DOMQuad({ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }); }
  static fromQuad(other = undefined) { const q = dictionary(other, "Failed to execute 'fromQuad'"); return new DOMQuad(q.p1, q.p2, q.p3, q.p4); }
  getBounds() {
    const s = shapeOf(this, 'p1'), l = [s.p1, s.p2, s.p3, s.p4], x = l.map(p => p.x), y = l.map(p => p.y);
    const left = x.reduce(nanMin), top = y.reduce(nanMin);
    return new DOMRect(left, top, x.reduce(nanMax) - left, y.reduce(nanMax) - top);
  }
  toJSON() { shapeOf(this, 'p1'); const { p1, p2, p3, p4 } = this; return { p1, p2, p3, p4 }; }
}
shaped(DOMQuad.prototype, ['p1', 'p2', 'p3', 'p4'], false);
geometry(DOMQuad, 'DOMQuad');

// Matrices: 16 numbers, column by column.
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const CELLS = [];
for (let c = 1; c <= 4; c++) for (let r = 1; r <= 4; r++) CELLS.push(`m${c}${r}`);
const SIX = { a: 0, b: 1, c: 4, d: 5, e: 12, f: 13 };
const multiply = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const apply = (m, { x, y, z, w }) => [0, 1, 2, 3].map(r => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r] * w);
const translation = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const scaling = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const rotation = (x, y, z, degrees) => {
  const len = Math.hypot(x, y, z);
  if (len === 0) return IDENTITY.slice();
  x /= len; y /= len; z /= len;
  if (x === 0 && y === 0) {
    const t = degrees % 360 * Math.PI / 180 * z, turns = degrees / 90;
    const [co, si] = Number.isInteger(turns) ? [[1, 0], [0, z], [-1, 0], [0, -z]][((turns % 4) + 4) % 4] : [Math.cos(t), Math.sin(t)];
    return [co, si, 0, 0, -si, co, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  }
  const h = degrees * Math.PI / 360, q = degrees / 90, at = ((q % 4) + 4) % 4;
  // right angles are exact
  const sc = Number.isInteger(q) ? [0, 0.5, 0, -0.5][at] : Math.sin(h) * Math.cos(h), sq = Number.isInteger(q) ? [0, 0.5, 1, 0.5][at] : Math.sin(h) ** 2;
  return [1 - 2 * (y * y + z * z) * sq, 2 * (x * y * sq + z * sc), 2 * (x * z * sq - y * sc), 0, 2 * (x * y * sq - z * sc), 1 - 2 * (x * x + z * z) * sq, 2 * (y * z * sq + x * sc), 0, 2 * (x * z * sq + y * sc), 2 * (y * z * sq - x * sc), 1 - 2 * (x * x + y * y) * sq, 0, 0, 0, 0, 1];
};
const skewing = (x, y) => { const m = IDENTITY.slice(); m[4] = Math.tan(x * Math.PI / 180); m[1] = Math.tan(y * Math.PI / 180); return m; };

const inverse = m => {
  const a = [], n = 4;
  for (let r = 0; r < n; r++) a.push([m[r], m[4 + r], m[8 + r], m[12 + r], r === 0 ? 1 : 0, r === 1 ? 1 : 0, r === 2 ? 1 : 0, r === 3 ? 1 : 0]);
  for (let c = 0; c < n; c++) {
    let at = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[at][c])) at = r;
    if (!(Math.abs(a[at][c]) > 0)) return null;
    [a[c], a[at]] = [a[at], a[c]];
    const d = a[c][c];
    for (let k = 0; k < 8; k++) a[c][k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c]; if (f) for (let k = 0; k < 8; k++) a[r][k] -= f * a[c][k]; }
  }
  const o = [];
  for (let c = 0; c < n; c++) for (let r = 0; r < n; r++) o.push(a[r][4 + c]);
  return o.every(Number.isFinite) ? o : null;
};
// The matrix of a list of transform functions with absolute lengths.
const PX = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 4 / 3, pc: 16 };
const TURN = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };
const parseTransform = (text, target) => {
  const bad = () => fail('SyntaxError', `Failed to parse '${text}'.`);
  let m = IDENTITY.slice(), is2D = true;
  if (text === '') return { m, is2D };
  let s = text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '').trim();
  if (s === '') bad();
  if (/^none$/i.test(s)) return { m, is2D };
  const splitArgs = body => {
    const out = [];
    let d = 0, a = 0;
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (c === '(') d++;
      else if (c === ')') { if (--d < 0) bad(); }
      else if (c === ',' && d === 0) { out.push(body.slice(a, i)); a = i + 1; }
    }
    if (d !== 0) bad();
    out.push(body.slice(a));
    return out;
  };
  while (s) {
    const f = /^([a-z0-9]+)\(/i.exec(s);
    if (!f) bad();
    let d = 1, end = f[0].length;
    while (end < s.length && d > 0) {
      if (s[end] === '(') d++;
      else if (s[end] === ')') d--;
      end++;
    }
    if (d !== 0) bad();
    const rawArgs = s.slice(f[0].length, end - 1);
    s = s.slice(end).trimStart();
    const name = f[1].toLowerCase(), args = splitArgs(rawArgs).map(x => {
      const tx = x.trim();
      const n = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/i.exec(tx);
      if (n) return { n: Number(n[1]), u: n[2].toLowerCase() };
      if (name === 'perspective' && /^none$/i.test(tx)) return { n: Infinity, u: 'px' };
      if (/^(?:calc|min|max|clamp|sin|cos|tan|asin|acos|atan|atan2|pow|sqrt|hypot|log|exp|abs|sign|round|mod|rem)\(/i.test(tx) && typeof CSSV !== 'undefined') {
        const toks = CSSV.tokenize(tx);
        if (toks.length === 1 && toks[0].t === 'f') {
          for (const want of ['length', 'angle', 'percentage', 'number']) {
            const c = CSSV.calculation(toks[0], want);
            if (c && typeof c === 'object' && typeof c.v === 'number') {
              return { n: c.v, u: want === 'length' ? 'px' : want === 'angle' ? 'deg' : want === 'percentage' ? '%' : '' };
            }
          }
        }
      }
      bad();
    });
    const count = (...l) => { if (!l.includes(args.length)) bad(); };
    const num = (i, d) => { const a = args[i]; if (!a) return d; if (a.u !== '') bad(); return a.n; };
    const ratio = (i, d) => { const a = args[i]; if (!a) return d; if (a.u === '%') return a.n / 100; if (a.u !== '') bad(); return a.n; };
    const len = (i, d) => {
      const a = args[i];
      if (!a) return d;
      if (a.u === '' && a.n === 0) return 0;
      // Only a transform being interpolated on an element has a reference
      // box. DOMMatrix strings still require absolute lengths.
      if (a.u === '%' && target && i < 2 && /^(translate|translate[xy]|translate3d)$/.test(name)) {
        const horizontal = !i && name !== 'translatey';
        return $.metrics(target, horizontal, true) * a.n / 100;
      }
      if (!(a.u in PX)) bad();
      return a.n * PX[a.u];
    };
    const ang = (i, d) => { const a = args[i]; if (!a) return d; if (a.u === '' && a.n === 0) return 0; if (!(a.u in TURN)) bad(); return a.n * TURN[a.u]; };
    let t;
    switch (name) {
      case 'matrix': count(6); t = [num(0), num(1), 0, 0, num(2), num(3), 0, 0, 0, 0, 1, 0, num(4), num(5), 0, 1]; break;
      case 'matrix3d': count(16); t = args.map((a, i) => num(i)); is2D = false; break;
      case 'translate': count(1, 2); t = translation(len(0), len(1, 0), 0); break;
      case 'translatex': count(1); t = translation(len(0), 0, 0); break;
      case 'translatey': count(1); t = translation(0, len(0), 0); break;
      case 'translatez': count(1); t = translation(0, 0, len(0)); is2D = false; break;
      case 'translate3d': count(3); t = translation(len(0), len(1), len(2)); is2D = false; break;
      case 'scale': count(1, 2); t = scaling(ratio(0), ratio(1, ratio(0)), 1); break;
      case 'scalex': count(1); t = scaling(ratio(0), 1, 1); break;
      case 'scaley': count(1); t = scaling(1, ratio(0), 1); break;
      case 'scalez': count(1); t = scaling(1, 1, ratio(0)); is2D = false; break;
      case 'scale3d': count(3); t = scaling(ratio(0), ratio(1), ratio(2)); is2D = false; break;
      case 'rotate': count(1); t = rotation(0, 0, 1, ang(0)); break;
      case 'rotatex': count(1); t = rotation(1, 0, 0, ang(0)); is2D = false; break;
      case 'rotatey': count(1); t = rotation(0, 1, 0, ang(0)); is2D = false; break;
      case 'rotatez': count(1); t = rotation(0, 0, 1, ang(0)); is2D = false; break;
      case 'rotate3d': count(4); t = rotation(num(0), num(1), num(2), ang(3)); is2D = false; break;
      case 'skew': count(1, 2); t = skewing(ang(0), ang(1, 0)); break;
      case 'skewx': count(1); t = skewing(ang(0), 0); break;
      case 'skewy': count(1); t = skewing(0, ang(0)); break;
      case 'perspective': { count(1); const d = len(0); if (d < 0) bad(); t = IDENTITY.slice(); t[11] = d === Infinity ? 0 : -1 / Math.max(d, 1); is2D = false; break; }
      default: bad();
    }
    m = multiply(m, t);
  }
  return { m, is2D };
};
const six = l => [l[0], l[1], 0, 0, l[2], l[3], 0, 0, 0, 0, 1, 0, l[4], l[5], 0, 1];
const fromNumbers = l => { if (l.length === 6) return { m: six(l), is2D: true }; if (l.length === 16) return { m: l, is2D: false }; throw new TypeError("Failed to construct 'DOMMatrix': The sequence must contain 6 elements for a 2D matrix or 16 elements for a 3D matrix."); };
const matrixFromInit = init => {
  const d = dictionary(init, 'DOMMatrixInit'), same = (x, y) => x === y || (x !== x && y !== y), v = {};
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'm11', 'm12', 'm21', 'm22', 'm41', 'm42', 'is2D', 'm13', 'm14', 'm23', 'm24', 'm31', 'm32', 'm33', 'm34', 'm43', 'm44'];
  for (const k of names) { const x = d[k]; if (x !== undefined) v[k] = k === 'is2D' ? !!x : Number(x); }
  for (const [k, i] of Object.entries(SIX)) {
    const cell = CELLS[i];
    if (v[k] !== undefined && v[cell] !== undefined && !same(v[k], v[cell])) throw new TypeError(`The '${k}' property should equal the '${cell}' property.`);
    if (v[cell] === undefined) v[cell] = v[k] !== undefined ? v[k] : IDENTITY[i];
  }
  const deep = ['m13', 'm14', 'm23', 'm24', 'm31', 'm32', 'm34', 'm43'].some(k => v[k] !== undefined && v[k] !== 0) || ['m33', 'm44'].some(k => v[k] !== undefined && v[k] !== 1);
  if (v.is2D && deep) throw new TypeError("The 'is2D' property is set to true but the input matrix is a 3d matrix.");
  return { m: CELLS.map((k, i) => (v[k] === undefined ? IDENTITY[i] : v[k])), is2D: v.is2D === undefined ? !deep : v.is2D };
};
const matrixFrom = other => matrixFromInit(other).m;
const newMatrix = (cls, { m, is2D }) => { const o = Object.create(cls.prototype); hide(o, SHAPE, { m, is2D }); return o; };
const mat = o => shapeOf(o, 'is2D');
const changed = (o, m, is2D) => { const s = mat(o); s.m = m; s.is2D = is2D; return o; };
const copyOf = o => { const s = mat(o); return newMatrix(DOMMatrix, { m: s.m.slice(), is2D: s.is2D }); };
const M = {
  multiply(o, other, pre) { const b = matrixFromInit(other), s = mat(o); return changed(o, pre ? multiply(b.m, s.m) : multiply(s.m, b.m), s.is2D && b.is2D); },
  translate(o, x, y, z) { x = toDouble(x, 0); y = toDouble(y, 0); z = toDouble(z, 0); const s = mat(o); return changed(o, multiply(s.m, translation(x, y, z)), s.is2D && z === 0); },
  scale(o, x, y, z, ox, oy, oz) {
    x = toDouble(x, 1); y = toDouble(y, x); z = toDouble(z, 1); ox = toDouble(ox, 0); oy = toDouble(oy, 0); oz = toDouble(oz, 0);
    const s = mat(o);
    let m = multiply(multiply(s.m, translation(ox, oy, oz)), scaling(x, y, z));
    m = multiply(m, translation(-ox, -oy, -oz));
    return changed(o, m, s.is2D && z === 1 && oz === 0);
  },
  rotate(o, x, y, z) {
    x = toDouble(x, 0);
    if (y === undefined && z === undefined) { z = x; x = 0; y = 0; } else { y = toDouble(y, 0); z = toDouble(z, 0); }
    const s = mat(o);
    let m = multiply(s.m, rotation(0, 0, 1, z));
    m = multiply(m, rotation(0, 1, 0, y));
    m = multiply(m, rotation(1, 0, 0, x));
    return changed(o, m, s.is2D && x === 0 && y === 0);
  },
  rotateFromVector(o, x, y) { x = toDouble(x, 0); y = toDouble(y, 0); const s = mat(o); return changed(o, multiply(s.m, rotation(0, 0, 1, x === 0 && y === 0 ? 0 : Math.atan2(y, x) * 180 / Math.PI)), s.is2D); },
  rotateAxisAngle(o, x, y, z, a) { x = toDouble(x, 0); y = toDouble(y, 0); z = toDouble(z, 0); const s = mat(o); return changed(o, multiply(s.m, rotation(x, y, z, toDouble(a, 0))), s.is2D && x === 0 && y === 0); },
  skewX(o, x) { const s = mat(o); return changed(o, multiply(s.m, skewing(toDouble(x, 0), 0)), s.is2D); },
  skewY(o, y) { const s = mat(o); return changed(o, multiply(s.m, skewing(0, toDouble(y, 0))), s.is2D); },
  invert(o) { const s = mat(o), m = inverse(s.m); if (m) return changed(o, s.is2D ? six([m[0], m[1], m[4], m[5], m[12], m[13]]) : m, s.is2D); return changed(o, new Array(16).fill(NaN), false); },
  scaleNonUniform(o, x, y) { return M.scale(o, x, y); },
  scale3d(o, k, ox, oy, oz) { k = toDouble(k, 1); return M.scale(o, k, k, k, ox, oy, oz); },
};
const matrixText = (o, f) => { const s = mat(o); if (!s.m.every(Number.isFinite)) fail('InvalidStateError', "Failed to execute 'toString' on 'DOMMatrixReadOnly': Cannot be serialized with NaN or Infinity values."); return f(s); };
class DOMMatrixReadOnly {
  constructor(init = undefined) {
    let v;
    if (init === undefined) v = { m: IDENTITY.slice(), is2D: true };
    else if (init !== null && typeof init === 'object' && typeof init[Symbol.iterator] === 'function') v = fromNumbers([...init].map(Number));
    else { if (!G.document) throw new TypeError("Failed to construct 'DOMMatrix': Cannot be constructed with a string on workers."); v = parseTransform(str(init)); }
    hide(this, SHAPE, v);
  }
  static fromMatrix(other = undefined) { return newMatrix(this, matrixFromInit(other)); }
  static fromFloat32Array(array) { return numbersFrom(this, array, 'Float32Array'); }
  static fromFloat64Array(array) { return numbersFrom(this, array, 'Float64Array'); }
  get is2D() { return mat(this).is2D; }
  get isIdentity() { return mat(this).m.every((x, i) => x === IDENTITY[i]); }
  translate(tx = 0, ty = 0, tz = 0) { return M.translate(copyOf(this), tx, ty, tz); }
  scale(x = 1, y = undefined, z = 1, ox = 0, oy = 0, oz = 0) { return M.scale(copyOf(this), x, y, z, ox, oy, oz); }
  scaleNonUniform(x = 1, y = 1) { return M.scaleNonUniform(copyOf(this), x, y); }
  scale3d(k = 1, ox = 0, oy = 0, oz = 0) { return M.scale3d(copyOf(this), k, ox, oy, oz); }
  rotate(x = 0, y = undefined, z = undefined) { return M.rotate(copyOf(this), x, y, z); }
  rotateFromVector(x = 0, y = 0) { return M.rotateFromVector(copyOf(this), x, y); }
  rotateAxisAngle(x = 0, y = 0, z = 0, a = 0) { return M.rotateAxisAngle(copyOf(this), x, y, z, a); }
  skewX(sx = 0) { return M.skewX(copyOf(this), sx); }
  skewY(sy = 0) { return M.skewY(copyOf(this), sy); }
  multiply(other = undefined) { return M.multiply(copyOf(this), other, false); }
  flipX() { const s = mat(this); return newMatrix(DOMMatrix, { m: multiply(s.m, scaling(-1, 1, 1)), is2D: s.is2D }); }
  flipY() { const s = mat(this); return newMatrix(DOMMatrix, { m: multiply(s.m, scaling(1, -1, 1)), is2D: s.is2D }); }
  inverse() { return M.invert(copyOf(this)); }
  transformPoint(point = undefined) { const p = dictionary(point, "Failed to execute 'transformPoint'"); return new DOMPoint(...apply(mat(this).m, { x: toDouble(p.x, 0), y: toDouble(p.y, 0), z: toDouble(p.z, 0), w: toDouble(p.w, 1) })); }
  toFloat32Array() { return new G.Float32Array(mat(this).m); }
  toFloat64Array() { return new G.Float64Array(mat(this).m); }
  toJSON() { mat(this); const o = {}; for (const k of [...Object.keys(SIX), ...CELLS, 'is2D', 'isIdentity']) o[k] = this[k]; return o; }
}
const numbersFrom = (cls, array, name) => { if (Object.prototype.toString.call(array) !== `[object ${name}]`) throw new TypeError(`parameter 1 is not of type '${name}'.`); return newMatrix(cls, fromNumbers([...array])); };
for (const k of ['toString']) Object.defineProperty(DOMMatrixReadOnly.prototype, k, { value: { toString() { return matrixText(this, ({ m, is2D }) => (is2D ? `matrix(${[0, 1, 4, 5, 12, 13].map(i => str(m[i])).join(', ')})` : `matrix3d(${m.map(str).join(', ')})`)); } }.toString, writable: true, configurable: true, enumerable: true });
const cell = (proto, k, i, writable) => Object.defineProperty(proto, k, {
  get() { return mat(this).m[i]; },
  set: writable ? function (v) { const s = mat(this); v = Number(v); s.m[i] = v; if (s.is2D && [2, 3, 6, 7, 8, 9, 10, 11, 14, 15].includes(i) && !(v === IDENTITY[i])) s.is2D = false; } : undefined,
  enumerable: true, configurable: true,
});
for (const [k, i] of [...Object.entries(SIX), ...CELLS.map((k, i) => [k, i])]) cell(DOMMatrixReadOnly.prototype, k, i, false);
geometry(DOMMatrixReadOnly, 'DOMMatrixReadOnly');
class DOMMatrix extends DOMMatrixReadOnly {
  constructor(init = undefined) { super(init); }
  static fromMatrix(other = undefined) { return newMatrix(this, matrixFromInit(other)); }
  static fromFloat32Array(array) { return numbersFrom(this, array, 'Float32Array'); }
  static fromFloat64Array(array) { return numbersFrom(this, array, 'Float64Array'); }
  multiplySelf(other = undefined) { return M.multiply(this, other, false); }
  preMultiplySelf(other = undefined) { return M.multiply(this, other, true); }
  translateSelf(tx = 0, ty = 0, tz = 0) { return M.translate(this, tx, ty, tz); }
  scaleSelf(x = 1, y = undefined, z = 1, ox = 0, oy = 0, oz = 0) { return M.scale(this, x, y, z, ox, oy, oz); }
  scale3dSelf(k = 1, ox = 0, oy = 0, oz = 0) { return M.scale3d(this, k, ox, oy, oz); }
  rotateSelf(x = 0, y = undefined, z = undefined) { return M.rotate(this, x, y, z); }
  rotateFromVectorSelf(x = 0, y = 0) { return M.rotateFromVector(this, x, y); }
  rotateAxisAngleSelf(x = 0, y = 0, z = 0, a = 0) { return M.rotateAxisAngle(this, x, y, z, a); }
  skewXSelf(sx = 0) { return M.skewX(this, sx); }
  skewYSelf(sy = 0) { return M.skewY(this, sy); }
  invertSelf() { return M.invert(this); }
  setMatrixValue(transformList) { mat(this); need(1, arguments, "'setMatrixValue' on 'DOMMatrix'"); const v = parseTransform(str(transformList)); return changed(this, v.m, v.is2D); }
}
for (const [k, i] of [...Object.entries(SIX), ...CELLS.map((k, i) => [k, i])]) cell(DOMMatrix.prototype, k, i, true);
geometry(DOMMatrix, 'DOMMatrix');
for (const [C, statics] of [[DOMPointReadOnly, ['fromPoint']], [DOMPoint, ['fromPoint']], [DOMRectReadOnly, ['fromRect']], [DOMRect, ['fromRect']], [DOMQuad, ['fromRect', 'fromQuad']], [DOMMatrixReadOnly, ['fromMatrix', 'fromFloat32Array', 'fromFloat64Array']], [DOMMatrix, ['fromMatrix', 'fromFloat32Array', 'fromFloat64Array']]]) {
  for (const k of statics) {
    const d = Object.getOwnPropertyDescriptor(C, k);
    if (d) Object.defineProperty(C, k, { ...d, enumerable: true });
  }
}
expose('WebKitCSSMatrix', DOMMatrix);
