// ------------------------------------------------------------- SVG elements
const SVGP = $.symbol('svg part');
// An SVG value object: a class whose instances hold what they stand for.
const svgPart = (cls, name) => { cls.prototype.constructor = cls; return tag(cls, name); };
const newPart = (cls, s) => { const o = Object.create(cls.prototype); hide(o, SVGP, s); return o; };
const svgOf = o => { const s = o !== null && typeof o === 'object' ? o[SVGP] : undefined; if (!s) throw new TypeError('Illegal invocation'); return s; };
const readonlyPart = () => fail('NoModificationAllowedError', 'The object is read-only.');
const svg_finite = (v, what) => { v = +v; if (!Number.isFinite(v)) throw new TypeError(`${what}: The provided float value is non-svg_finite.`); return v; };

// ---------------------------------------------------------------- numbers
const LENGTH_UNITS = ['', '', '%', 'em', 'ex', 'px', 'cm', 'mm', 'in', 'pt', 'pc'];
const LENGTH = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(%|[a-z]+)?\s*$/i;
const viewportOf = n => { for (let p = $.parent(n); p && $.kind(p) === 1; p = $.parent(p)) if ($.name(p) === 'svg' && $.ns(p) === 1) { const v = viewBoxOf(p); return v ? [v[2], v[3]] : [svgSize(p, 'width'), svgSize(p, 'height')]; } return [svgSize(n, 'width'), svgSize(n, 'height')]; };
const svgSize = (n, k) => { const m = $.metrics(n); return (m && m[k === 'width' ? 0 : 1]) || (k === 'width' ? 300 : 150); };
// What 100% is, along x, y or neither.
const percentOf = (n, way) => { const [w, h] = viewportOf(n); return way === 'x' ? w : way === 'y' ? h : Math.sqrt((w * w + h * h) / 2); };
const unitSize = (n, u, way) => { switch (u) { case '%': return percentOf(n, way) / 100; case 'em': return parseFloat($.style(n, 'font-size')) || 16; case 'ex': return (parseFloat($.style(n, 'font-size')) || 16) / 2; case 'cm': return 96 / 2.54; case 'mm': return 96 / 25.4; case 'in': return 96; case 'pt': return 96 / 72; case 'pc': return 16; } return 1; };
class SVGLength {
  constructor() { illegal(); }
  get unitType() { const i = LENGTH_UNITS.indexOf(lc(svgOf(this).get()[1] || ''), 1); return i < 0 ? 0 : i; }
  get value() { const s = svgOf(this), [v, u] = s.get(); return Math.fround(v * unitSize(s.n, lc(u || ''), s.way)); }
  set value(v) { const s = svgOf(this), u = s.get()[1]; s.put([svg_finite(v, 'SVGLength.value') / unitSize(s.n, lc(u || ''), s.way), u]); }
  get valueInSpecifiedUnits() { return Math.fround(svgOf(this).get()[0]); }
  set valueInSpecifiedUnits(v) { const s = svgOf(this); s.put([svg_finite(v, 'SVGLength.valueInSpecifiedUnits'), s.get()[1]]); }
  get valueAsString() { const [v, u] = svgOf(this).get(); return round(v, 6) + (u || ''); }
  set valueAsString(t) { const s = svgOf(this), m = LENGTH.exec(str(t)); if (!m) fail('SyntaxError', `The value provided ('${t}') is invalid.`); s.put([+m[1], m[2] || '']); }
  newValueSpecifiedUnits(u, v) { const s = svgOf(this); if (!(u >= 1 && u <= 10)) fail('NotSupportedError', 'Cannot set value with unknown or invalid units.'); s.put([svg_finite(v, 'newValueSpecifiedUnits'), LENGTH_UNITS[u]]); }
  convertToSpecifiedUnits(u) { const s = svgOf(this); if (!(u >= 1 && u <= 10)) fail('NotSupportedError', 'Cannot convert to unknown or invalid units.'); const px = this.value; s.put([px / unitSize(s.n, LENGTH_UNITS[u], s.way), LENGTH_UNITS[u]]); }
}
const constants = (C, names) => names.forEach((n, i) => { for (const o of [C, C.prototype]) Object.defineProperty(o, n, { value: i, enumerable: true }); });
constants(SVGLength, ['SVG_LENGTHTYPE_UNKNOWN', 'SVG_LENGTHTYPE_NUMBER', 'SVG_LENGTHTYPE_PERCENTAGE', 'SVG_LENGTHTYPE_EMS', 'SVG_LENGTHTYPE_EXS', 'SVG_LENGTHTYPE_PX', 'SVG_LENGTHTYPE_CM', 'SVG_LENGTHTYPE_MM', 'SVG_LENGTHTYPE_IN', 'SVG_LENGTHTYPE_PT', 'SVG_LENGTHTYPE_PC']);
svgPart(SVGLength, 'SVGLength');
const ownLength = (n, way) => { let v = [0, '']; return newPart(SVGLength, { n, way, get: () => v, put: x => { v = x; } }); };
class SVGNumber { constructor() { illegal(); } get value() { return svgOf(this).get(); } set value(v) { svgOf(this).put(Math.fround(svg_finite(v, 'SVGNumber.value'))); } }
svgPart(SVGNumber, 'SVGNumber');
class SVGAngle {
  constructor() { illegal(); }
  get unitType() { return svgOf(this).u; }
  get value() { return svgOf(this).v; } set value(v) { svgOf(this).v = svg_finite(v, 'SVGAngle.value'); }
  get valueInSpecifiedUnits() { return svgOf(this).v; } set valueInSpecifiedUnits(v) { svgOf(this).v = svg_finite(v, 'SVGAngle.value'); }
  get valueAsString() { return String(svgOf(this).v); } set valueAsString(t) { svgOf(this).v = parseFloat(t) || 0; }
  newValueSpecifiedUnits(u, v) { const s = svgOf(this); s.u = u; s.v = u === 3 ? v * 180 / Math.PI : u === 4 ? v * 0.9 : +v; } convertToSpecifiedUnits(u) { svgOf(this).u = u; }
}
constants(SVGAngle, ['SVG_ANGLETYPE_UNKNOWN', 'SVG_ANGLETYPE_UNSPECIFIED', 'SVG_ANGLETYPE_DEG', 'SVG_ANGLETYPE_RAD', 'SVG_ANGLETYPE_GRAD']);
svgPart(SVGAngle, 'SVGAngle');

// A list kept in an attribute: `read` makes its items, `text` prints them.
const ENTRY = $.symbol('list entry');
const svgList = (name, Item, make) => {
  const C = ({ [name]: class {
    get numberOfItems() { return listNow(this).length; }
    get length() { return listNow(this).length; } set length(v) { readonlyPart(); }
    clear() { listPut(this, []); }
    initialize(v) { const x = entry(this, v); listPut(this, [x]); return x; }
    getItem(i) { const l = listNow(this); i = toULong(i); if (i >= l.length) fail('IndexSizeError', `The index provided (${i}) is greater than or equal to the maximum bound (${l.length}).`); return l[i]; }
    insertItemBefore(v, i) { const l = listNow(this).slice(), x = entry(this, v); l.splice(Math.min(toULong(i), l.length), 0, x); listPut(this, l); return x; }
    replaceItem(v, i) { const l = listNow(this).slice(); i = toULong(i); if (i >= l.length) fail('IndexSizeError', 'The index provided is out of range.'); const x = entry(this, v); l[i] = x; listPut(this, l); return x; }
    removeItem(i) { const l = listNow(this).slice(); i = toULong(i); if (i >= l.length) fail('IndexSizeError', 'The index provided is out of range.'); const [x] = l.splice(i, 1); listPut(this, l); return x; }
    appendItem(v) { const x = entry(this, v); listPut(this, [...listNow(this), x]); return x; }
  } })[name];
  const listNow = o => {
    const s = svgOf(o[SVGP] ? o : o), t = $.attr(s.n, s.attr) || '';
    if (s.t !== t) { s.t = t; s.items = make.read(t, s); }
    return s.items;
  };
  const listPut = (o, l) => { const s = svgOf(o); s.items = l; const t = l.map(make.text).join(make.sep || ' '); s.t = t; s.n.setAttribute(s.attr, t); };
  const entry = (o, v) => { if (!(v instanceof Item)) throw new TypeError(`parameter 1 is not of type '${Item.name}'.`); return make.adopt(v, () => listPut(o, listNow(o)), svgOf(o)); };
  hide(C.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
  svgPart(C, name);
  make.now = listNow; make.put = listPut;
  return (n, attr, way) => {
    const t = newPart(C, { n, attr, way, t: null, items: [] });
    return new Proxy(t, {
      get(o, k) { const i = indexKey(k); return i >= 0 ? listNow(o)[i] : Reflect.get(o, k, o === t ? t : o); },
      has(o, k) { const i = indexKey(k); return i >= 0 ? i < listNow(o).length : k in o; },
      ownKeys(o) { return [...listNow(o).keys()].map(String).concat(Reflect.ownKeys(o).filter(k => k !== SVGP)); },
      getOwnPropertyDescriptor(o, k) { const i = indexKey(k); if (i >= 0) { const l = listNow(o); return i < l.length ? { value: l[i], writable: true, enumerable: true, configurable: true } : undefined; } return k === SVGP ? undefined : Reflect.getOwnPropertyDescriptor(o, k); },
      set(o, k, v) { const i = indexKey(k); if (i >= 0) { o.replaceItem(v, i); return true; } return Reflect.set(o, k, v, o); },
    });
  };
};
const words = t => t.trim().split(/[\s,]+/).filter(Boolean);
const numberPart = (v, save) => newPart(SVGNumber, { get: () => v, put: x => { v = x; save(); } });
const numberMake = { text: x => String(x.value), read: (t, s) => words(t).map(w => numberPart(parseFloat(w) || 0, () => s.save())), adopt: (x, save) => numberPart(x.value, save) };
const lengthPart = (v, n, way, save) => newPart(SVGLength, { n, way, get: () => v, put: x => { v = x; save(); } });
const lengthMake = { text: x => x.valueAsString, read: (t, s) => words(t).map(w => { const m = LENGTH.exec(w); return lengthPart(m ? [+m[1], m[2] || ''] : [0, ''], s.n, s.way, () => s.save()); }), adopt: (x, save, s) => lengthPart(svgOf(x).get(), s.n, s.way, save) };
const pointPart = (x, y, save) => { const p = new DOMPoint(x, y), s = p[SHAPE]; for (const k of ['x', 'y']) { let v = s[k]; Object.defineProperty(s, k, { get: () => v, set: w => { v = w; save(); }, enumerable: true, configurable: true }); } return p; };
const pointMake = { sep: ' ', text: p => `${p.x} ${p.y}`, read: (t, s) => { const l = words(t.replace(/(\d)-/g, '$1 -')).map(Number), out = []; for (let i = 0; i + 1 < l.length; i += 2) { if (Number.isNaN(l[i]) || Number.isNaN(l[i + 1])) break; out.push(pointPart(l[i], l[i + 1], () => s.save())); } return out; }, adopt: (p, save) => pointPart(p.x, p.y, save) };
const listMaker = (name, Item, make) => {
  const f = svgList(name, Item, make);
  return (n, attr, way) => { const l = f(n, attr, way), s = l[SVGP]; s.save = () => { const t = s.items.map(make.text).join(make.sep || ' '); s.t = t; s.n.setAttribute(s.attr, t); }; return l; };
};
const numberList = listMaker('SVGNumberList', SVGNumber, numberMake), lengthList = listMaker('SVGLengthList', SVGLength, lengthMake), pointList = listMaker('SVGPointList', DOMPoint, pointMake);

// ------------------------------------------------------------- transforms
const TRANSFORMS = ['', 'matrix', 'translate', 'scale', 'rotate', 'skewX', 'skewY'];
const TRANSFORM_CALL = /\s*,?\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/y;
const TRANSFORM_ARGS = { matrix: [6], translate: [1, 2], scale: [1, 2], rotate: [1, 3], skewX: [1], skewY: [1] };
const readTransform = t => {
  const out = []; TRANSFORM_CALL.lastIndex = 0;
  let at = 0;
  for (;;) { TRANSFORM_CALL.lastIndex = at; const m = TRANSFORM_CALL.exec(t); if (!m) break; at = TRANSFORM_CALL.lastIndex; const a = words(m[2].replace(/(\d)-/g, (x, d) => d + ' -').replace(/e -/g, 'e-')).map(Number); if (!TRANSFORM_ARGS[m[1]].includes(a.length) || a.some(Number.isNaN)) return []; out.push([m[1], a]); }
  return /^\s*$/.test(t.slice(at)) ? out : [];
};
const transformMatrix = ([k, a]) => {
  const m = new DOMMatrix();
  switch (k) { case 'matrix': return new DOMMatrix(a); case 'translate': return m.translate(a[0], a[1] || 0); case 'scale': return m.scale(a[0], a.length > 1 ? a[1] : a[0]); case 'rotate': return a.length > 1 ? m.translate(a[1], a[2]).rotate(a[0]).translate(-a[1], -a[2]) : m.rotate(a[0]); case 'skewX': return m.skewX(a[0]); }
  return m.skewY(a[0]);
};
class SVGTransform {
  get type() { return TRANSFORMS.indexOf(svgOf(this).v[0]); }
  get angle() { const [k, a] = svgOf(this).v; return k === 'rotate' || k === 'skewX' || k === 'skewY' ? a[0] : 0; }
  get matrix() { const s = svgOf(this), m = transformMatrix(s.v), self = this; return cached(this, 'm' + JSON.stringify(s.v), () => { const cells = m[Object.getOwnPropertySymbols(m)[0]]; return m; }); }
  setMatrix(m) { m = DOMMatrixReadOnly.fromMatrix(m); this._put(['matrix', [m.a, m.b, m.c, m.d, m.e, m.f]]); }
  setTranslate(x, y) { this._put(['translate', [+x, +y]]); } setScale(x, y) { this._put(['scale', [+x, +y]]); }
  setRotate(a, x, y) { this._put(['rotate', +x || +y ? [+a, +x, +y] : [+a]]); } setSkewX(a) { this._put(['skewX', [+a]]); } setSkewY(a) { this._put(['skewY', [+a]]); }
}
hide(SVGTransform.prototype, '_put', function (v) { const s = svgOf(this); s.v = v; s.save(); });
constants(SVGTransform, ['SVG_TRANSFORM_UNKNOWN', 'SVG_TRANSFORM_MATRIX', 'SVG_TRANSFORM_TRANSLATE', 'SVG_TRANSFORM_SCALE', 'SVG_TRANSFORM_ROTATE', 'SVG_TRANSFORM_SKEWX', 'SVG_TRANSFORM_SKEWY']);
svgPart(SVGTransform, 'SVGTransform');
Object.defineProperty(SVGTransform.prototype, 'matrix', { configurable: true, enumerable: true, get() { const s = svgOf(this), v = JSON.stringify(s.v); if (s.mv !== v) { s.mv = v; s.m = transformMatrix(s.v); } return s.m; } });
const transformPart = (v, save) => newPart(SVGTransform, { v, save });
const transformMake = { text: x => { const [k, a] = svgOf(x).v; return `${k}(${a.join(k === 'matrix' ? ' ' : ', ').replace(/, /g, k === 'matrix' ? ' ' : ' ')})`; }, read: (t, s) => readTransform(t).map(v => transformPart(v, () => s.save())), adopt: (x, save) => transformPart(svgOf(x).v, save) };
const transformList = listMaker('SVGTransformList', SVGTransform, transformMake);
G.SVGTransformList.prototype.createSVGTransformFromMatrix = { createSVGTransformFromMatrix(m) { const t = transformPart(['matrix', [1, 0, 0, 1, 0, 0]], () => {}); t.setMatrix(m); return t; } }.createSVGTransformFromMatrix;
G.SVGTransformList.prototype.consolidate = { consolidate() { const l = [...this]; if (!l.length) return null; const m = l.reduce((x, t) => x.multiply(t.matrix), new DOMMatrix()); return this.initialize(this.createSVGTransformFromMatrix(m)); } }.consolidate;

// -------------------------------------------------------- animated values
const animated = (name, settable, get) => svgPart(({ [name]: class {
  get baseVal() { return svgOf(this).get(); }
  get animVal() { return svgOf(this).get(); }
} })[name], name);
const animatedSettable = name => svgPart(({ [name]: class {
  get baseVal() { return svgOf(this).get(); } set baseVal(v) { svgOf(this).put(v); }
  get animVal() { return svgOf(this).get(); }
} })[name], name);
const SVGAnimatedLength = animated('SVGAnimatedLength'), SVGAnimatedLengthList = animated('SVGAnimatedLengthList'), SVGAnimatedNumberList = animated('SVGAnimatedNumberList'), SVGAnimatedTransformList = animated('SVGAnimatedTransformList'), SVGAnimatedRect = animated('SVGAnimatedRect'), SVGAnimatedPreserveAspectRatio = animated('SVGAnimatedPreserveAspectRatio'), SVGAnimatedAngle = animated('SVGAnimatedAngle');
const SVGAnimatedString = animatedSettable('SVGAnimatedString'), SVGAnimatedNumber = animatedSettable('SVGAnimatedNumber'), SVGAnimatedInteger = animatedSettable('SVGAnimatedInteger'), SVGAnimatedBoolean = animatedSettable('SVGAnimatedBoolean'), SVGAnimatedEnumeration = animatedSettable('SVGAnimatedEnumeration');
const lazily = (C, prop, make) => Object.defineProperty(C.prototype, prop, { configurable: true, enumerable: true, get() { if (!$.isNode(this)) throw new TypeError('Illegal invocation'); return cached(this, 'svg ' + prop, () => make(this)); } });
// Lengths: name, or name=what it is without, with :x or :y for what % are of.
const svgLengths = (C, t) => { for (const w of t.split(' ')) {
  const [, name, way, dflt] = /^(\w+)(?::(\w))?(?:=(.+))?$/.exec(w), base = LENGTH.exec(dflt || '0');
  lazily(C, name, n => { const l = newPart(SVGLength, { n, way, get: () => { const m = LENGTH.exec($.attr(n, name) || ''); return m ? [+m[1], m[2] || ''] : [+base[1], base[2] || '']; }, put: ([v, u]) => n.setAttribute(name, round(v, 6) + (u || '')) }); return newPart(SVGAnimatedLength, { get: () => l }); });
} };
const svgNumbers = (C, t, K1 = SVGAnimatedNumber) => { for (const w of t.split(' ')) { const [name, dflt] = w.split('='); lazily(C, name, n => newPart(K1, { get: () => { const v = parseFloat($.attr(n, name)); return Number.isNaN(v) ? +(dflt || 0) : K1 === SVGAnimatedInteger ? Math.trunc(v) : Math.fround(v); }, put: v => n.setAttribute(name, K1 === SVGAnimatedInteger ? toLong(v) : svg_finite(v, name)) })); } };
const svgEnums = (C, name, values, dflt) => lazily(C, name, n => newPart(SVGAnimatedEnumeration, { get: () => { const i = values.indexOf($.attr(n, name)); return i < 0 ? dflt : i + 1; }, put: v => { v = toUShort(v); if (v < 1 || v > values.length) throw new TypeError(`The enumeration value provided is ${v}.`); n.setAttribute(name, values[v - 1]); } }));
const svgStrings = (C, t) => { for (const name of t.split(' ')) lazily(C, name, n => newPart(SVGAnimatedString, { get: () => $.attr(n, name) || (name === 'href' ? $.attr(n, 'xlink:href') : '') || '', put: v => n.setAttribute(name === 'href' && $.attr(n, 'href') === null && $.attr(n, 'xlink:href') !== null ? 'xlink:href' : name, v) })); };
const toUShort = v => toULong(v) & 0xffff;
class SVGPreserveAspectRatio {
  get align() { const t = svgOf(this).get(); return t[0]; } set align(v) { const s = svgOf(this); s.put([toUShort(v), s.get()[1]]); }
  get meetOrSlice() { return svgOf(this).get()[1]; } set meetOrSlice(v) { const s = svgOf(this); s.put([s.get()[0], toUShort(v)]); }
}
const ALIGNS = ['', 'none', 'xMinYMin', 'xMidYMin', 'xMaxYMin', 'xMinYMid', 'xMidYMid', 'xMaxYMid', 'xMinYMax', 'xMidYMax', 'xMaxYMax'];
constants(SVGPreserveAspectRatio, ['UNKNOWN', 'NONE', ...ALIGNS.slice(2).map(s => s.toUpperCase())].map(s => 'SVG_PRESERVEASPECTRATIO_' + s));
constants(SVGPreserveAspectRatio, ['SVG_MEETORSLICE_UNKNOWN', 'SVG_MEETORSLICE_MEET', 'SVG_MEETORSLICE_SLICE']);
svgPart(SVGPreserveAspectRatio, 'SVGPreserveAspectRatio');
const viewBoxOf = n => { const t = $.attr(n, 'viewBox'); if (t === null) return null; const l = words(t).map(Number); return l.length === 4 && !l.some(Number.isNaN) && l[2] >= 0 && l[3] >= 0 ? l : null; };
const fitsBox = C => {
  lazily(C, 'viewBox', n => { const r = new DOMRect(), s = r[SHAPE]; ['x', 'y', 'width', 'height'].forEach((k, i) => Object.defineProperty(s, k, { enumerable: true, configurable: true, get: () => (viewBoxOf(n) || [0, 0, 0, 0])[i], set: v => { const l = viewBoxOf(n) || [0, 0, 0, 0]; l[i] = v; n.setAttribute('viewBox', l.join(' ')); } })); return newPart(SVGAnimatedRect, { get: () => r }); });
  aspect(C);
};
const aspect = C => lazily(C, 'preserveAspectRatio', n => { const p = newPart(SVGPreserveAspectRatio, { get: () => { const m = /^\s*(none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max))(?:\s+(meet|slice))?\s*$/.exec($.attr(n, 'preserveAspectRatio') || ''); return m ? [ALIGNS.indexOf(m[1]), m[2] === 'slice' ? 2 : 1] : [6, 1]; }, put: ([a, m]) => n.setAttribute('preserveAspectRatio', ALIGNS[a] + (m === 2 ? ' slice' : ' meet')) }); return newPart(SVGAnimatedPreserveAspectRatio, { get: () => p }); });

// --------------------------------------------------------------- elements
const svgEl = (name, tags, Base = SVGElement, members) => {
  const cls = ({ [name]: class extends Base {} })[name];
  if (members) Object.defineProperties(cls.prototype, Object.getOwnPropertyDescriptors(members));
  tag(cls, name);
  for (const t of tags.split(' ').filter(Boolean)) $.proto('svg ' + t, cls.prototype);
  return cls;
};
// An element's own transform.
const ownTransform = n => { const css = $.style(n, 'transform'); if (css && css !== 'none') return new DOMMatrix(css); return readTransform($.attr(n, 'transform') || '').reduce((m, t) => m.multiply(transformMatrix(t)), new DOMMatrix()); };
const isViewport = n => $.ns(n) === 1 && $.name(n) === 'svg';
// From the inside of an svg element to its own box.
const viewportMatrix = n => {
  const m = new DOMMatrix(), outer = !isInnerViewport(n), w = outer ? svgSize(n, 'width') : n.width.baseVal.value, h = outer ? svgSize(n, 'height') : n.height.baseVal.value;
  if (!outer) m.translateSelf(n.x.baseVal.value, n.y.baseVal.value);
  const v = viewBoxOf(n);
  if (!v || !v[2] || !v[3]) return m;
  const p = n.preserveAspectRatio.baseVal, sx = w / v[2], sy = h / v[3];
  if (p.align === 1) return m.scaleSelf(sx, sy).translateSelf(-v[0], -v[1]);
  const s = p.meetOrSlice === 2 ? Math.max(sx, sy) : Math.min(sx, sy), a = p.align - 2;
  return m.translateSelf((w - v[2] * s) * (a % 3) / 2, (h - v[3] * s) * Math.floor(a / 3) / 2).scaleSelf(s, s).translateSelf(-v[0], -v[1]);
};
const isInnerViewport = n => { const p = $.parent(n); return !!p && $.kind(p) === 1 && $.ns(p) === 1 && $.name(p) !== 'foreignObject'; };
const matrixTo = (n, all) => {
  let m = new DOMMatrix();
  if (isViewport(n)) { m = viewportMatrix(n); if (!all && !isInnerViewport(n)) return [m, n]; if (!isInnerViewport(n)) return [m, n]; }
  else m = ownTransform(n);
  for (let p = $.parent(n); p && $.kind(p) === 1 && $.ns(p) === 1; p = $.parent(p)) {
    if (isViewport(p)) { m = viewportMatrix(p).multiply(m); if (!all || !isInnerViewport(p)) return [m, p]; }
    else m = ownTransform(p).multiply(m);
  }
  return [m, null];
};
svgEl('SVGGraphicsElement', '', SVGElement, {
  getBBox() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); const r = $.svgInfo(this, 0); return new DOMRect(r[0], r[1], r[2], r[3]); },
  getCTM() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); const [m, svg] = matrixTo(this, false); return svg ? m : null; },
  getScreenCTM() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); const [m, svg] = matrixTo(this, true); if (!svg) return null; const r = $.rect(svg), b = $.metrics(svg); return new DOMMatrix().translateSelf(r[0] + (b[3] || 0) + (parseFloat($.style(svg, 'padding-left')) || 0), r[1] + (b[2] || 0) + (parseFloat($.style(svg, 'padding-top')) || 0)).multiply(m); },
});
lazily(G.SVGGraphicsElement, 'transform', n => { const l = transformList(n, 'transform'); return newPart(SVGAnimatedTransformList, { get: () => l }); });
svgEl('SVGGeometryElement', '', G.SVGGraphicsElement, {
  getTotalLength() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); const l = $.svgInfo(this, 1); if (l === null) fail('InvalidStateError', "Failed to execute 'getTotalLength' on 'SVGGeometryElement': This element is non-rendered element."); return Math.fround(l); },
  getPointAtLength(d) { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); need(1, arguments, "'getPointAtLength' on 'SVGGeometryElement'"); const p = $.svgInfo(this, 2, svg_finite(d, 'getPointAtLength')); return new DOMPoint(Math.fround(p[0]), Math.fround(p[1])); },
  isPointInFill(p = {}) { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); return $.svgInfo(this, 3, +p.x || 0, +p.y || 0); },
  isPointInStroke(p = {}) { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); return $.svgInfo(this, 4, +p.x || 0, +p.y || 0); },
});
svgNumbers(G.SVGGeometryElement, 'pathLength');
const GEO = G.SVGGeometryElement, GRA = G.SVGGraphicsElement;
svgEl('SVGSVGElement', 'svg', GRA, {
  get currentScale() { return this[SVGP] || 1; }, set currentScale(v) { hide(this, SVGP, +v); }, get currentTranslate() { return cached(this, 'translate', () => new DOMPoint()); },
  suspendRedraw() { return 1; }, unsuspendRedraw() {}, unsuspendRedrawAll() {}, forceRedraw() {}, pauseAnimations() {}, unpauseAnimations() {}, animationsPaused() { return false; }, getCurrentTime() { return performance.now() / 1000; }, setCurrentTime() {}, deselectAll() {},
  getElementById(id) { return $.query(this, '#' + CSS.escape(str(id)), false); },
  getIntersectionList() { return nodeList([]); }, getEnclosureList() { return nodeList([]); }, checkIntersection() { return false; }, checkEnclosure() { return false; },
  createSVGNumber() { return numberPart(0, () => {}); }, createSVGLength() { return ownLength(this); }, createSVGAngle() { return newPart(SVGAngle, { u: 1, v: 0 }); }, createSVGPoint() { return new DOMPoint(); }, createSVGMatrix() { return new DOMMatrix(); }, createSVGRect() { return new DOMRect(); },
  createSVGTransform() { return transformPart(['matrix', [1, 0, 0, 1, 0, 0]], () => {}); }, createSVGTransformFromMatrix(m) { const t = this.createSVGTransform(); t.setMatrix(m); return t; },
});
svgLengths(G.SVGSVGElement, 'x:x y:y width:x=100% height:y=100%'); fitsBox(G.SVGSVGElement);
svgEl('SVGGElement', 'g', GRA); svgEl('SVGDefsElement', 'defs', GRA); svgEl('SVGSwitchElement', 'switch', GRA); svgEl('SVGDescElement', 'desc'); svgEl('SVGTitleElement', 'title'); svgEl('SVGMetadataElement', 'metadata');
svgEl('SVGSymbolElement', 'symbol', GRA); fitsBox(G.SVGSymbolElement);
svgEl('SVGUseElement', 'use', GRA); svgLengths(G.SVGUseElement, 'x:x y:y width:x height:y'); svgStrings(G.SVGUseElement, 'href');
svgEl('SVGImageElement', 'image', GRA, { get crossOrigin() { return $.attr(this, 'crossorigin'); }, decode() { return Promise.resolve(); } }); svgLengths(G.SVGImageElement, 'x:x y:y width:x height:y'); svgStrings(G.SVGImageElement, 'href'); aspect(G.SVGImageElement);
svgEl('SVGPathElement', 'path', GEO);
svgEl('SVGRectElement', 'rect', GEO); svgLengths(G.SVGRectElement, 'x:x y:y width:x height:y rx:x ry:y');
svgEl('SVGCircleElement', 'circle', GEO); svgLengths(G.SVGCircleElement, 'cx:x cy:y r');
svgEl('SVGEllipseElement', 'ellipse', GEO); svgLengths(G.SVGEllipseElement, 'cx:x cy:y rx:x ry:y');
svgEl('SVGLineElement', 'line', GEO); svgLengths(G.SVGLineElement, 'x1:x y1:y x2:x y2:y');
for (const [c, t] of [['SVGPolylineElement', 'polyline'], ['SVGPolygonElement', 'polygon']]) { svgEl(c, t, GEO); for (const k of ['points', 'animatedPoints']) lazily(G[c], k, n => pointList(n, 'points')); }
// The letters of a text: [x, y, how far it takes the text, how it's turned, up, down, units].
const lettersOf = n => { const a = $.svgInfo(n, 5) || [], out = []; for (let i = 0; i < a.length; i += 7) { const l = a.slice(i, i + 7); for (let k = 0; k < l[6]; k++) out.push(l); } return out; };
const letterAt = (n, i, what) => { need(1, [i].filter(x => x !== undefined), `'${what}' on 'SVGTextContentElement'`); i = i >>> 0; const l = lettersOf(n); if (i >= l.length) fail('IndexSizeError', `Failed to execute '${what}' on 'SVGTextContentElement': The charnum provided (${i}) is greater than or equal to the maximum bound (${l.length}).`); return l[i]; };
const lettersLong = l => { let sum = 0; l.forEach((c, i) => { if (c !== l[i - 1]) sum += c[2]; }); return sum; };
svgEl('SVGTextContentElement', '', GRA, {
  getNumberOfChars() { return lettersOf(this).length; },
  getComputedTextLength() { return lettersLong(lettersOf(this)); },
  getSubStringLength(i, n) { need(2, arguments, "'getSubStringLength' on 'SVGTextContentElement'"); i = i >>> 0; n = n >>> 0; const l = lettersOf(this); if (i >= l.length) fail('IndexSizeError', `Failed to execute 'getSubStringLength' on 'SVGTextContentElement': The charnum provided (${i}) is greater than or equal to the maximum bound (${l.length}).`); return lettersLong(l.slice(i, i + n)); },
  getStartPositionOfChar(i) { const c = letterAt(this, i, 'getStartPositionOfChar'); return new DOMPoint(c[0], c[1]); },
  getEndPositionOfChar(i) { const c = letterAt(this, i, 'getEndPositionOfChar'), r = c[3] * Math.PI / 180; return new DOMPoint(c[0] + Math.cos(r) * c[2], c[1] + Math.sin(r) * c[2]); },
  getExtentOfChar(i) { const c = letterAt(this, i, 'getExtentOfChar'), r = c[3] * Math.PI / 180, xs = [], ys = []; for (const [u, v] of [[0, -c[4]], [c[2], -c[4]], [0, c[5]], [c[2], c[5]]]) { xs.push(c[0] + Math.cos(r) * u - Math.sin(r) * v); ys.push(c[1] + Math.sin(r) * u + Math.cos(r) * v); } const x = Math.min(...xs), y = Math.min(...ys); return new DOMRect(x, y, Math.max(...xs) - x, Math.max(...ys) - y); },
  getRotationOfChar(i) { return letterAt(this, i, 'getRotationOfChar')[3]; },
  getCharNumAtPosition(p = {}) { const x = +p.x || 0, y = +p.y || 0; return lettersOf(this).findIndex(c => { const r = c[3] * Math.PI / 180, dx = x - c[0], dy = y - c[1], u = Math.cos(r) * dx + Math.sin(r) * dy, v = Math.cos(r) * dy - Math.sin(r) * dx; return u >= 0 && u < c[2] && v >= -c[4] && v < c[5]; }); },
  selectSubString() {},
});
svgLengths(G.SVGTextContentElement, 'textLength:x'); svgEnums(G.SVGTextContentElement, 'lengthAdjust', ['spacing', 'spacingAndGlyphs'], 1);
svgEl('SVGTextPositioningElement', '', G.SVGTextContentElement);
for (const [k, w] of [['x', 'x'], ['y', 'y'], ['dx', 'x'], ['dy', 'y']]) lazily(G.SVGTextPositioningElement, k, n => { const l = lengthList(n, k, w); return newPart(SVGAnimatedLengthList, { get: () => l }); });
lazily(G.SVGTextPositioningElement, 'rotate', n => { const l = numberList(n, 'rotate'); return newPart(SVGAnimatedNumberList, { get: () => l }); });
svgEl('SVGTextElement', 'text', G.SVGTextPositioningElement); svgEl('SVGTSpanElement', 'tspan', G.SVGTextPositioningElement);
svgEl('SVGTextPathElement', 'textPath', G.SVGTextContentElement); svgLengths(G.SVGTextPathElement, 'startOffset:x'); svgStrings(G.SVGTextPathElement, 'href');
svgEl('SVGAElement', 'a', GRA); svgStrings(G.SVGAElement, 'href target'); tokens(G.SVGAElement, 'relList', 'rel', ['noreferrer', 'noopener', 'opener']); reflect(G.SVGAElement, 'download ping rel hreflang type referrerPolicy');
svgEl('SVGForeignObjectElement', 'foreignObject', GRA); svgLengths(G.SVGForeignObjectElement, 'x:x y:y width:x height:y');
svgEl('SVGClipPathElement', 'clipPath', GRA); svgEnums(G.SVGClipPathElement, 'clipPathUnits', ['userSpaceOnUse', 'objectBoundingBox'], 1);
svgEl('SVGMaskElement', 'mask'); svgLengths(G.SVGMaskElement, 'x:x=-10% y:y=-10% width:x=120% height:y=120%'); svgEnums(G.SVGMaskElement, 'maskUnits', ['userSpaceOnUse', 'objectBoundingBox'], 2); svgEnums(G.SVGMaskElement, 'maskContentUnits', ['userSpaceOnUse', 'objectBoundingBox'], 1);
svgEl('SVGMarkerElement', 'marker', SVGElement, {
  setOrientToAuto() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); this.setAttribute('orient', 'auto'); },
  setOrientToAngle(a) { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); if (!(a instanceof SVGAngle)) throw new TypeError("parameter 1 is not of type 'SVGAngle'."); this.setAttribute('orient', a.valueAsString); },
});
svgLengths(G.SVGMarkerElement, 'refX:x refY:y markerWidth:x=3 markerHeight:y=3');
svgEnums(G.SVGMarkerElement, 'markerUnits', ['userSpaceOnUse', 'strokeWidth'], 2);
constants(G.SVGMarkerElement, ['SVG_MARKERUNITS_UNKNOWN', 'SVG_MARKERUNITS_USERSPACEONUSE', 'SVG_MARKERUNITS_STROKEWIDTH']);
constants(G.SVGMarkerElement, ['SVG_MARKER_ORIENT_UNKNOWN', 'SVG_MARKER_ORIENT_AUTO', 'SVG_MARKER_ORIENT_ANGLE']);
lazily(G.SVGMarkerElement, 'orientType', n => newPart(SVGAnimatedEnumeration, { get: () => { const v = ($.attr(n, 'orient') || '').trim(); return v === 'auto' || v === 'auto-start-reverse' ? 1 : 2; }, put: v => { v = toUShort(v); if (v === 1) n.setAttribute('orient', 'auto'); else if (v === 2) n.setAttribute('orient', '0'); else throw new TypeError(`The enumeration value provided is ${v}.`); } }));
lazily(G.SVGMarkerElement, 'orientAngle', n => { const a = newPart(SVGAngle, { u: 1, v: 0 }); return newPart(SVGAnimatedAngle, { get: () => a }); });
fitsBox(G.SVGMarkerElement);
svgEl('SVGPatternElement', 'pattern'); svgLengths(G.SVGPatternElement, 'x:x y:y width:x height:y'); svgStrings(G.SVGPatternElement, 'href'); svgEnums(G.SVGPatternElement, 'patternUnits', ['userSpaceOnUse', 'objectBoundingBox'], 2); svgEnums(G.SVGPatternElement, 'patternContentUnits', ['userSpaceOnUse', 'objectBoundingBox'], 1); fitsBox(G.SVGPatternElement);
lazily(G.SVGPatternElement, 'patternTransform', n => { const l = transformList(n, 'patternTransform'); return newPart(SVGAnimatedTransformList, { get: () => l }); });
svgEl('SVGGradientElement', ''); svgStrings(G.SVGGradientElement, 'href'); svgEnums(G.SVGGradientElement, 'gradientUnits', ['userSpaceOnUse', 'objectBoundingBox'], 2); svgEnums(G.SVGGradientElement, 'spreadMethod', ['pad', 'reflect', 'repeat'], 1);
lazily(G.SVGGradientElement, 'gradientTransform', n => { const l = transformList(n, 'gradientTransform'); return newPart(SVGAnimatedTransformList, { get: () => l }); });
svgEl('SVGLinearGradientElement', 'linearGradient', G.SVGGradientElement); svgLengths(G.SVGLinearGradientElement, 'x1:x y1:y x2:x=100% y2:y');
svgEl('SVGRadialGradientElement', 'radialGradient', G.SVGGradientElement); svgLengths(G.SVGRadialGradientElement, 'cx:x=50% cy:y=50% r=50% fx:x=50% fy:y=50% fr');
svgEl('SVGStopElement', 'stop'); svgNumbers(G.SVGStopElement, 'offset');
svgEl('SVGViewElement', 'view'); fitsBox(G.SVGViewElement);
svgEl('SVGStyleElement', 'style', SVGElement, { get sheet() { return Object.getOwnPropertyDescriptor(G.HTMLStyleElement.prototype, 'sheet').get.call(this); }, get disabled() { const s = this.sheet; return s ? s.disabled : false; }, set disabled(v) { const s = this.sheet; if (s) s.disabled = !!v; } }); reflect(G.SVGStyleElement, 'type media title');
svgEl('SVGScriptElement', 'script'); reflect(G.SVGScriptElement, 'type crossOrigin:s:crossorigin'); svgStrings(G.SVGScriptElement, 'href');
svgEl('SVGFilterElement', 'filter'); svgLengths(G.SVGFilterElement, 'x:x=-10% y:y=-10% width:x=120% height:y=120%'); svgStrings(G.SVGFilterElement, 'href'); svgEnums(G.SVGFilterElement, 'filterUnits', ['userSpaceOnUse', 'objectBoundingBox'], 2); svgEnums(G.SVGFilterElement, 'primitiveUnits', ['userSpaceOnUse', 'objectBoundingBox'], 1);
svgEl('SVGComponentTransferFunctionElement', '', SVGElement);
for (const t of ['Blend', 'ColorMatrix', 'ComponentTransfer', 'Composite', 'ConvolveMatrix', 'DiffuseLighting', 'DisplacementMap', 'DistantLight', 'DropShadow', 'Flood', 'GaussianBlur', 'Image', 'Merge', 'MergeNode', 'Morphology', 'Offset', 'PointLight', 'SpecularLighting', 'SpotLight', 'Tile', 'Turbulence']) { const C = svgEl(`SVGFE${t}Element`, 'fe' + t); svgStrings(C, 'in1 result'); svgLengths(C, 'x:x y:y width:x=100% height:y=100%'); }
for (const t of ['FuncA', 'FuncB', 'FuncG', 'FuncR']) svgEl(`SVGFE${t}Element`, 'fe' + t, G.SVGComponentTransferFunctionElement);
const svgConst = (C, pre, names) => names.forEach((n, i) => {
  const k = pre + n;
  Object.defineProperty(C, k, { value: i, enumerable: true });
  Object.defineProperty(C.prototype, k, { value: i, enumerable: true });
});
svgConst(G.SVGFEBlendElement, 'SVG_FEBLEND_MODE_', ['UNKNOWN', 'NORMAL', 'MULTIPLY', 'SCREEN', 'DARKEN', 'LIGHTEN', 'OVERLAY', 'COLOR_DODGE', 'COLOR_BURN', 'HARD_LIGHT', 'SOFT_LIGHT', 'DIFFERENCE', 'EXCLUSION', 'HUE', 'SATURATION', 'COLOR', 'LUMINOSITY']);
svgEnums(G.SVGFEBlendElement, 'mode', ['normal', 'multiply', 'screen', 'darken', 'lighten', 'overlay', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'], 1);
svgStrings(G.SVGFEBlendElement, 'in2');
svgConst(G.SVGFEColorMatrixElement, 'SVG_FECOLORMATRIX_TYPE_', ['UNKNOWN', 'MATRIX', 'SATURATE', 'HUEROTATE', 'LUMINANCETOALPHA']);
svgEnums(G.SVGFEColorMatrixElement, 'type', ['matrix', 'saturate', 'hueRotate', 'luminanceToAlpha'], 1);
lazily(G.SVGFEColorMatrixElement, 'values', n => { const l = numberList(n, 'values'); return newPart(SVGAnimatedNumberList, { get: () => l }); });
svgConst(G.SVGFECompositeElement, 'SVG_FECOMPOSITE_OPERATOR_', ['UNKNOWN', 'OVER', 'IN', 'OUT', 'ATOP', 'XOR', 'ARITHMETIC']);
svgEnums(G.SVGFECompositeElement, 'operator', ['over', 'in', 'out', 'atop', 'xor', 'arithmetic'], 1);
svgStrings(G.SVGFECompositeElement, 'in2'); svgNumbers(G.SVGFECompositeElement, 'k1 k2 k3 k4');
svgConst(G.SVGFEConvolveMatrixElement, 'SVG_EDGEMODE_', ['UNKNOWN', 'DUPLICATE', 'WRAP', 'NONE']);
svgEnums(G.SVGFEConvolveMatrixElement, 'edgeMode', ['duplicate', 'wrap', 'none'], 1);
svgNumbers(G.SVGFEConvolveMatrixElement, 'divisor bias kernelUnitLengthX kernelUnitLengthY');
for (const k of ['orderX', 'orderY', 'targetX', 'targetY']) lazily(G.SVGFEConvolveMatrixElement, k, n => newPart(SVGAnimatedInteger, { get: () => parseInt($.attr(n, k) || '0', 10) || 0, put: v => n.setAttribute(k, str(toLong(v))) }));
lazily(G.SVGFEConvolveMatrixElement, 'kernelMatrix', n => { const l = numberList(n, 'kernelMatrix'); return newPart(SVGAnimatedNumberList, { get: () => l }); });
lazily(G.SVGFEConvolveMatrixElement, 'preserveAlpha', n => newPart(SVGAnimatedBoolean, { get: () => $.attr(n, 'preserveAlpha') === 'true', put: v => n.setAttribute('preserveAlpha', v ? 'true' : 'false') }));
svgConst(G.SVGFEDisplacementMapElement, 'SVG_CHANNEL_', ['UNKNOWN', 'R', 'G', 'B', 'A']);
svgEnums(G.SVGFEDisplacementMapElement, 'xChannelSelector', ['R', 'G', 'B', 'A'], 4);
svgEnums(G.SVGFEDisplacementMapElement, 'yChannelSelector', ['R', 'G', 'B', 'A'], 4);
svgStrings(G.SVGFEDisplacementMapElement, 'in2'); svgNumbers(G.SVGFEDisplacementMapElement, 'scale');
svgConst(G.SVGFEMorphologyElement, 'SVG_MORPHOLOGY_OPERATOR_', ['UNKNOWN', 'ERODE', 'DILATE']);
svgEnums(G.SVGFEMorphologyElement, 'operator', ['erode', 'dilate'], 1);
svgNumbers(G.SVGFEMorphologyElement, 'radiusX radiusY');
svgConst(G.SVGFETurbulenceElement, 'SVG_TURBULENCE_TYPE_', ['UNKNOWN', 'FRACTALNOISE', 'TURBULENCE']);
svgConst(G.SVGFETurbulenceElement, 'SVG_STITCHTYPE_', ['UNKNOWN', 'STITCH', 'NOSTITCH']);
svgEnums(G.SVGFETurbulenceElement, 'type', ['fractalNoise', 'turbulence'], 2);
svgEnums(G.SVGFETurbulenceElement, 'stitchTiles', ['stitch', 'noStitch'], 2);
svgNumbers(G.SVGFETurbulenceElement, 'baseFrequencyX baseFrequencyY seed');
lazily(G.SVGFETurbulenceElement, 'numOctaves', n => newPart(SVGAnimatedInteger, { get: () => parseInt($.attr(n, 'numOctaves') || '1', 10) || 1, put: v => n.setAttribute('numOctaves', str(toLong(v))) }));
svgConst(G.SVGComponentTransferFunctionElement, 'SVG_FECOMPONENTTRANSFER_TYPE_', ['UNKNOWN', 'IDENTITY', 'TABLE', 'DISCRETE', 'LINEAR', 'GAMMA']);
svgEnums(G.SVGComponentTransferFunctionElement, 'type', ['identity', 'table', 'discrete', 'linear', 'gamma'], 1);
lazily(G.SVGComponentTransferFunctionElement, 'tableValues', n => { const l = numberList(n, 'tableValues'); return newPart(SVGAnimatedNumberList, { get: () => l }); });
svgNumbers(G.SVGComponentTransferFunctionElement, 'slope intercept amplitude exponent offset');
svgNumbers(G.SVGFEDiffuseLightingElement, 'surfaceScale diffuseConstant kernelUnitLengthX kernelUnitLengthY');
svgNumbers(G.SVGFESpecularLightingElement, 'surfaceScale specularConstant specularExponent kernelUnitLengthX kernelUnitLengthY');
svgNumbers(G.SVGFEDistantLightElement, 'azimuth elevation');
svgNumbers(G.SVGFEPointLightElement, 'x y z');
svgNumbers(G.SVGFESpotLightElement, 'x y z pointsAtX pointsAtY pointsAtZ specularExponent limitingConeAngle');
svgConst(G.SVGFEGaussianBlurElement, 'SVG_EDGEMODE_', ['UNKNOWN', 'DUPLICATE', 'WRAP', 'NONE']);
svgEnums(G.SVGFEGaussianBlurElement, 'edgeMode', ['duplicate', 'wrap', 'none'], 1);
svgNumbers(G.SVGFEGaussianBlurElement, 'stdDeviationX stdDeviationY');
G.SVGFEGaussianBlurElement.prototype.setStdDeviation = function setStdDeviation(x, y) { need(2, arguments, "'setStdDeviation' on 'SVGFEGaussianBlurElement'"); this.setAttribute('stdDeviation', `${+x} ${+y}`); };
svgNumbers(G.SVGFEOffsetElement, 'dx dy');
svgNumbers(G.SVGFEDropShadowElement, 'dx dy stdDeviationX stdDeviationY');
G.SVGFEDropShadowElement.prototype.setStdDeviation = function setStdDeviation(x, y) { need(2, arguments, "'setStdDeviation' on 'SVGFEDropShadowElement'"); this.setAttribute('stdDeviation', `${+x} ${+y}`); };
svgStrings(G.SVGFEImageElement, 'href'); svgEnums(G.SVGFEImageElement, 'crossOrigin', ['anonymous', 'use-credentials'], 0); aspect(G.SVGFEImageElement);
svgEl('SVGAnimationElement', '', SVGElement, { get targetElement() { const h = $.attr(this, 'href') ?? $.attr(this, 'xlink:href'); return h && h[0] === '#' ? document.getElementById(h.slice(1)) : this.parentElement; }, getStartTime() { return 0; }, getCurrentTime() { return 0; }, getSimpleDuration() { return 0; }, beginElement() {}, beginElementAt() {}, endElement() {}, endElementAt() {} });
for (const [c, t] of [['Animate', 'animate'], ['AnimateMotion', 'animateMotion'], ['AnimateTransform', 'animateTransform'], ['Set', 'set']]) svgEl(`SVG${c}Element`, t, G.SVGAnimationElement);
svgEl('SVGMPathElement', 'mpath'); svgStrings(G.SVGMPathElement, 'href');
Object.defineProperty(SVGElement.prototype, 'viewportElement', { configurable: true, enumerable: true, get() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); for (let p = this.parentElement; p && $.ns(p) === 1; p = p.parentElement) if (isViewport(p)) return p; return null; } });
Object.defineProperty(SVGElement.prototype, 'ownerSVGElement', { configurable: true, enumerable: true, get() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); return this.viewportElement; } });
lazily(SVGElement, 'className', n => newPart(SVGAnimatedString, { get: () => $.attr(n, 'class') || '', put: v => n.setAttribute('class', v) }));
for (const C of [G.SVGGraphicsElement]) { lazily(C, 'requiredExtensions', () => []); lazily(C, 'systemLanguage', () => []); }
for (const [k, C] of [['SVGPoint', DOMPoint], ['SVGRect', DOMRect], ['SVGMatrix', DOMMatrix]]) expose(k, C);
