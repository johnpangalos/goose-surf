// CSS Custom Highlight API. A registry owns its highlights, which retain
// their live or static ranges. Keep platform collection methods independent
// of later changes to the page's Map and Set prototypes.
{
  const ITEMS = $.symbol('highlight items');
  const INFO = $.symbol('highlight attributes');
  const methods = proto => {
    const ops = Object.create(null);
    for (const name of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, name);
      if (name !== 'constructor') ops[name] = Function.prototype.call.bind(d.get || d.value);
    }
    return ops;
  };
  const sets = methods(Set.prototype), maps = methods(Map.prototype);
  const asRange = range => {
    if (!range?.[R]) throw new TypeError('Expected an AbstractRange');
    return range;
  };
  class Highlight {
    constructor(...ranges) {
      const values = new Set();
      for (const range of ranges) sets.add(values, asRange(range));
      hide(this, ITEMS, values);
      hide(this, INFO, {priority: 0, type: 'highlight'});
    }
    get priority() { return this[INFO].priority; }
    set priority(p) { this[INFO].priority = +p | 0; }
    get type() { return this[INFO].type; }
    set type(t) {
      t = str(t);
      if (t === 'highlight' || t === 'spelling-error' || t === 'grammar-error') this[INFO].type = t;
    }
    get size() { return sets.size(this[ITEMS]); }
    has(r) { return sets.has(this[ITEMS], asRange(r)); }
    add(r) { sets.add(this[ITEMS], asRange(r)); return this; }
    delete(r) { return sets.delete(this[ITEMS], asRange(r)); }
    clear() { sets.clear(this[ITEMS]); }
    keys() { return sets.keys(this[ITEMS]); }
    values() { return sets.values(this[ITEMS]); }
    entries() { return sets.entries(this[ITEMS]); }
    forEach(f, self = undefined) {
      if (typeof f !== 'function') throw new TypeError('Expected a callback');
      sets.forEach(this[ITEMS], r => f.call(self, r, r, this));
    }
  }
  hide(Highlight.prototype, Symbol.iterator, Highlight.prototype.values);
  tag(Highlight, 'Highlight');

  // Static ranges need revalidation after the DOM has changed. Only use
  // text fragments and replaced content. Ancestor boxes include empty areas.
  const portions = (r, roots) => {
    const p = r[R], control = p.control;
    const start = control || p.sc;
    if (!start || !$.connected(start) || (p.sc === p.ec && p.so === p.eo)) return [];
    const root = $.root(start);
    if (roots ? root !== G.document && !roots.includes(root) : docOf(start) !== G.document) return [];
    if (control) return [[control, p.so, p.eo]];
    if (root !== $.root(p.ec) || p.so > nodeLen(p.sc) || p.eo > nodeLen(p.ec) ||
        cmpPoint(p.sc, p.so, p.ec, p.eo) >= 0) return [];
    const range = Object.create(Range.prototype);
    hide(range, R, p);
    return rangeTexts(range, 'highlights');
  };
  const hit = (r, x, y, roots) => {
    for (const [node, a, b] of portions(r, roots)) {
      const boxes = r[R].control ? valueRects(r[R]) : isText(node) ? $.rangeRect(node, a, b) : $.rects(node);
      if (boxes.some(box => inside(box, x, y))) return true;
    }
    return false;
  };
  const inside = (box, x, y) => x >= box[0] && x < box[0] + box[2] && y >= box[1] && y < box[1] + box[3];
  class HighlightRegistry {
    constructor() { illegal(); }
    get size() { return maps.size(this[ITEMS]); }
    has(name) { return maps.has(this[ITEMS], str(name)); }
    get(name) { return maps.get(this[ITEMS], str(name)); }
    set(name, value) {
      name = str(name);
      if (!value?.[INFO]) throw new TypeError('Expected a Highlight');
      if (!maps.size(this[ITEMS])) $.highlight();
      maps.set(this[ITEMS], name, value);
      return this;
    }
    delete(name) { return maps.delete(this[ITEMS], str(name)); }
    clear() { maps.clear(this[ITEMS]); }
    keys() { return maps.keys(this[ITEMS]); }
    values() { return maps.values(this[ITEMS]); }
    entries() { return maps.entries(this[ITEMS]); }
    forEach(f, self = undefined) {
      if (typeof f !== 'function') throw new TypeError('Expected a callback');
      maps.forEach(this[ITEMS], (v, k) => f.call(self, v, k, this));
    }
    highlightsFromPoint(x, y, options = {}) {
      need(2, arguments, "'highlightsFromPoint' on 'HighlightRegistry'");
      x = +x; y = +y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new TypeError('Expected finite coordinates');
      if (options != null && typeof options !== 'object' && typeof options !== 'function') throw new TypeError('Invalid options');
      const roots = Array.from(options?.shadowRoots ?? []);
      if (roots.some(root => !isRoot(root))) throw new TypeError('Expected shadow roots');
      const hits = [];
      if (x < 0 || y < 0 || x >= G.innerWidth || y >= G.innerHeight) return hits;
      maps.forEach(this[ITEMS], highlight => {
        const ranges = [];
        sets.forEach(highlight[ITEMS], r => { if (hit(r, x, y, roots)) ranges.push(r); });
        if (ranges.length) hits.push({highlight, ranges});
      });
      return hits.reverse().sort((a, b) => b.highlight[INFO].priority - a.highlight[INFO].priority);
    }
  }
  hide(HighlightRegistry.prototype, Symbol.iterator, HighlightRegistry.prototype.entries);
  tag(HighlightRegistry, 'HighlightRegistry');
  const registry = Object.create(HighlightRegistry.prototype);
  hide(registry, ITEMS, new Map());
  // Sample live ranges once per capture, before any transparency passes.
  // Sort on priority first, preserving registration order for ties. Overlaps
  // of the same highlight must not compound translucent backgrounds.
  let textTarget;
  K.setTextTarget = ranges => {
    textTarget = null;
    if (ranges.length) {
      textTarget = new Highlight();
      for (const range of ranges) sets.add(textTarget[ITEMS], range);
      $.highlight();
    }
  };
  K.paintHighlights = () => {
    if (!textTarget && !maps.size(registry[ITEMS])) return;
    const layers = [];
    maps.forEach(registry[ITEMS], (h, name) => layers.push({h, name}));
    layers.sort((a, b) => a.h[INFO].priority - b.h[INFO].priority);
    // The target marker is above all author highlights and below selection.
    if (textTarget) layers.push({h:textTarget, name:null});
    for (const {h, name} of layers) {
      $.highlight(name);
      const groups = new Map();
      sets.forEach(h[ITEMS], r => {
        for (const [node, a, b] of portions(r, null)) {
          if (a >= b) continue;
          let group = maps.get(groups, node);
          if (!group) maps.set(groups, node, group = []);
          group.push([a, b]);
        }
      });
      maps.forEach(groups, (spans, node) => {
        spans.sort((a, b) => a[0] - b[0]);
        let [lo, hi] = spans[0];
        for (let i = 1; i < spans.length; ++i) {
          const [a, b] = spans[i];
          if (a > hi) { $.highlight(node, lo, hi); lo = a; }
          hi = Math.max(hi, b);
        }
        $.highlight(node, lo, hi);
      });
    }
  };
  Object.defineProperty(CSS, 'highlights', {get: () => registry, enumerable: true, configurable: true});
}
