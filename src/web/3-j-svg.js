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
// An svg element's own viewport: an inner one is its width and height, and
// the outermost one is the content box CSS gives it.
const ownViewport = n => isViewport(n) && isInnerViewport(n)
  ? [n.width.baseVal.value, n.height.baseVal.value]
  : [svgViewSize(n, 'width'), svgViewSize(n, 'height')];
// The size percentages in an element are of: that of the nearest svg
// ancestor, in its viewBox's units if it has one.
const viewportOf = n => {
  for (let p = $.parent(n); p && $.kind(p) === 1; p = $.parent(p)) if (isViewport(p)) { const v = viewBoxOf(p); return v ? [v[2], v[3]] : ownViewport(p); }
  return ownViewport(n);
};
const svgViewSize = (n, k) => {
  const m = $.metrics(n), x = k === 'width';
  if (!m || !(m[0] || m[1])) return x ? 300 : 150;
  const pad = side => parseFloat($.style(n, 'padding-' + side)) || 0;
  return Math.max(0, x ? m[0] - pad('left') - pad('right') : m[1] - pad('top') - pad('bottom'));
};
// What 100% is, along x, y or neither.
const percentOf = (n, way) => { const [w, h] = viewportOf(n); return way === 'x' ? w : way === 'y' ? h : Math.sqrt((w * w + h * h) / 2); };
const svgLengthUnit = u => u === '' || u === '%' || CSSV.UNITS[u]?.[0] === 'length';
const unitSize = (n, u, way) => {
  if (!u || u === 'px') return 1;
  if (u === '%') return n ? percentOf(n, way) / 100 : 1;
  const unit = CSSV.UNITS[u];
  if (!unit || unit[0] !== 'length') return 1;
  if (unit[1]) return unit[1];
  if (!n || !$.connected(n)) {
    if (u === 'em') return 16;
    if (u === 'ex') return 8;
    n = G.document.documentElement;
    if (!n) return 1;
  }
  return COMPUTED.contextOf(n,'').unit(u) ?? 1;
};
// Six significant digits, including for very small values. Rounding
// to six decimal places would turn a nonzero angle or length into zero.
const svgNumberText = v => {
  if (!v) return '0';
  const rounded = Number(Math.fround(v).toPrecision(6));
  if (Math.abs(rounded) >= 1e-4 && Math.abs(rounded) < 1e6) return String(rounded);
  return rounded.toExponential().replace(/e([+-])(\d)$/, (_, sign, digit) => 'e' + sign + '0' + digit);
};
// Pixels in a unit that large: nothing is some per cent of an empty viewport.
const toUnit = (px, size) => size ? px / size : 0;
class SVGLength {
  constructor() { illegal(); }
  get unitType() { const i = LENGTH_UNITS.indexOf(lc(svgOf(this).get()[1] || ''), 1); return i < 0 ? 0 : i; }
  get value() { const s = svgOf(this), [v, u] = s.get(); return Math.fround(v * unitSize(s.n, lc(u || ''), s.way)); }
  set value(v) { const s = svgOf(this), u = s.get()[1]; s.put([toUnit(svg_finite(v, 'SVGLength.value'), unitSize(s.n, lc(u || ''), s.way)), u]); }
  get valueInSpecifiedUnits() { return Math.fround(svgOf(this).get()[0]); }
  set valueInSpecifiedUnits(v) { const s = svgOf(this); s.put([svg_finite(v, 'SVGLength.valueInSpecifiedUnits'), s.get()[1]]); }
  get valueAsString() { const [v, u] = svgOf(this).get(); return svgNumberText(v) + (u || ''); }
  set valueAsString(t) { const s = svgOf(this), m = LENGTH.exec(str(t)); if (!m || !svgLengthUnit(lc(m[2] || ''))) fail('SyntaxError', `The value provided ('${t}') is invalid.`); s.put([+m[1], lc(m[2] || '')]); }
  newValueSpecifiedUnits(u, v) { need(2, arguments, "newValueSpecifiedUnits"); const s = svgOf(this); u = toUShort(u); v = svg_finite(v, 'newValueSpecifiedUnits'); if (!(u >= 1 && u <= 10)) fail('NotSupportedError', 'Cannot set value with unknown or invalid units.'); s.put([v, LENGTH_UNITS[u]]); }
  convertToSpecifiedUnits(u) { need(1, arguments, "convertToSpecifiedUnits"); const s = svgOf(this); if (!(u >= 1 && u <= 10)) fail('NotSupportedError', 'Cannot convert to unknown or invalid units.'); const px = this.value; s.put([toUnit(px, unitSize(s.n, LENGTH_UNITS[u], s.way)), LENGTH_UNITS[u]]); }
}
const constants = (C, names) => names.forEach((n, i) => { for (const o of [C, C.prototype]) Object.defineProperty(o, n, { value: i, enumerable: true }); });
constants(SVGLength, ['SVG_LENGTHTYPE_UNKNOWN', 'SVG_LENGTHTYPE_NUMBER', 'SVG_LENGTHTYPE_PERCENTAGE', 'SVG_LENGTHTYPE_EMS', 'SVG_LENGTHTYPE_EXS', 'SVG_LENGTHTYPE_PX', 'SVG_LENGTHTYPE_CM', 'SVG_LENGTHTYPE_MM', 'SVG_LENGTHTYPE_IN', 'SVG_LENGTHTYPE_PT', 'SVG_LENGTHTYPE_PC']);
svgPart(SVGLength, 'SVGLength');
const ownLength = (n, way) => { let v = [0, '']; return newPart(SVGLength, { n, way, get: () => v, put: x => { v = x; } }); };
class SVGNumber { constructor() { illegal(); } get value() { return svgOf(this).get(); } set value(v) { svgOf(this).put(Math.fround(svg_finite(v, 'SVGNumber.value'))); } }
svgPart(SVGNumber, 'SVGNumber');
// Keep the specified value and unit together. A marker also distinguishes
// auto orientations from a literal angle of zero.
const angleSuffix = ['turn', '', 'deg', 'rad', 'grad'];
const angleScale = [360, 1, 1, 180 / Math.PI, 0.9];
const svgFloat = v => Math.fround(Math.max(-3.4028234663852886e38, Math.min(3.4028234663852886e38, v)));
const angleValue = (v, u = 1, type = 2) => ({v:svgFloat(v), u, type});
const readAngle = text => {
  if (text === 'auto' || text === 'auto-start-reverse') return angleValue(0,1,text === 'auto' ? 1 : 3);
  const m = LENGTH.exec(text), unit = m && angleSuffix.indexOf(m[2] || '');
  return m && unit >= 0 && Number.isFinite(+m[1]) ? angleValue(+m[1],unit) : null;
};
const angleDegrees = a => a.v * angleScale[a.u];
const angleText = a => svgNumberText(a.v) + angleSuffix[a.u];
const checkedAngleUnit = u => {
  u = toUShort(u);
  if (!u || u >= angleSuffix.length) fail('NotSupportedError', 'Invalid angle unit');
  return u;
};
class SVGAngle {
  constructor() { illegal(); }
  get unitType() { return svgOf(this).get().u; }
  get value() { return svgFloat(angleDegrees(svgOf(this).get())); }
  set value(v) {
    const s = svgOf(this), u = s.get().u;
    s.put(angleValue(svg_finite(v, 'SVGAngle.value') / angleScale[u],u));
  }
  get valueInSpecifiedUnits() { return svgOf(this).get().v; }
  set valueInSpecifiedUnits(v) {
    const s = svgOf(this);
    s.put(angleValue(svg_finite(v, 'SVGAngle.valueInSpecifiedUnits'),s.get().u));
  }
  get valueAsString() { return angleText(svgOf(this).get()); }
  set valueAsString(t) {
    const s = svgOf(this), a = readAngle(str(t).trim());
    if (!a || !a.u) fail('SyntaxError', 'Invalid angle');
    s.put(a);
  }
  newValueSpecifiedUnits(u, v) {
    need(2, arguments, 'newValueSpecifiedUnits');
    const s = svgOf(this);
    u = toUShort(u);
    v = svg_finite(v, 'newValueSpecifiedUnits');
    s.put(angleValue(v,checkedAngleUnit(u)));
  }
  convertToSpecifiedUnits(u) {
    need(1, arguments, 'convertToSpecifiedUnits');
    const s = svgOf(this), unit = checkedAngleUnit(u);
    s.put(angleValue(angleDegrees(s.get()) / angleScale[unit],unit));
  }
}
constants(SVGAngle, ['SVG_ANGLETYPE_UNKNOWN', 'SVG_ANGLETYPE_UNSPECIFIED', 'SVG_ANGLETYPE_DEG', 'SVG_ANGLETYPE_RAD', 'SVG_ANGLETYPE_GRAD']);
svgPart(SVGAngle, 'SVGAngle');

// A list kept in an attribute: `read` makes its items, `text` prints them.
const ENTRY = $.symbol('list entry');
const svgList = (name, Item, make) => {
  const C = ({ [name]: class {
    constructor() { illegal(); }
    get numberOfItems() { return listNow(this).length; }
    get length() { return listNow(this).length; }
    clear() { listPut(this, []); }
    initialize(v) { need(1, arguments, "initialize"); const x = entry(this, v); listPut(this, [x]); return x; }
    getItem(i) { need(1, arguments, "getItem"); const l = listNow(this); i = toULong(i); if (i >= l.length) fail('IndexSizeError', `The index provided (${i}) is greater than or equal to the maximum bound (${l.length}).`); return l[i]; }
    insertItemBefore(v, i) { need(2, arguments, "insertItemBefore"); const l = listNow(this).slice(), x = entry(this, v); l.splice(Math.min(toULong(i), l.length), 0, x); listPut(this, l); return x; }
    replaceItem(v, i) { need(2, arguments, "replaceItem"); const l = listNow(this).slice(); i = toULong(i); if (i >= l.length) fail('IndexSizeError', 'The index provided is out of range.'); const x = entry(this, v); l[i] = x; listPut(this, l); return x; }
    removeItem(i) { need(1, arguments, "removeItem"); const l = listNow(this).slice(); i = toULong(i); if (i >= l.length) fail('IndexSizeError', 'The index provided is out of range.'); const [x] = l.splice(i, 1); listPut(this, l); return x; }
    appendItem(v) { need(1, arguments, "appendItem"); const x = entry(this, v); listPut(this, [...listNow(this), x]); return x; }
  } })[name];
  const listNow = o => {
    const s = svgOf(o);
    if (s.animated) {
      K.motionCheck();
      const sample = svgSamples.get(s.n)?.props.get(s.attr);
      if (sample) {
        if (s.t !== sample) {
          s.t = sample;
          s.items = make.sample ? make.sample(sample) : sample.list.map(([v,u]) => {
            const scale = unitSize(s.n,u,s.way);
            return lengthPart(scale ? [v/scale,u] : [v,''], s.n,s.way,readonlyPart);
          });
        }
        return s.items;
      }
    }
    const t = $.attr(s.n, s.attr) || '';
    if (s.t !== t) { s.t = t; s.items = make.read(t, s); }
    return s.items;
  };
  const listPut = (o, l) => {
    const s = svgOf(o);
    if (s.animated) readonlyPart();
    s.items = l;
    s.t = l.map(make.text).join(s.attr === 'systemLanguage' ? ',' : make.sep || ' ');
    if (!l.length && Item === String) s.n.removeAttribute(s.attr);
    else s.n.setAttribute(s.attr, s.t);
  };
  const entry = (o, v) => {
    if (Item === String) return str(v);
    if (!(v instanceof Item)) throw new TypeError(`parameter 1 is not of type '${Item.name}'.`);
    return make.adopt(v, () => listPut(o, listNow(o)), svgOf(o));
  };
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
const numberPart = (v,save) => newPart(SVGNumber, {get:() => v, put:x => { if (save === readonlyPart) readonlyPart(); v = x; save(); }});
const numberMake = {
  text:x => String(x.value),
  read:(t,s) => words(t).map(w => numberPart(parseFloat(w) || 0,s.animated ? readonlyPart : () => s.save())),
  sample:v => v.numbers.map(x => numberPart(x,readonlyPart)),
  adopt:(x,save) => numberPart(x.value,save)
};
const lengthPart = (v, n, way, save) => newPart(SVGLength, { n, way, get: () => v, put: x => { if (save === readonlyPart) readonlyPart(); v = x; save(); } });
const lengthMake = { text: x => x.valueAsString, read: (t, s) => words(t).map(w => { const m = LENGTH.exec(w); return lengthPart(m ? [+m[1], m[2] || ''] : [0, ''], s.n, s.way, s.animated ? readonlyPart : () => s.save()); }), adopt: (x, save, s) => lengthPart(svgOf(x).get(), s.n, s.way, save) };
const pointPart = (x, y, save) => { const p = new DOMPoint(x, y), s = p[SHAPE]; for (const k of ['x', 'y']) { let v = s[k]; Object.defineProperty(s, k, { get: () => v, set: w => { if (save === readonlyPart) readonlyPart(); v = w; save(); }, enumerable: true, configurable: true }); } return p; };
const pointItems = (l,save) => {
  const out = [];
  for (let i=0; i+1<l.length; i+=2) {
    if (Number.isNaN(l[i]) || Number.isNaN(l[i+1])) break;
    out.push(pointPart(l[i],l[i+1],save));
  }
  return out;
};
const pointMake = {
  sep:' ', text:p => `${p.x} ${p.y}`,
  read:(t,s) => pointItems(words(t.replace(/(\d)-/g, '$1 -')).map(Number),s.animated ? readonlyPart : () => s.save()),
  sample:v => pointItems(v.points,readonlyPart),
  adopt:(p,save) => pointPart(p.x,p.y,save)
};
const animatedList = l => {
  l[SVGP].animated = true;
  l[SVGP].save = readonlyPart;
  return l;
};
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
  constructor() { illegal(); }
  get type() { return TRANSFORMS.indexOf(svgOf(this).v[0]); }
  get angle() { const [k, a] = svgOf(this).v; return k === 'rotate' || k === 'skewX' || k === 'skewY' ? a[0] : 0; }
  get matrix() { const s = svgOf(this), m = transformMatrix(s.v), self = this; return cached(this, 'm' + JSON.stringify(s.v), () => { const cells = m[Object.getOwnPropertySymbols(m)[0]]; return m; }); }
  setMatrix(m = {}) { m = DOMMatrixReadOnly.fromMatrix(m); this._put(['matrix', [m.a, m.b, m.c, m.d, m.e, m.f]]); }
  setTranslate(x, y) { this._put(['translate', [svg_finite(x, 'tx'), svg_finite(y, 'ty')]]); }
  setScale(x, y) { this._put(['scale', [svg_finite(x, 'sx'), svg_finite(y, 'sy')]]); }
  setRotate(a, x, y) {
    a = svg_finite(a, 'angle'); x = svg_finite(x, 'cx'); y = svg_finite(y, 'cy');
    this._put(['rotate', x || y ? [a, x, y] : [a]]);
  }
  setSkewX(a) { this._put(['skewX', [svg_finite(a, 'angle')]]); }
  setSkewY(a) { this._put(['skewY', [svg_finite(a, 'angle')]]); }
}
hide(SVGTransform.prototype, '_put', function (v) { const s = svgOf(this); if (s.save === readonlyPart) readonlyPart(); s.v = v; s.save(); });
constants(SVGTransform, ['SVG_TRANSFORM_UNKNOWN', 'SVG_TRANSFORM_MATRIX', 'SVG_TRANSFORM_TRANSLATE', 'SVG_TRANSFORM_SCALE', 'SVG_TRANSFORM_ROTATE', 'SVG_TRANSFORM_SKEWX', 'SVG_TRANSFORM_SKEWY']);
svgPart(SVGTransform, 'SVGTransform');
Object.defineProperty(SVGTransform.prototype, 'matrix', { configurable: true, enumerable: true, get() { const s = svgOf(this), v = JSON.stringify(s.v); if (s.mv !== v) { s.mv = v; s.m = transformMatrix(s.v); } return s.m; } });
const transformPart = (v, save) => newPart(SVGTransform, { v, save });
const transformMake = {
  text:x => { const [k,a] = svgOf(x).v; return `${k}(${a.join(' ')})`; },
  read:(t,s) => readTransform(t).map(v => transformPart(v,s.animated ? readonlyPart : () => s.save())),
  sample:v => v.transforms.map(t => transformPart(t,readonlyPart)),
  adopt:(x,save) => transformPart(svgOf(x).v,save)
};
const transformList = listMaker('SVGTransformList', SVGTransform, transformMake);
G.SVGTransformList.prototype.createSVGTransformFromMatrix = { createSVGTransformFromMatrix(m = {}) { svgOf(this); const t = transformPart(['matrix', [1, 0, 0, 1, 0, 0]], () => {}); t.setMatrix(m); return t; } }.createSVGTransformFromMatrix;
G.SVGTransformList.prototype.consolidate = { consolidate() { const l = [...this]; if (!l.length) return null; const m = l.reduce((x, t) => x.multiply(t.matrix), new DOMMatrix()); return this.initialize(this.createSVGTransformFromMatrix(m)); } }.consolidate;

// -------------------------------------------------------- animated values
const animated = (name, settable, get) => svgPart(({ [name]: class {
  constructor() { illegal(); }
  get baseVal() { return svgOf(this).get(); }
  get animVal() { const s = svgOf(this); return s.anim || s.get(); }
} })[name], name);
const animatedSettable = name => svgPart(({ [name]: class {
  constructor() { illegal(); }
  get baseVal() { return svgOf(this).get(); } set baseVal(v) { svgOf(this).put(v); }
  get animVal() { const s = svgOf(this); return s.animated ? s.animated() : s.get(); }
} })[name], name);
const SVGAnimatedLength = animated('SVGAnimatedLength'), SVGAnimatedLengthList = animated('SVGAnimatedLengthList'), SVGAnimatedNumberList = animated('SVGAnimatedNumberList'), SVGAnimatedTransformList = animated('SVGAnimatedTransformList'), SVGAnimatedRect = animated('SVGAnimatedRect'), SVGAnimatedPreserveAspectRatio = animated('SVGAnimatedPreserveAspectRatio'), SVGAnimatedAngle = animated('SVGAnimatedAngle');
const SVGAnimatedString = animatedSettable('SVGAnimatedString'), SVGAnimatedNumber = animatedSettable('SVGAnimatedNumber'), SVGAnimatedInteger = animatedSettable('SVGAnimatedInteger'), SVGAnimatedBoolean = animatedSettable('SVGAnimatedBoolean'), SVGAnimatedEnumeration = animatedSettable('SVGAnimatedEnumeration');
const lazily = (C, prop, make) => Object.defineProperty(C.prototype, prop, { configurable: true, enumerable: true, get() { if (!$.isNode(this)) throw new TypeError('Illegal invocation'); return cached(this, 'svg ' + prop, () => make(this)); } });
// Read the same defaults in the sampler and in baseVal. Sampling must
// never run a page-defined property getter on the target.
const svgLengthTypes = new Map(), svgElementTypes = new Map();
// Lengths: name, or name=what it is without, with :x or :y for what % are of.
const svgLengths = (C, t) => { for (const w of t.split(' ')) {
  const [, name, way, dflt] = /^(\w+)(?::(\w))?(?:=(.+))?$/.exec(w), base = LENGTH.exec(dflt || '0');
  // Invalid dimensions retain the written attribute, but the live
  // length falls back to this element's default (100% for <svg>).
  const nonnegative = /^(?:width|height|markerWidth|markerHeight|textLength|r|rx|ry|fr)$/.test(name);
  const read = n => {
    const value = LENGTH.exec($.attr(n, name) || '');
    const m = value && !(nonnegative && +value[1] < 0) && svgLengthUnit(lc(value[2] || '')) ? value : base;
    return [+m[1], lc(m[2] || '')];
  };
  if (!svgLengthTypes.has(C)) svgLengthTypes.set(C, new Map());
  svgLengthTypes.get(C).set(name, {read,way});
  lazily(C, name, n => {
    const lengthBase = { n, way, get: () => read(n), put: ([v,u]) => n.setAttribute(name, svgNumberText(v) + (u || '')) };
    const l = newPart(SVGLength, lengthBase);
    const anim = newPart(SVGLength, { n, way, put: readonlyPart, get: () => {
      if (svgTracks.size || svgSamples.size) K.motionCheck();
      const sample = svgSamples.get(n)?.props.get(name);
      if (!sample) return lengthBase.get();
      const [v,u] = sample, scale = unitSize(n,u,way);
      return scale ? [v / scale,u] : [v,''];
    } });
    return newPart(SVGAnimatedLength, { anim, get: () => l });
  });
} };
const svgNumbers = (C, t, K1 = SVGAnimatedNumber) => { for (const w of t.split(' ')) { const [name, dflt] = w.split('='); lazily(C, name, n => newPart(K1, { get: () => { const v = parseFloat($.attr(n, name)); return Number.isNaN(v) ? +(dflt || 0) : K1 === SVGAnimatedInteger ? Math.trunc(v) : Math.fround(v); }, put: v => n.setAttribute(name, K1 === SVGAnimatedInteger ? toLong(v) : svg_finite(v, name)) })); } };
const svgEnums = (C, name, values, dflt) => lazily(C, name, n => newPart(SVGAnimatedEnumeration, { get: () => { const i = values.indexOf($.attr(n, name)); return i < 0 ? dflt : i + 1; }, put: v => { v = toUShort(v); if (v < 1 || v > values.length) throw new TypeError(`The enumeration value provided is ${v}.`); n.setAttribute(name, values[v - 1]); } }));
const svgStrings = (C, t) => { for (const name of t.split(' ')) lazily(C, name, n => newPart(SVGAnimatedString, { get: () => $.attr(n, name) || (name === 'href' ? $.attr(n, 'xlink:href') : '') || '', put: v => { const to = name === 'href' && $.attr(n, 'href') === null && $.attr(n, 'xlink:href') !== null ? 'xlink:href' : name; if (name === 'href' && $.name(n) === 'script') setStringAttribute(n, to, trustedString('TrustedScriptURL', v, 'SVGScriptElement href')); else n.setAttribute(to, v); } })); };
const toUShort = v => toULong(v) & 0xffff;
class SVGPreserveAspectRatio {
  constructor() { illegal(); }
  get align() { const t = svgOf(this).get(); return t[0]; } set align(v) { const s = svgOf(this); s.put([toUShort(v), s.get()[1]]); }
  get meetOrSlice() { return svgOf(this).get()[1]; } set meetOrSlice(v) { const s = svgOf(this); s.put([s.get()[0], toUShort(v)]); }
}
const ALIGNS = ['', 'none', 'xMinYMin', 'xMidYMin', 'xMaxYMin', 'xMinYMid', 'xMidYMid', 'xMaxYMid', 'xMinYMax', 'xMidYMax', 'xMaxYMax'];
constants(SVGPreserveAspectRatio, ['UNKNOWN', 'NONE', ...ALIGNS.slice(2).map(s => s.toUpperCase())].map(s => 'SVG_PRESERVEASPECTRATIO_' + s));
constants(SVGPreserveAspectRatio, ['SVG_MEETORSLICE_UNKNOWN', 'SVG_MEETORSLICE_MEET', 'SVG_MEETORSLICE_SLICE']);
svgPart(SVGPreserveAspectRatio, 'SVGPreserveAspectRatio');
const baseViewBox = n => { const t = $.attr(n, 'viewBox'); if (t === null) return null; const l = words(t).map(Number); return l.length === 4 && !l.some(Number.isNaN) && l[2] >= 0 && l[3] >= 0 ? l : null; };
const viewBoxOf = n => svgSamples.get(n)?.props.get('viewBox')?.numbers || baseViewBox(n);
const viewBoxRect = (n,animated) => {
  const r = new DOMRect();
  ['x','y','width','height'].forEach((k,i) => Object.defineProperty(r[SHAPE], k, {
    enumerable:true, configurable:true,
    get() {
      if (animated && (svgTracks.size || svgSamples.size)) K.motionCheck();
      return (animated ? viewBoxOf(n) : baseViewBox(n))?.[i] ?? 0;
    },
    set(v) {
      if (animated) readonlyPart();
      const l = baseViewBox(n) || [0,0,0,0];
      l[i] = v;
      n.setAttribute('viewBox',l.join(' '));
    }
  }));
  return r;
};
const fitsBox = C => {
  lazily(C, 'viewBox', n => {
    const base = viewBoxRect(n,false);
    return newPart(SVGAnimatedRect,{get:() => base, anim:viewBoxRect(n,true)});
  });
  aspect(C);
};
const aspect = C => lazily(C, 'preserveAspectRatio', n => { const p = newPart(SVGPreserveAspectRatio, { get: () => { const m = /^\s*(none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max))(?:\s+(meet|slice))?\s*$/.exec($.attr(n, 'preserveAspectRatio') || ''); return m ? [ALIGNS.indexOf(m[1]), m[2] === 'slice' ? 2 : 1] : [6, 1]; }, put: ([a, m]) => n.setAttribute('preserveAspectRatio', ALIGNS[a] + (m === 2 ? ' slice' : ' meet')) }); return newPart(SVGAnimatedPreserveAspectRatio, { get: () => p }); });

// --------------------------------------------------------------- elements
const svgEl = (name, tags, Base = SVGElement, members) => {
  const cls = ({ [name]: class extends Base {} })[name];
  if (members) Object.defineProperties(cls.prototype, Object.getOwnPropertyDescriptors(members));
  tag(cls, name);
  for (const t of tags.split(' ').filter(Boolean)) {
    $.proto('svg ' + t, cls.prototype);
    svgElementTypes.set(lc(t), cls);
  }
  return cls;
};
// An element's own transform.
const ownTransform = n => {
  const css = $.style(n, 'transform');
  const base = css && css !== 'none' ? new DOMMatrix(css) :
    readTransform($.attr(n, 'transform') || '').reduce((m,t) => m.multiply(transformMatrix(t)), new DOMMatrix());
  const motion = svgSamples.get(n)?.props.get('motion');
  return motion ? new DOMMatrix(motion).multiply(base) : base;
};
const isViewport = n => $.ns(n) === 1 && $.name(n) === 'svg';
// From the inside of an svg element to its own box.
const viewportMatrix = n => {
  const outer = !isInnerViewport(n), m = outer ? new DOMMatrix() : ownTransform(n), [w, h] = ownViewport(n);
  if (!outer) m.translateSelf(n.x.baseVal.value, n.y.baseVal.value);
  else {
    const {translate, scale} = svgClock(n);
    m.translateSelf(translate.x, translate.y).scaleSelf(scale, scale);
  }
  const v = viewBoxOf(n);
  if (!v || !v[2] || !v[3]) return m;
  const p = n.preserveAspectRatio.baseVal, sx = w / v[2], sy = h / v[3];
  if (p.align === 1) return m.scaleSelf(sx, sy).translateSelf(-v[0], -v[1]);
  const s = p.meetOrSlice === 2 ? Math.max(sx, sy) : Math.min(sx, sy), a = p.align - 2;
  return m.translateSelf((w - v[2] * s) * (a % 3) / 2, (h - v[3] * s) * Math.floor(a / 3) / 2).scaleSelf(s, s).translateSelf(-v[0], -v[1]);
};
const isInnerViewport = n => { const p = $.parent(n); return !!p && $.kind(p) === 1 && $.ns(p) === 1 && $.name(p) !== 'foreignObject'; };
const matrixTo = (n, all) => {
  if (svgTracks.size || svgSamples.size) K.motionCheck();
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
  getBBox() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); if (svgTracks.size || svgSamples.size) K.motionCheck(); const r = $.svgInfo(this, 0); return new DOMRect(r[0], r[1], r[2], r[3]); },
  getCTM() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); const [m, svg] = matrixTo(this, false); return svg ? m : null; },
  getScreenCTM() {
    if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation');
    if (svgTracks.size || svgSamples.size) K.motionCheck();
    const screen = $.svgInfo(this, 10);
    if (screen) return new DOMMatrix(screen);
    const [m, svg] = matrixTo(this, true);
    if (!svg) return null;
    const r = $.rect(svg), b = $.metrics(svg);
    return new DOMMatrix().translateSelf(
      r[0] + (b[3] || 0) + (parseFloat($.style(svg, 'padding-left')) || 0),
      r[1] + (b[2] || 0) + (parseFloat($.style(svg, 'padding-top')) || 0)).multiply(m);
  },
});
const animatedTransforms = (n,k) => {
  const base = transformList(n,k), anim = animatedList(transformList(n,k));
  return newPart(SVGAnimatedTransformList, {get:() => base, anim});
};
lazily(G.SVGGraphicsElement, 'transform', n => animatedTransforms(n,'transform'));
svgEl('SVGGeometryElement', '', G.SVGGraphicsElement, {
  getTotalLength() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); const l = $.svgInfo(this, 1); if (l === null) fail('InvalidStateError', "Failed to execute 'getTotalLength' on 'SVGGeometryElement': This element is non-rendered element."); return Math.fround(l); },
  getPointAtLength(d) { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); need(1, arguments, "'getPointAtLength' on 'SVGGeometryElement'"); const p = $.svgInfo(this, 2, svg_finite(d, 'getPointAtLength')); return new DOMPoint(Math.fround(p[0]), Math.fround(p[1])); },
  isPointInFill(p = {}) { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); return $.svgInfo(this, 3, +p.x || 0, +p.y || 0); },
  isPointInStroke(p = {}) { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); return $.svgInfo(this, 4, +p.x || 0, +p.y || 0); },
});
svgNumbers(G.SVGGeometryElement, 'pathLength');
const GEO = G.SVGGeometryElement, GRA = G.SVGGraphicsElement;
const svgReceiver = (n, tags) => {
  if (!$.isNode(n) || $.ns(n) !== 1 || !tags.includes($.name(n))) throw new TypeError('Illegal invocation');
};
const svgRoot = n => svgReceiver(n, ['svg']);
const svgClock = n => {
  svgRoot(n);
  return cached(n, 'svg clock', () => {
    const c = { origin: 0, paused: null, scale: 1, translate: new DOMPoint(), queue: [], active: new Set(), timer: null };
    // Keep the live DOMPoint, including writes through its prototype setters.
    const point = c.translate[SHAPE];
    for (const axis of ['x','y']) {
      let value = 0;
      Object.defineProperty(point, axis, {enumerable:true, get() { return value; }, set(v) { value = v; syncViewport(n, c); }});
    }
    return c;
  });
};
const syncViewport = (n, c) => $.svgInfo(n, 9, c.translate.x, c.translate.y, c.scale);
// Timelines start at load. A pause or seek in an inline script sets
// the initial position without counting time spent waiting for resources.
const svgElapsed = () => K.loaded ? Math.max(0, motionNow() - (K.svgEpoch || 0))/1000 : 0;
const svgTime = clock => clock.paused ?? svgElapsed() - clock.origin;
// Convert the query rectangle from the viewport's user coordinates to
// the same client coordinates as the graphics elements' bounding boxes.
const svgRegion = (root, rect) => {
  svgRoot(root);
  if (!(rect instanceof DOMRect)) throw new TypeError('Expected SVGRect');
  const matrix = root.getScreenCTM();
  const corners = [rect.left, rect.right].flatMap(x => [rect.top, rect.bottom].map(y => matrix.transformPoint({x, y})));
  const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
};
const svgIntersects = (el, region, inside) => {
  if (!$.isNode(el) || $.ns(el) !== 1) throw new TypeError('Expected SVGElement');
  if (!(el instanceof GRA) || $.style(el, 'pointer-events') === 'none') return false;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  return inside ? r.left >= region.left && r.right <= region.right && r.top >= region.top && r.bottom <= region.bottom
    : r.right > region.left && r.left < region.right && r.bottom > region.top && r.top < region.bottom;
};
const svgRegionList = (root, rect, ref, inside) => {
  const region = svgRegion(root, rect);
  if (ref != null && (!$.isNode(ref) || $.ns(ref) !== 1)) throw new TypeError('Expected SVGElement');
  if (ref && !root.contains(ref) && !ref.contains(root)) return nodeList([]);
  const scope = ref && root.contains(ref) ? ref : root;
  return nodeList(Array.from(scope.querySelectorAll('path,rect,circle,ellipse,line,polygon,polyline,text,image,use,foreignObject'))
    .filter(el => $.ns(el) === 1 && svgIntersects(el, region, inside)));
};
svgEl('SVGSVGElement', 'svg', GRA, {
  get currentScale() { return isInnerViewport(this) ? 1 : svgClock(this).scale; },
  set currentScale(v) { const scale = svg_finite(v, 'currentScale'); if (!isInnerViewport(this)) { const c = svgClock(this); c.scale = scale; syncViewport(this, c); } },
  get currentTranslate() { return svgClock(this).translate; },
  suspendRedraw(ms) { svgRoot(this); need(1, arguments, 'suspendRedraw'); toULong(ms); return 1; },
  unsuspendRedraw(handle) { svgRoot(this); need(1, arguments, 'unsuspendRedraw'); toULong(handle); },
  unsuspendRedrawAll() { svgRoot(this); },
  forceRedraw() { svgRoot(this); },
  pauseAnimations() { const c = svgClock(this); c.paused = svgTime(c); svgSchedule(c); },
  unpauseAnimations() {
    const c = svgClock(this);
    if (c.paused !== null) { c.origin = svgElapsed() - c.paused; c.paused = null; svgSchedule(c); }
  },
  animationsPaused() { return svgClock(this).paused !== null; },
  getCurrentTime() { return svgTime(svgClock(this)); },
  setCurrentTime(seconds) {
    const c = svgClock(this), value = Math.max(0, svg_finite(seconds, 'seconds'));
    if (c.paused === null) c.origin = svgElapsed() - value;
    else c.paused = value;
    svgSchedule(c);
  },
  deselectAll() { svgRoot(this); this.ownerDocument.getSelection()?.removeAllRanges(); },
  getElementById(id) { svgRoot(this); need(1, arguments, 'getElementById'); id = str(id); return id ? $.query(this, '#' + CSS.escape(id), false) : null; },
  getIntersectionList(rect, ref) { need(2, arguments, 'getIntersectionList'); return svgRegionList(this, rect, ref, false); },
  getEnclosureList(rect, ref) { need(2, arguments, 'getEnclosureList'); return svgRegionList(this, rect, ref, true); },
  checkIntersection(el, rect) { return svgIntersects(el, svgRegion(this, rect), false); },
  checkEnclosure(el, rect) { return svgIntersects(el, svgRegion(this, rect), true); },
  createSVGNumber() { svgRoot(this); return numberPart(0, () => {}); },
  createSVGLength() { svgRoot(this); return ownLength(null); },
  createSVGAngle() { svgRoot(this); let a = angleValue(0); return newPart(SVGAngle, { get: () => a, put: v => { a = v; } }); },
  createSVGPoint() { svgRoot(this); return new DOMPoint(); },
  createSVGMatrix() { svgRoot(this); return new DOMMatrix(); },
  createSVGRect() { svgRoot(this); return new DOMRect(); },
  createSVGTransform() { svgRoot(this); return transformPart(['matrix', [1, 0, 0, 1, 0, 0]], () => {}); },
  createSVGTransformFromMatrix(m = {}) { svgRoot(this); const t = this.createSVGTransform(); t.setMatrix(m); return t; },
});
svgLengths(G.SVGSVGElement, 'x:x y:y width:x=100% height:y=100%'); fitsBox(G.SVGSVGElement);
svgEl('SVGGElement', 'g', GRA); svgEl('SVGDefsElement', 'defs', GRA); svgEl('SVGSwitchElement', 'switch', GRA); svgEl('SVGDescElement', 'desc'); svgEl('SVGTitleElement', 'title'); svgEl('SVGMetadataElement', 'metadata');
svgEl('SVGSymbolElement', 'symbol', GRA); fitsBox(G.SVGSymbolElement);
svgEl('SVGUseElement', 'use', GRA); svgLengths(G.SVGUseElement, 'x:x y:y width:x height:y'); svgStrings(G.SVGUseElement, 'href');
svgEl('SVGImageElement', 'image', GRA, { decode() { return Promise.resolve(); } }); svgLengths(G.SVGImageElement, 'x:x y:y width:x height:y'); svgStrings(G.SVGImageElement, 'href'); aspect(G.SVGImageElement);
svgEl('SVGPathElement', 'path', GEO);
svgEl('SVGRectElement', 'rect', GEO); svgLengths(G.SVGRectElement, 'x:x y:y width:x height:y rx:x ry:y');
svgEl('SVGCircleElement', 'circle', GEO); svgLengths(G.SVGCircleElement, 'cx:x cy:y r');
svgEl('SVGEllipseElement', 'ellipse', GEO); svgLengths(G.SVGEllipseElement, 'cx:x cy:y rx:x ry:y');
svgEl('SVGLineElement', 'line', GEO); svgLengths(G.SVGLineElement, 'x1:x y1:y x2:x y2:y');
for (const [c, t] of [['SVGPolylineElement', 'polyline'], ['SVGPolygonElement', 'polygon']]) {
  svgEl(c, t, GEO);
  lazily(G[c], 'points', n => pointList(n,'points'));
  lazily(G[c], 'animatedPoints', n => animatedList(pointList(n,'points')));
}
// The letters of a text: [x, y, how far it takes the text, how it's turned, up, down, units].
const lettersOf = n => { svgReceiver(n, ['text', 'textPath', 'tspan']); const a = $.svgInfo(n, 5) || [], out = []; for (let i = 0; i < a.length; i += 7) { const l = a.slice(i, i + 7); for (let k = 0; k < l[6]; k++) out.push(l); } return out; };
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
  selectSubString(start, count) {
    need(2, arguments, 'selectSubString');
    start = toULong(start); count = toULong(count);
    const length = lettersOf(this).length;
    if (start >= length) fail('IndexSizeError', 'Character index out of range');
    const doc = this.ownerDocument, selection = doc.getSelection();
    if (!selection) return;
    const walker = doc.createTreeWalker(this, 4);
    let at = 0, first = null, offset = 0;
    const end = Math.min(start + count, length);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!first && start < at + n.length) { first = n; offset = start - at; }
      if (first && end <= at + n.length) { selection.setBaseAndExtent(first, offset, n, end - at); return; }
      at += n.length;
    }
  },
});
svgLengths(G.SVGTextContentElement, 'textLength:x'); svgEnums(G.SVGTextContentElement, 'lengthAdjust', ['spacing', 'spacingAndGlyphs'], 1);
constants(G.SVGTextContentElement, ['LENGTHADJUST_UNKNOWN', 'LENGTHADJUST_SPACING', 'LENGTHADJUST_SPACINGANDGLYPHS']);
svgEl('SVGTextPositioningElement', '', G.SVGTextContentElement);
for (const [k, w] of [['x', 'x'], ['y', 'y'], ['dx', 'x'], ['dy', 'y']]) lazily(G.SVGTextPositioningElement, k, n => {
  const l = lengthList(n, k, w), anim = animatedList(lengthList(n, k, w));
  return newPart(SVGAnimatedLengthList, { get: () => l, anim });
});
lazily(G.SVGTextPositioningElement, 'rotate', n => { const l = numberList(n, 'rotate'); return newPart(SVGAnimatedNumberList, { get: () => l }); });
svgEl('SVGTextElement', 'text', G.SVGTextPositioningElement); svgEl('SVGTSpanElement', 'tspan', G.SVGTextPositioningElement);
svgEl('SVGTextPathElement', 'textPath', G.SVGTextContentElement); svgLengths(G.SVGTextPathElement, 'startOffset:x'); svgStrings(G.SVGTextPathElement, 'href');
for (const [name, values, initial] of [
  ['method', ['align', 'stretch'], 1], ['spacing', ['auto', 'exact'], 2], ['side', ['left', 'right'], 1],
]) {
  svgEnums(G.SVGTextPathElement, name, values, initial);
  constants(G.SVGTextPathElement, ['unknown', ...values].map(v => 'TEXTPATH_' + name.toUpperCase() + 'TYPE_' + v.toUpperCase()));
}
svgEl('SVGAElement', 'a', GRA); svgStrings(G.SVGAElement, 'href target'); tokens(G.SVGAElement, 'relList', 'rel', ['noreferrer', 'noopener', 'opener']); reflect(G.SVGAElement, 'download ping rel hreflang type referrerPolicy');
svgEl('SVGForeignObjectElement', 'foreignObject', GRA); svgLengths(G.SVGForeignObjectElement, 'x:x y:y width:x height:y');
svgEl('SVGClipPathElement', 'clipPath', GRA); svgEnums(G.SVGClipPathElement, 'clipPathUnits', ['userSpaceOnUse', 'objectBoundingBox'], 1);
svgEl('SVGMaskElement', 'mask'); svgLengths(G.SVGMaskElement, 'x:x=-10% y:y=-10% width:x=120% height:y=120%'); svgEnums(G.SVGMaskElement, 'maskUnits', ['userSpaceOnUse', 'objectBoundingBox'], 2); svgEnums(G.SVGMaskElement, 'maskContentUnits', ['userSpaceOnUse', 'objectBoundingBox'], 1);
svgEl('SVGMarkerElement', 'marker', SVGElement, {
  setOrientToAuto() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); this.setAttribute('orient', 'auto'); },
  setOrientToAngle(a) { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); if (!(a instanceof SVGAngle)) throw new TypeError("parameter 1 is not of type 'SVGAngle'."); this.setAttribute('orient', a.valueAsString); },
});
reflect(G.SVGMarkerElement, 'orient');
svgLengths(G.SVGMarkerElement, 'refX:x refY:y markerWidth:x=3 markerHeight:y=3');
svgEnums(G.SVGMarkerElement, 'markerUnits', ['userSpaceOnUse', 'strokeWidth'], 2);
constants(G.SVGMarkerElement, ['SVG_MARKERUNITS_UNKNOWN', 'SVG_MARKERUNITS_USERSPACEONUSE', 'SVG_MARKERUNITS_STROKEWIDTH']);
constants(G.SVGMarkerElement, ['SVG_MARKER_ORIENT_UNKNOWN', 'SVG_MARKER_ORIENT_AUTO', 'SVG_MARKER_ORIENT_ANGLE', 'SVG_MARKER_ORIENT_AUTO_START_REVERSE']);
const markerAngle = n => cached(n,'svg marker angle', () => {
  let text, value;
  const get = () => {
    const raw = $.attr(n,'orient');
    if (text !== raw) {
      text = raw;
      value = readAngle((raw || '').trim()) || angleValue(0);
    }
    return value;
  };
  const animated = () => {
    if (svgTracks.size || svgSamples.size) K.motionCheck();
    return svgSamples.get(n)?.props.get('orient') || get();
  };
  const put = a => {
    value = a;
    text = a.type === 1 ? 'auto' : a.type === 3 ? 'auto-start-reverse' : angleText(a);
    n.setAttribute('orient',text);
  };
  return {get, animated, put};
});
lazily(G.SVGMarkerElement, 'orientType', n => {
  const part = markerAngle(n);
  return newPart(SVGAnimatedEnumeration, {
    get: () => part.get().type, animated: () => part.animated().type,
    put: v => {
      v = toUShort(v);
      if (v < 1 || v > 3) throw new TypeError('Invalid marker orientation');
      part.put(angleValue(0,1,v));
    }
  });
});
lazily(G.SVGMarkerElement, 'orientAngle', n => {
  const part = markerAngle(n);
  const base = newPart(SVGAngle, part);
  const anim = newPart(SVGAngle, {get: part.animated, put: readonlyPart});
  return newPart(SVGAnimatedAngle, {get: () => base, anim});
});
fitsBox(G.SVGMarkerElement);
svgEl('SVGPatternElement', 'pattern'); svgLengths(G.SVGPatternElement, 'x:x y:y width:x height:y'); svgStrings(G.SVGPatternElement, 'href'); svgEnums(G.SVGPatternElement, 'patternUnits', ['userSpaceOnUse', 'objectBoundingBox'], 2); svgEnums(G.SVGPatternElement, 'patternContentUnits', ['userSpaceOnUse', 'objectBoundingBox'], 1); fitsBox(G.SVGPatternElement);
lazily(G.SVGPatternElement, 'patternTransform', n => animatedTransforms(n,'patternTransform'));
svgEl('SVGGradientElement', ''); svgStrings(G.SVGGradientElement, 'href'); svgEnums(G.SVGGradientElement, 'gradientUnits', ['userSpaceOnUse', 'objectBoundingBox'], 2); svgEnums(G.SVGGradientElement, 'spreadMethod', ['pad', 'reflect', 'repeat'], 1);
constants(G.SVGGradientElement, ['SVG_SPREADMETHOD_UNKNOWN', 'SVG_SPREADMETHOD_PAD', 'SVG_SPREADMETHOD_REFLECT', 'SVG_SPREADMETHOD_REPEAT']);
lazily(G.SVGGradientElement, 'gradientTransform', n => animatedTransforms(n,'gradientTransform'));
svgEl('SVGLinearGradientElement', 'linearGradient', G.SVGGradientElement); svgLengths(G.SVGLinearGradientElement, 'x1:x=0% y1:y=0% x2:x=100% y2:y=0%');
svgEl('SVGRadialGradientElement', 'radialGradient', G.SVGGradientElement); svgLengths(G.SVGRadialGradientElement, 'cx:x=50% cy:y=50% r=50% fx:x=50% fy:y=50% fr=0%');
svgEl('SVGStopElement', 'stop'); svgNumbers(G.SVGStopElement, 'offset');
svgEl('SVGViewElement', 'view'); fitsBox(G.SVGViewElement);
svgEl('SVGStyleElement', 'style', SVGElement, { get sheet() { return Object.getOwnPropertyDescriptor(G.HTMLStyleElement.prototype, 'sheet').get.call(this); }, get disabled() { svgReceiver(this, ['style']); const s = this.sheet; return s ? s.disabled : false; }, set disabled(v) { svgReceiver(this, ['style']); const s = this.sheet; if (s) s.disabled = !!v; } }); reflect(G.SVGStyleElement, 'type media title');
svgEl('SVGScriptElement', 'script'); reflect(G.SVGScriptElement, 'type'); svgStrings(G.SVGScriptElement, 'href');
svgEl('SVGFilterElement', 'filter'); svgLengths(G.SVGFilterElement, 'x:x=-10% y:y=-10% width:x=120% height:y=120%'); svgStrings(G.SVGFilterElement, 'href'); svgEnums(G.SVGFilterElement, 'filterUnits', ['userSpaceOnUse', 'objectBoundingBox'], 2); svgEnums(G.SVGFilterElement, 'primitiveUnits', ['userSpaceOnUse', 'objectBoundingBox'], 1);
svgEl('SVGComponentTransferFunctionElement', '', SVGElement);
for (const t of ['Blend', 'ColorMatrix', 'ComponentTransfer', 'Composite', 'ConvolveMatrix', 'DiffuseLighting', 'DisplacementMap', 'DistantLight', 'DropShadow', 'Flood', 'GaussianBlur', 'Image', 'Merge', 'MergeNode', 'Morphology', 'Offset', 'PointLight', 'SpecularLighting', 'SpotLight', 'Tile', 'Turbulence']) { const C = svgEl(`SVGFE${t}Element`, 'fe' + t); svgStrings(C, 'in1 result'); svgLengths(C, 'x:x=0% y:y=0% width:x=100% height:y=100%'); }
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
// A single order or kernelUnitLength supplies both axes. Writing one
// component preserves the other in the same underlying attribute.
const convolveTypes = {order:2,kernelUnitLength:2,kernelMatrix:0,divisor:1,bias:1,targetX:1,targetY:1};
const convolveInteger = name => name === 'order' || name === 'targetX' || name === 'targetY';
const convolveBase = (n,name) => {
  const args = svgTupleNumbers($.attr(n,name));
  const size = convolveTypes[name];
  if (args && (!size || args.length === size)) return args;
  if (args?.length === 1 && size === 2) return [args[0],args[0]];
  return name === 'order' ? [3,3] : Array(size).fill(0);
};
for (const [name,size] of Object.entries(convolveTypes)) {
  for (let i=0; i<size; i++) {
    const key = size === 2 ? name + 'XY'[i] : name;
    const integer = convolveInteger(name);
    lazily(G.SVGFEConvolveMatrixElement,key,n => {
      const get = () => (integer ? Math.trunc : Math.fround)(convolveBase(n,name)[i]);
      return newPart(integer ? SVGAnimatedInteger : SVGAnimatedNumber, {
        get, animated() {
          if (svgTracks.size || svgSamples.size) K.motionCheck();
          return svgSamples.get(n)?.props.get(name)?.numbers[i] ?? get();
        },
        put(v) {
          const values = convolveBase(n,name);
          values[i] = integer ? toLong(v) : svg_finite(v,name);
          n.setAttribute(name,values.join(' '));
        }
      });
    });
  }
}
lazily(G.SVGFEConvolveMatrixElement, 'kernelMatrix', n => {
  const l = numberList(n,'kernelMatrix'), anim = animatedList(numberList(n,'kernelMatrix'));
  return newPart(SVGAnimatedNumberList,{get:() => l,anim});
});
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
// Scripted interval changes are relative to the owning SVG's clock.
// Keep a single wake-up per root so pause and seek also affect pending events.
const SVG_TIME = $.symbol('SVG time event');
class TimeEvent extends Event {
  constructor(key = null, type = '') {
    if (key !== SVG_TIME) illegal();
    super(type);
    hide(this, SVG_TIME, { view: G, detail: 0 });
  }
  get view() { return this[SVG_TIME].view; }
  get detail() { return this[SVG_TIME].detail; }
  initTimeEvent(type, view = null, detail = 0) {
    need(1, arguments, 'initTimeEvent');
    const data = this[SVG_TIME];
    if (!data) throw new TypeError('Illegal invocation');
    view = member('view', view, null);
    detail = toLong(detail);
    if (initEvent(this, type, false, false)) { data.view = view; data.detail = detail; }
  }
}
tag(TimeEvent, 'TimeEvent');
const svgSeconds = value => {
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(ms|s|min|h)?$/.exec(value.trim());
  if (match) return +match[1] * ({ms:0.001, s:1, min:60, h:3600}[match[2]] || 1);
  if (/^(?:\d+:)?[0-5]\d:[0-5]\d(?:\.\d+)?$/.test(value)) return value.split(':').reduce((n, field) => 60*n + +field, 0);
  return NaN;
};
// SVG lengths have two observers. The DOM exposes the sampled number in
// its original units. The cascade, hit testing and paint use user units.
// Keep the samples separate from the attributes, including frozen ones.
const svgTracks = new Map(), svgSamples = new Map();
const svgLengthName = /^(?:x|y|dx|dy|cx|cy|r|rx|ry|width|height|startOffset)$/;
const svgRootOf = el => {
  for (let p = $.parent(el); p; p = $.parent(p)) {
    if ($.ns(p) === 1 && $.name(p) === 'svg') return p;
  }
  return null;
};
const svgTimes = text => text.split(';').map(s => svgSeconds(s.trim())).filter(Number.isFinite);
const svgPaintName = /^(?:fill|stroke|color|stop-color|flood-color|opacity|fill-opacity|stroke-opacity|stop-opacity|visibility)$/;
const svgParts = text => text.trim().replace(/;$/, '').split(';').map(s => s.trim());
const svgTrackPlan = el => {
  const motion = $.name(el) === 'animateMotion';
  const name = motion ? 'motion' : $.attr(el, 'attributeName');
  const paint = svgPaintName.test(name);
  const transform = $.name(el) === 'animateTransform' ? ($.attr(el,'type') ?? 'translate') : null;
  if (transform !== null && (!['transform','gradientTransform','patternTransform'].includes(name) ||
      TRANSFORMS.indexOf(transform) < 2)) return null;
  const filter = Object.hasOwn(convolveTypes,name);
  const vector = transform || filter || name === 'points' || name === 'viewBox';
  if (!motion && !vector && !paint && name !== 'class' && name !== 'orient' && name !== 'd' && !svgLengthName.test(name)) return null;
  const type = $.attr(el, 'attributeType');
  if (type && type !== 'XML' && type !== 'CSS' && type !== 'auto') return null;
  const set = $.name(el) === 'set', values = !set && $.attr(el, 'values');
  const from = !set && $.attr(el, 'from'), to = $.attr(el, 'to'), by = $.attr(el, 'by');
  const delta = !set && values === null && to === null;
  const implicit = !set && values === null && from === null;
  const parts = set ? [to] : values !== null ? svgParts(values) : [from ?? (motion ? '0,0' : '0'), delta ? by : to];
  // The interval remains observable even if it supplies no value.
  const hasEffect = motion || parts.every(s => s !== null && (s !== '' || name === 'class' || name === 'd'));
  const mode = $.attr(el, 'calcMode') || (motion ? 'paced' : 'linear');
  if (!['linear','spline','paced','discrete'].includes(mode)) return null;
  const discrete = mode === 'discrete' || name === 'class';
  let times = null, splines = null, keyPoints = null, rotate = 0;
  if (motion) {
    const attr = ($.attr(el,'rotate') || '').trim();
    if (attr === 'auto' || attr === 'auto-reverse') rotate = attr;
    else {
      const angle = readAngle(attr);
      if (angle) rotate = angleDegrees(angle)*Math.PI/180;
    }
    const keys = $.attr(el,'keyPoints');
    if (keys !== null) {
      const raw = svgParts(keys);
      keyPoints = raw.map(Number);
      if (raw.length < 2 || keyPoints.some((v,i) => !raw[i] || !(v >= 0 && v <= 1)) ||
          $.attr(el,'keyTimes') === null) return null;
    }
  }
  if ((mode !== 'paced' || keyPoints) && $.attr(el, 'keyTimes') !== null) {
    const raw = svgParts($.attr(el, 'keyTimes'));
    times = raw.map(Number);
    if ((!motion && times.length !== parts.length) || (keyPoints && times.length !== keyPoints.length) ||
        (motion && !discrete && times.length < 2) || times[0] !== 0 ||
        times.some((v,i) => !raw[i] || !(v >= 0 && v <= 1) || v < times[i-1]) ||
        (!discrete && times.length > 1 && times[times.length-1] !== 1)) return null;
  }
  if (mode === 'spline') {
    splines = svgParts($.attr(el, 'keySplines') || '').map(s => {
      const coords = s.split(/[ ,\t\r\n]+/).map(Number);
      return coords.length === 4 && coords.every(v => v >= 0 && v <= 1) ? bezier(...coords) : null;
    });
    const count = motion ? (times?.length || (parts[1] === null ? 2 : parts.length)) : parts.length;
    if (splines.length !== count - 1 || splines.includes(null)) return null;
  }
  const dur = svgDuration(el);
  const duration = dur > 0 ? dur : Infinity;
  const count = $.attr(el, 'repeatCount'), repeat = $.attr(el, 'repeatDur');
  const limit = svgSeconds(repeat || '');
  const iterations = count === 'indefinite' || (count === null && repeat !== null) ? Infinity : +count > 0 ? +count : 1;
  const span = Math.min(duration * iterations, limit > 0 ? limit : Infinity);
  const sync = [];
  for (const attr of ['begin','end']) {
    for (const token of ($.attr(el,attr) || '').split(';')) {
      const m = /^(.+)\.(begin|end)\s*([+-].+)?$/.exec(token.trim());
      if (!m) continue;
      const offset = svgSeconds((m[3] || '0').replace(/\s/g,''));
      if (Number.isFinite(offset)) sync.push({id:m[1].replace(/\\\./g,'.'), end:m[2] === 'end', stop:attr === 'end', offset});
    }
  }
  // Path data (including a dynamically attached mpath) takes
  // precedence over values/from/to/by. Its endpoint count is dynamic.
  const path = motion && ($.attr(el,'path') !== null || parts[1] === null);
  const vectors = hasEffect && vector ? svgVectors(parts,transform,implicit,delta,name) : null;
  const paths = hasEffect && name === 'd' ? svgPathValues(parts,implicit,delta) : null;
  return { name, paint, transform, filter, vector, vectors, paths, hasEffect, sync, parts, mode, times, splines, discrete, duration, span,
    keyPoints, rotate, values:motion ? svgMotionValues(parts,delta,mode) : null,
    starts: svgTimes($.attr(el, 'begin') ?? '0'), ends: svgTimes($.attr(el, 'end') || ''),
    restart: $.attr(el,'restart'), freeze: $.attr(el, 'fill') === 'freeze',
    delta, underlying: implicit && !delta,
    sum: !set && (implicit && !path ? delta : $.attr(el, 'additive') === 'sum'),
    accumulate: !set && !(implicit && !delta && !path) && $.attr(el, 'accumulate') === 'sum' };
};
const svgAnimationTarget = el => {
  const h = $.attr(el, 'href') ?? $.attr(el, 'xlink:href');
  if (h) return h[0] === '#' && h.length > 1 ? $.query(docOf(el), '#' + CSS.escape(h.slice(1)), false) : null;
  const parent = $.parent(el);
  return parent && $.kind(parent) === 1 ? parent : null;
};
const svgMount = el => {
  const plan = svgTrackPlan(el), root = plan && svgRootOf(el);
  if (!root || !$.connected(el)) { svgTracks.delete(el); return; }
  const prev = svgTracks.get(el);
  svgTracks.set(el, { el, plan, clock:svgClock(root), starts:prev?.starts || [], ends:prev?.ends || [], last:prev?.last });
};
// A decoded SVG is inert. Sample its vector animations on the image
// timeline without dispatching script events into the image document.
const svgImageTracks = (root, image) => {
  for (const el of root.querySelectorAll('animate, set, animateTransform')) {
    if ($.ns(el) !== 1) continue;
    const plan = svgTrackPlan(el);
    if (!plan?.vector || !plan.hasEffect) continue;
    let track = svgTracks.get(el);
    if (!track) {
      const clock = svgClock(root);
      clock.origin = svgElapsed();
      track = {el, plan, clock, starts:[], ends:[], images:new Set(), root};
      svgTracks.set(el,track);
    }
    track.images.add(image);
  }
};
// All lengths in an interval are converted against the current viewport.
// Retain the unit of the nearer endpoint for SVGLength.unitType.
const svgTrackLength = (target, way, text) => {
  const m = LENGTH.exec(text);
  if (m) {
    const u = lc(m[2] || '');
    if (svgLengthUnit(u)) return [+m[1] * unitSize(target, u, way), u];
  } else if (text.startsWith('calc(')) {
    const parsed = CSSV.computing(COMPUTED.contextOf(target, ''), () =>
      CSSV.matchAll(CSSV.compile('<length-percentage>'), CSSV.tokenize(text)));
    const parts = parsed && lengthParts(CSSV.join(parsed));
    if (parts) return [parts[0] + parts[1] * percentOf(target, way) / 100, 'px'];
  }
  return null;
};
const svgSegment = (p, progress, times = p.times, length = p.parts.length) => {
  const last = length - 1;
  if (!last || progress >= 1) return [last, 0];
  const count = p.discrete ? last+1 : last;
  let i = times ? 0 : Math.floor(progress*count);
  if (times) while (i < last && times[i+1] <= progress) i++;
  if (i === last || p.discrete) return [i, 0];
  const part = times ? (progress-times[i])/(times[i+1]-times[i]) : progress*count-i;
  return [i, p.splines ? p.splines[i](part) : part];
};
// Parse the entire tuple. Ignoring bad tokens would shift subsequent
// coordinates and turn an invalid animation into a valid one.
const svgTupleNumbers = text => {
  if (!text || !text.trim()) return null;
  const tokens = text.trim().split(/\s*,\s*|\s+/);
  if (!tokens.every(t => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t) && Number.isFinite(+t))) return null;
  return tokens.map(Number);
};
const svgTransformArgs = (kind,v) => {
  if (!v || !TRANSFORM_ARGS[kind].includes(v.length)) return null;
  if (v.length === 1) {
    if (kind === 'translate') return [v[0],0];
    if (kind === 'scale') return [v[0],v[0]];
    if (kind === 'rotate') return [v[0],0,0];
  }
  return v;
};
const svgVectors = (parts,kind,implicit,delta,name) => {
  const values = parts.map(text => {
    const v = svgTupleNumbers(text);
    if (!v) return null;
    if (kind) return svgTransformArgs(kind,v);
    if (name === 'points') return v.length%2 === 0 ? v : null;
    if (name === 'viewBox') return v.length === 4 ? v : null;
    if (convolveInteger(name) && !v.every(Number.isInteger)) return null;
    const size = convolveTypes[name];
    if (size === 2 && v.length === 1) return [v[0],v[0]];
    return !size || v.length === size ? v : null;
  });
  const last = values[values.length-1];
  if (!last) return null;
  if (implicit) values[0] = last.map(() => 0);
  if (values.some(v => !v || v.length !== last.length)) return null;
  if (delta) values[1] = values[1].map((x,i) => x + values[0][i]);
  return values;
};
const svgVectorSample = (p,target,previous,time) => {
  const kind = p.transform, values = p.vectors;
  const last = values[values.length-1];
  let base, start = values[0];
  if (p.underlying || p.sum) {
    const attr = $.attr(target,p.name) || '';
    if (kind) {
      base = previous?.transforms || readTransform(attr);
      if (p.underlying && base.length === 1 && base[0][0] === kind) start = svgTransformArgs(kind,base[0][1]);
    } else {
      base = previous?.points || previous?.numbers || (p.filter ? convolveBase(target,p.name) : svgTupleNumbers(attr));
      if (base && base.length !== last.length) return null;
      if (p.underlying && base) start = base;
    }
  }
  const [i,f] = svgSegment(p,time.progress);
  const out = (i ? values[i] : start).map((x,j) => {
    if (f) x += (values[i+1][j]-x)*f;
    if (p.accumulate) x += time.iteration*last[j];
    if (!kind && p.sum && base) x += base[j];
    return x;
  });
  if (!out.every(Number.isFinite)) return null;
  if (p.name === 'points') return {points:out};
  if (!kind) {
    if (p.name === 'viewBox' && (out[2] < 0 || out[3] < 0)) return null;
    return {numbers:convolveInteger(p.name) ? out.map(Math.round) : out};
  }
  // Keep the typed list for animVal. Only the renderer needs a matrix.
  const transforms = p.sum ? [...base,[kind,out]] : [[kind,out]];
  const matrix = transforms.reduce((m,t) => m.multiply(transformMatrix(t)),new DOMMatrix()).toString();
  return {transforms, matrix, css:p.name === 'transform' ? matrix : null};
};
// Motion has a separate transform in parent coordinates. The authored
// transform and its computed CSS value stay unchanged during playback.
const svgMotionPoint = text => {
  const v = svgTupleNumbers(text);
  return v?.length === 2 ? v : null;
};
const svgMotionValues = (parts,delta,mode) => {
  const points = parts.map(svgMotionPoint);
  if (points.includes(null)) return null;
  if (delta) {
    points[1][0] += points[0][0];
    points[1][1] += points[0][1];
  }
  let times = null;
  if (mode === 'paced' && points.length > 2) {
    const distances = [0];
    for (let i=1; i<points.length; i++) {
      const [x,y] = points[i-1];
      distances.push(distances[i-1] + Math.hypot(points[i][0]-x,points[i][1]-y));
    }
    const total = distances[distances.length-1];
    if (total) times = distances.map(s => s/total);
  }
  return {points,times};
};
const svgMotionSample = (track, previous, time) => {
  const {el,plan:p} = track;
  let source = null;
  for (let child=$.first(el); child; child=$.next(child)) {
    if ($.kind(child) !== 1 || $.ns(child) !== 1 || $.name(child) !== 'mpath') continue;
    const ref = svgAnimationTarget(child);
    if (ref && $.ns(ref) === 1 && /^(path|circle|ellipse|line|polyline|polygon|rect)$/.test($.name(ref))) {
      source = ref;
      break;
    }
  }
  if (!source && $.attr(el,'path') !== null) source = el;
  let x,y,dx,dy,endX,endY;
  if (source) {
    if (p.discrete && !p.keyPoints) {
      const vertices = $.svgInfo(source,7);
      if (!vertices || p.times && p.times.length !== vertices.length/2) return null;
      const [index] = svgSegment(p,time.progress,p.times,vertices.length/2);
      const i = index*2, j = i || (vertices.length > 2 ? 2 : 0);
      x = vertices[i]; y = vertices[i+1];
      dx = j ? vertices[j]-vertices[j-2] : 0;
      dy = j ? vertices[j+1]-vertices[j-1] : 0;
      endX = vertices[vertices.length-2]; endY = vertices[vertices.length-1];
    } else {
      let fraction = time.progress;
      if (p.keyPoints || p.times || p.splines) {
        const count = p.keyPoints?.length || p.times?.length || 2;
        const [i,f] = svgSegment(p,time.progress,p.times,count);
        if (p.keyPoints) {
          fraction = p.keyPoints[i];
          if (f) fraction += (p.keyPoints[i+1]-fraction)*f;
        } else fraction = (i+f)/(count-1);
      }
      const point = $.svgInfo(source,6,fraction);
      if (!point) return null;
      [x,y,dx,dy,endX,endY] = point;
    }
  } else {
    if (!p.values || p.keyPoints || p.times && p.times.length !== p.parts.length) return null;
    const {points,times} = p.values, last = points.length-1;
    const [i,f] = svgSegment(p,time.progress,times || p.times);
    const start = p.underlying && previous ? [previous[4],previous[5]] : points[0];
    const j = Math.min(i,last-1);
    const left = j > 0 ? points[j] : start, right = points[j+1];
    dx = right[0]-left[0]; dy = right[1]-left[1];
    [x,y] = i ? points[i] : start;
    x += dx*f; y += dy*f;
    [endX,endY] = points[last];
  }
  if (p.accumulate) { x += time.iteration*endX; y += time.iteration*endY; }
  let a = p.rotate;
  if (a === 'auto' || a === 'auto-reverse') {
    a = (dx || dy ? Math.atan2(dy,dx) : 0) + (a === 'auto-reverse' ? Math.PI : 0);
  }
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(a)) return null;
  const c = Math.cos(a), s = Math.sin(a);
  if (previous && p.sum) {
    const [u,v,,,tx,ty] = previous;
    return [u*c-v*s,v*c+u*s,-v*c-u*s,u*c-v*s,tx+u*x-v*y,ty+v*x+u*y];
  }
  return [c,s,-s,c,x,y];
};
const svgPaintValue = (target, name, text) => {
  if (name.endsWith('opacity')) {
    const v = text.endsWith('%') ? Number(text.slice(0,-1))/100 : Number(text);
    return Number.isFinite(v) ? [v] : null;
  }
  const tokens = CSSV.tokenize(text);
  if (tokens.length !== 1) return null;
  if (tokens[0].l === 'currentcolor') return rgba($.style(target,'color'));
  const c = CSSV.computing(COMPUTED.contextOf(target,''), () => CSSV.readColor(tokens[0]));
  return c && !c.text ? CSSV.colorBytes(c) : null;
};
// Use the same absolute command coordinates as CSS path interpolation.
// An empty path is a discrete value. Malformed path data invalidates the effect.
const svgPathMatch = (a,b) => a.length === b.length && a.every(([cmd],i) => cmd === b[i][0]);
const svgPathValues = (parts,implicit,delta) => {
  const values = parts.map((s,i) => {
    if ((!i && implicit) || !s.trim()) return [];
    return CSSP.pathData('path("' + s.replace(/[\n\r\f]/g,' ') + '")',true)?.segments;
  });
  if (values.some(v => !v)) return null;
  if (delta) {
    const [from,by] = values;
    if (!by.length) return null;
    if (implicit) values[0] = by.map(([cmd,args]) => [cmd,args.map(() => 0)]);
    else {
      if (!svgPathMatch(from,by)) return null;
      values[1] = from.map(([cmd,args],i) => [cmd,args.map((x,j) => x + by[i][1][j])]);
    }
  }
  return values;
};
const svgPathSample = (p,target,previous,time) => {
  if (!p.paths) return null;
  let base;
  if (p.underlying || p.sum) {
    base = previous?.segments ?? CSSP.pathData($.computed(target,'d',true) ?? $.computed(target,'d'),true)?.segments ?? [];
  }
  const [i,f] = svgSegment(p,time.progress);
  const a = !i && p.underlying ? base : p.paths[i], b = f ? p.paths[i+1] : a;
  const mix = a !== b && svgPathMatch(a,b);
  const start = mix || f < 0.5 ? a : b;
  const last = p.paths[p.paths.length-1], repeats = p.accumulate && time.iteration;
  if ((p.sum && !svgPathMatch(start,base)) || (repeats && !svgPathMatch(start,last))) return null;
  const segments = start.map(([cmd,args],k) => [cmd,args.map((x,j) => {
    if (mix) x += f*(b[k][1][j]-x);
    if (repeats) x += repeats*last[k][1][j];
    if (p.sum) x += base[k][1][j];
    return cmd === 'A' && (j === 3 || j === 4) ? +(x >= 0.5) : x;
  })]);
  return {segments,css:segments.length ? CSSP.pathValue({segments,fill:'',box:''}) : 'none'};
};
const svgSamplePaint = (p, target, previous, time) => {
  const [i, f] = svgSegment(p,time.progress);
  if (p.name === 'visibility') {
    const value = p.parts[i];
    return /^(visible|hidden|collapse)$/.test(value) ? {css:value} : null;
  }
  const parts = p.parts.map(t => svgPaintValue(target,p.name,t));
  let base;
  if (p.sum || p.underlying) {
    base = previous?.channels || svgPaintValue(target,p.name,$.computed(target,p.name,true) ?? $.style(target,p.name));
    if (!base) return null;
    if (p.underlying) parts[0] = base;
    else if (p.delta && p.parts[0] === '0') parts[0] = base.map(() => 0);
  }
  if (parts.includes(null)) return null;
  if (p.delta) parts[1] = parts[0].map((v,j) => v+parts[1][j]);
  // SVG interpolates the color channels independently. Keep fractional
  // channels through additive composition and round once for CSS.
  const channels = parts[i].map((v,j) => {
    if (f) v += (parts[i+1][j] - v)*f;
    if (p.accumulate) v += time.iteration*parts[parts.length-1][j];
    if (p.sum) v += base[j];
    return v;
  });
  const css = channels.length === 1 ? String(Math.min(1,Math.max(0,channels[0]))) : CSSV.rgbText(...channels);
  return {css, channels};
};
const svgInterpolateAngle = (p, target, previous, time) => {
  const parts = p.parts.map(readAngle);
  if (parts.includes(null)) return null;
  const base = previous || markerAngle(target).get();
  if (p.underlying) parts[0] = base;
  const [i,f] = svgSegment(p,time.progress);
  const left = parts[i], right = parts[i+1];
  if (left.type !== 2 || right && right.type !== 2) {
    if (p.sum || p.delta) return null;
    return f >= 0.5 ? right : left;
  }
  const degrees = parts.map(angleDegrees);
  if (p.delta) degrees[1] += degrees[0];
  let v = degrees[i];
  if (f) v += (degrees[i+1] - v)*f;
  if (p.accumulate) v += time.iteration*degrees[degrees.length-1];
  if (p.sum) v += angleDegrees(base);
  const u = f > 0.5 ? right.u : left.u;
  return angleValue(v / angleScale[u],u);
};
const svgInterpolateLength = (p, target, way, base, progress, iteration, parts = p.parts) => {
  const values = parts.map(s => svgTrackLength(target, way, s));
  if (values.includes(null)) return null;
  if (p.underlying) values[0] = base;
  if (p.delta) values[1][0] += values[0][0];
  const last = values.length - 1;
  let times = p.times;
  if (p.mode === 'paced' && last > 1) {
    const distances = [0];
    for (let i=1; i<=last; i++) distances.push(distances[i-1] + Math.abs(values[i][0] - values[i-1][0]));
    if (distances[last]) times = distances.map(d => d / distances[last]);
  }
  const [i, fraction] = svgSegment(p, progress, times);
  let [value, unit] = values[i];
  if (fraction) {
    value += (values[i+1][0] - value) * fraction;
    if (fraction >= 0.5) unit = values[i+1][1];
  }
  if (p.accumulate) value += values[last][0] * iteration;
  if (p.sum) value += base[0];
  return Number.isFinite(value) ? [value, unit] : null;
};
const svgInterpolateList = (p, target, way, prior, time) => {
  const parts = p.parts.map(words);
  if (p.delta && p.sum && p.parts[0] === '0') parts[0] = parts[1].map(() => '0');
  const list = [];
  const base = prior?.list || words($.attr(target, p.name) || '').map(s => svgTrackLength(target,way,s));
  if (parts.some(row => row.length !== parts[0].length)) {
    // Lists with different arity switch as a whole at the midpoint.
    if (parts.length !== 2 || p.delta) return null;
    const row = parts[time.progress < 0.5 ? 0 : 1];
    if (p.underlying && time.progress < 0.5) return null;
    for (const s of row) list.push(svgTrackLength(target,way,s));
  } else {
    for (let i=0; i<parts[0].length; i++) {
      list.push(svgInterpolateLength(p,target,way,base[i] || [0,''],time.progress,time.iteration,parts.map(row => row[i])));
    }
  }
  return list.includes(null) ? null : {list};
};
const svgTrackEvent = (track, type, detail = 0) => {
  if (track.images) return;
  setTimeout(() => {
    if (svgTracks.get(track.el) !== track) return;
    const event = new TimeEvent(SVG_TIME, type);
    event[SVG_TIME].detail = detail;
    fire(track.el, event);
  }, 0);
};
const svgStopsAt = (start,span,ends) => {
  let end = start+span;
  for (const t of ends) if (t >= start) end = Math.min(end,t);
  return end;
};
// Resolve references against this sample's document and clock. A reference
// can supply a start or a stop, and its own interval may also be dependent.
const svgSyncTimes = () => {
  const sources = new Map(), instances = new Map();
  for (const track of svgTracks.values()) for (const edge of track.plan.sync) {
    const source = svgTracks.get(track.el.ownerDocument.getElementById(edge.id));
    if (!source || source.clock !== track.clock || !$.connected(source.el)) continue;
    if (!sources.has(source)) sources.set(source,[]);
    sources.get(source).push({track,edge});
  }
  if (!sources.size) return instances;
  const times = track => {
    if (!instances.has(track)) instances.set(track,{
      starts:new Set(track.plan.starts.concat(track.starts)), ends:new Set(track.plan.ends.concat(track.ends))
    });
    return instances.get(track);
  };
  const queue = [];
  for (const track of sources.keys()) {
    for (const start of times(track).starts) queue.push({track,start});
  }
  for (let i=0; i<queue.length; i++) {
    const item = queue[i], source = item.track;
    const end = svgStopsAt(item.start,source.plan.span,times(source).ends);
    for (const {track,edge} of sources.get(source)) {
      let t = (edge.end ? end : item.start) + edge.offset;
      if (!Number.isFinite(t)) continue;
      const dest = times(track);
      if (edge.stop) {
        if (dest.ends.has(t)) continue;
        dest.ends.add(t);
        if (sources.has(track)) for (const start of dest.starts) {
          if (start <= t) queue.push({track,start,parent:item});
        }
        continue;
      }
      // A zero-time cycle cannot create another instance. For a positive
      // cycle jump to the last turn at or before now and keep the next
      // boundary. Seeking hours ahead must not replay hours of events.
      if (dest.starts.has(t)) continue;
      let prior = item;
      while (prior && prior.track !== track) prior = prior.parent;
      if (prior) {
        const period = t-prior.start, now = svgTime(track.clock);
        if (!(period > 0) || prior.start > now) continue;
        if (t < now) t += Math.floor((now-t)/period)*period;
        if (dest.starts.has(t)) continue;
      }
      dest.starts.add(t);
      if (sources.has(track)) queue.push({track,start:t,parent:item});
    }
  }
  return instances;
};
// Recompute intervals from instance times on seek, including backward
// seeks. A long jump never needs to replay every intermediate iteration.
const svgTrackTime = (track, now, seeking, sync) => {
  const {plan:p} = track;
  let start = -Infinity, end = -Infinity, next = Infinity;
  const ends = sync ? sync.ends : p.ends.concat(track.ends);
  const starts = sync ? [...sync.starts] : p.starts.concat(track.starts);
  for (const t of starts.sort((a,b) => a-b)) {
    if (t <= start || (p.restart === 'whenNotActive' && t < end)) continue;
    if (t > now) { next = t; break; }
    start = t;
    end = svgStopsAt(t,p.span,ends);
    if (p.restart === 'never') break;
  }
  // Subtracting a fractional start from its end can add an extra
  // iteration to a frozen effect. Use the original span at its end.
  const active = now < end;
  const elapsed = !Number.isFinite(start) ? 0 : !active && end === start + p.span ? p.span : Math.min(now,end)-start;
  const cycles = elapsed / p.duration;
  const iteration = active ? Math.floor(cycles) : Math.max(0, Math.ceil(cycles)-1);
  const last = track.last;
  if (last?.active && (last.start !== start || !active)) svgTrackEvent(track,'endEvent');
  if (active) {
    if (!last?.active || last.start !== start) svgTrackEvent(track,'beginEvent');
    else if (!seeking && iteration > last.iteration) svgTrackEvent(track,'repeatEvent',iteration);
    next = Math.min(next, end, start + (iteration+1)*p.duration);
  } else if (!seeking && last && start > last.now && end > start) {
    // A short interval can fall entirely between two frames.
    svgTrackEvent(track,'beginEvent');
    svgTrackEvent(track,'endEvent');
  }
  track.last = { start, active, iteration, next, now };
  if (!Number.isFinite(start) || !(end > start) || (!active && !p.freeze)) return null;
  return { start, iteration, progress:cycles-iteration };
};
let svgNext = Infinity, svgTimer = null;
const svgSample = seeking => {
  if (!svgTracks.size && !svgSamples.size && svgTimer === null) return;
  const pending = [], samples = new Map(), sync = svgSyncTimes();
  let deadline = Infinity;
  for (const [el,track] of svgTracks) {
    if (track.images) {
      for (const image of track.images) {
        if (!$.connected(image) || image[imageInfo]?.drawing !== track.root) track.images.delete(image);
      }
      if (!track.images.size) { svgTracks.delete(el); continue; }
    } else if (!$.connected(el)) { svgTracks.delete(el); continue; }
    const clock = track.clock, now = svgTime(clock);
    const time = svgTrackTime(track, now, clock === seeking, sync.get(track));
    if (clock.paused === null && K.loaded) deadline = Math.min(deadline, track.last.next + clock.origin + (K.svgEpoch || 0)/1000);
    if (time && track.plan.hasEffect && $.svgInfo(el, 8)) pending.push({ track, time });
  }
  // Later starts have higher priority. Ties follow document order.
  pending.sort((a,b) => a.time.start-b.time.start || (a.track.el.compareDocumentPosition(b.track.el) & 2 ? 1 : -1));
  for (const {track, time} of pending) {
    const target = svgAnimationTarget(track.el), p = track.plan;
    if (!target || $.ns(target) !== 1) continue;
    const tag = $.name(target);
    const props = samples.get(target) || new Map();
    let sample;
    if (p.name === 'motion') sample = svgMotionSample(track,props.get(p.name),time);
    else if (p.name === 'd') {
      if (tag === 'path') sample = svgPathSample(p,target,props.get(p.name),time);
    } else if (p.vector) {
      if (!p.vectors || (p.filter && tag !== 'feConvolveMatrix') ||
          (p.name === 'viewBox' && !['svg','view','symbol','marker','pattern'].includes(tag)) ||
          (p.name === 'points' && tag !== 'polygon' && tag !== 'polyline') ||
          (p.name === 'gradientTransform' && tag !== 'linearGradient' && tag !== 'radialGradient') ||
          (p.name === 'patternTransform' && tag !== 'pattern')) continue;
      sample = svgVectorSample(p,target,props.get(p.name),time);
    } else if (p.name === 'class') {
      const [i] = svgSegment(p,time.progress);
      sample = {className:p.underlying && !i ? $.attr(target,'class') || '' : p.parts[i]};
    } else if (p.name === 'orient') {
      if (tag === 'marker') sample = svgInterpolateAngle(p,target,props.get(p.name),time);
    } else if (p.paint) sample = svgSamplePaint(p,target,props.get(p.name),time);
    else if ((tag === 'text' || tag === 'tspan') && /^d?[xy]$/.test(p.name)) {
      sample = svgInterpolateList(p,target,p.name.slice(-1),props.get(p.name),time);
    } else {
      const base = svgLengthTypes.get(svgElementTypes.get(lc(tag)))?.get(p.name);
      if (!base) continue;
      const [value,unit] = base.read(target);
      const previous = props.get(p.name) || [value * unitSize(target,unit,base.way),unit];
      sample = svgInterpolateLength(p,target,base.way,previous,time.progress,time.iteration);
    }
    if (!sample) continue;
    props.set(p.name,sample);
    samples.set(target,props);
  }
  for (const target of svgSamples.keys()) if (!samples.has(target)) {
    svgSamples.delete(target);
    svgApplySample(target);
  }
  for (const [target,props] of samples) {
    let text = '', lists = null;
    for (const [name,v] of props) {
      if (name === 'orient') continue;
      if (v.css) text += name + ':' + v.css + ';';
      else if (v.numbers) {
        lists ||= [];
        if (name === 'viewBox') lists[9] = v.numbers;
        else (lists[10] ||= []).push(name,v.numbers);
      } else if (name === 'class' || name === 'motion' || name === 'points' || name === 'gradientTransform' || name === 'patternTransform') {
        lists ||= [];
        if (name === 'class') lists[5] = v.className;
        else if (name === 'motion') lists[6] = v;
        else if (name === 'points') lists[7] = v.points;
        else lists[8] = v.matrix;
      } else if (v.list || name === 'startOffset') {
        lists ||= [];
        const index = ['x','y','dx','dy','startOffset'].indexOf(name);
        lists[index] = v.list ? v.list.map(x => x[0]) : [v[0]];
      } else {
        const axis = name === 'r' ? undefined : /^(?:cy|y|ry|height)$/.test(name) ? 'y' : 'x';
        const scale = v[1] === '%' ? unitSize(target,'%',axis) : 0;
        text += name + ':' + (scale ? v[0]/scale + '%' : v[0] + 'px') + ';';
      }
    }
    const old = svgSamples.get(target);
    const positions = lists && JSON.stringify(lists);
    svgSamples.set(target,{ props, text, lists, positions });
    if (old?.text !== text || old?.positions !== positions) svgApplySample(target);
  }
  if (deadline !== svgNext) {
    if (svgTimer !== null) clearTimeout(svgTimer);
    svgNext = deadline;
    svgTimer = deadline === Infinity ? null : setTimeout(() => {
      svgNext = Infinity;
      svgTimer = null;
      K.motion();
    }, Math.min(2147483647, Math.max(1, Math.ceil(deadline*1000 - K.now()))));
  }
};
const svgInterval = el => {
  svgReceiver(el, ['animate', 'animateMotion', 'animateTransform', 'set']);
  const root = el.ownerSVGElement;
  if (!root) fail('InvalidStateError', 'No SVG time container');
  const clock = svgClock(root);
  return {clock, interval:cached(el, 'svg interval', () => ({start:null, end:null}))};
};
const svgDuration = el => svgSeconds($.attr(el, 'dur') || '');
// Script-started properties outside the SVG sampler still use the
// Web Animations interpolator when CSS accepts all endpoints.
const svgEffect = (el, duration) => {
  if ($.name(el) !== 'animate' || !Number.isFinite(duration) || duration <= 0) return null;
  const target = el.targetElement, attr = $.attr(el, 'attributeName');
  if (!target || !attr || !/^[a-z][a-z-]*$/.test(attr)) return null;
  const values = $.attr(el, 'values')?.split(';').map(v => v.trim()) || [$.attr(el, 'from'), $.attr(el, 'to')];
  if (values.length < 2 || values.some(v => !v || !G.CSS.supports(attr, v))) return null;
  const key = attr.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  return target.animate(values.map(v => ({[key]:v})), { duration:duration * 1000, fill:$.attr(el, 'fill') === 'freeze' ? 'forwards' : 'none' });
};
const svgEnqueue = (clock, event) => {
  let i = clock.queue.length;
  while (i && clock.queue[i-1].time > event.time) i--;
  clock.queue.splice(i, 0, event);
};
const svgSchedule = clock => {
  svgSample(clock);
  if (clock.timer !== null) clearTimeout(clock.timer);
  clock.timer = null;
  const now = svgTime(clock);
  while (clock.queue.length && clock.queue[0].time <= now) {
    const {el, time, begin, interval, automatic} = clock.queue.shift();
    if (begin) {
      interval.effect?.cancel();
      interval.start = time;
      interval.end = null;
      const duration = svgDuration(el);
      interval.effect = svgEffect(el, duration);
      if (interval.effect) clock.active.add(interval);
      else clock.active.delete(interval);
      if (duration > 0 && Number.isFinite(duration)) {
        svgEnqueue(clock, {el, interval, time:time + duration, automatic:time});
      }
    } else {
      if (interval.end !== null || automatic !== undefined && automatic !== interval.start) continue;
      interval.end = time;
      clock.active.delete(interval);
      if (interval.effect) {
        if ($.attr(el, 'fill') === 'freeze') {
          interval.effect.pause();
          interval.effect.currentTime = (time - interval.start) * 1000;
        } else interval.effect.cancel();
      }
    }
    // A listener can request another interval. Deliver events as tasks
    // so it cannot make the loop above re-enter itself.
    setTimeout(() => fire(el, new TimeEvent(SVG_TIME, begin ? 'beginEvent' : 'endEvent')), 0);
  }
  for (const {effect, start} of clock.active) {
    if (clock.paused !== null) effect.pause();
    else if (effect.playState === 'paused') effect.play();
    effect.currentTime = (now - start) * 1000;
  }
  if (clock.queue.length && clock.paused === null) {
    const delay = Math.ceil((clock.queue[0].time - now) * 1000);
    clock.timer = setTimeout(() => svgSchedule(clock), Math.min(2147483647, delay));
  }
};
const svgTrigger = (el, begin, offset) => {
  offset = svg_finite(offset, 'offset');
  const {clock, interval} = svgInterval(el);
  const track = svgTracks.get(el);
  if (track) (begin ? track.starts : track.ends).push(svgTime(clock) + offset);
  else svgEnqueue(clock, {el, interval, begin, time:svgTime(clock) + offset});
  svgSchedule(clock);
};
svgEl('SVGAnimationElement', '', SVGElement, {
  get targetElement() {
    return svgAnimationTarget(this);
  },
  getStartTime() {
    const {clock, interval} = svgInterval(this);
    const track = svgTracks.get(this);
    if (track) {
      if (!track.last) svgSample();
      else K.motionCheck();
      const sample = track.last;
      if (sample?.active) return svgFloat(sample.start);
      if (Number.isFinite(sample?.next)) return svgFloat(sample.next);
      fail('InvalidStateError', 'No current interval');
    }
    const start = interval.start ?? clock.queue.find(e => e.el === this && e.begin)?.time ?? svgSeconds($.attr(this, 'begin') ?? '0');
    if (!Number.isFinite(start) || (interval.end !== null && interval.end >= start)) fail('InvalidStateError', 'No current interval');
    return start;
  },
  getCurrentTime() { return svgTime(svgInterval(this).clock); },
  getSimpleDuration() {
    svgReceiver(this, ['animate', 'animateMotion', 'animateTransform', 'set']);
    const seconds = svgDuration(this);
    if (!(seconds > 0) || !Number.isFinite(seconds)) fail('NotSupportedError', 'Indefinite duration');
    return Math.fround(seconds);
  },
  beginElement() { svgTrigger(this, true, 0); },
  beginElementAt(offset) { svgTrigger(this, true, offset); },
  endElement() { svgTrigger(this, false, 0); },
  endElementAt(offset) { svgTrigger(this, false, offset); },
});
for (const [c, t] of [['Animate', 'animate'], ['AnimateMotion', 'animateMotion'], ['AnimateTransform', 'animateTransform'], ['Set', 'set']]) svgEl(`SVG${c}Element`, t, G.SVGAnimationElement);
svgEl('SVGMPathElement', 'mpath'); svgStrings(G.SVGMPathElement, 'href');
Object.defineProperty(SVGElement.prototype, 'viewportElement', { configurable: true, enumerable: true, get() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); for (let p = this.parentElement; p && $.ns(p) === 1; p = p.parentElement) if (isViewport(p)) return p; return null; } });
Object.defineProperty(SVGElement.prototype, 'ownerSVGElement', { configurable: true, enumerable: true, get() { if (!$.isNode(this) || $.ns(this) !== 1) throw new TypeError('Illegal invocation'); return isViewport(this) && !isInnerViewport(this) ? null : this.viewportElement; } });
lazily(SVGElement, 'className', n => newPart(SVGAnimatedString, {
  get: () => $.attr(n,'class') || '', put: v => n.setAttribute('class',v),
  animated() {
    if (svgTracks.size || svgSamples.size) K.motionCheck();
    return svgSamples.get(n)?.props.get('class')?.className ?? this.get();
  }
}));
const stringList = svgList('SVGStringList', String, {
  read: (text, s) => s.attr === 'systemLanguage'
    ? text.split(',').map(part => part.trim()).filter(Boolean)
    : text.trim().split(/[\t\n\r ]+/).filter(Boolean),
  text: value => value,
});
for (const C of [G.SVGGraphicsElement, G.SVGAnimationElement]) {
  for (const attr of ['requiredExtensions', 'systemLanguage']) lazily(C, attr, n => stringList(n, attr));
}
onHandlers(G.SVGAnimationElement.prototype, ['begin', 'end', 'repeat'], {begin:'beginEvent', end:'endEvent', repeat:'repeatEvent'});
class SVGUnitTypes { constructor() { illegal(); } }
constants(SVGUnitTypes, ['SVG_UNIT_TYPE_UNKNOWN', 'SVG_UNIT_TYPE_USERSPACEONUSE', 'SVG_UNIT_TYPE_OBJECTBOUNDINGBOX']);
tag(SVGUnitTypes, 'SVGUnitTypes');
Object.defineProperty(Document.prototype, 'rootElement', {
  configurable: true, enumerable: true,
  get() {
    if (!$.isNode(this) || $.kind(this) !== 9) throw new TypeError('Illegal invocation');
    const root = this.documentElement;
    return root && $.ns(root) === 1 && $.name(root) === 'svg' ? root : null;
  },
});
for (const [k, C] of [['SVGPoint', DOMPoint], ['SVGRect', DOMRect], ['SVGMatrix', DOMMatrix]]) expose(k, C);
