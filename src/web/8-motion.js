// ---------------------------------------------------------------- motion
// Animations and transitions. Values are sampled when the engine wakes and
// before each animation frame, and laid over the cascade as declarations.
const MOTION = $.symbol('animation');
// Only generated boxes need an extra identity. Keep their CSS owners
// separate from an effect's mutable target and pseudoElement.
const pseudoBoxes = new WeakMap();
const pseudoNames = [null, '::before', '::after', '::marker', '::first-line', '::backdrop'];
const pseudoPart = pe => pe === '::before' ? 1 : pe === '::after' ? 2 : pe === '::marker' ? 3 : pe === '::first-line' ? 4 : pe === '::backdrop' ? 5 : pe === '::checkmark' || pe === '::picker-icon' ? 6 : 0;
const boxFor = (node, part) => {
  let boxes = pseudoBoxes.get(node);
  if (!boxes) pseudoBoxes.set(node, boxes = []);
  return boxes[part] || (boxes[part] = [node, part]);
};
const boxNode = box => Array.isArray(box) ? box[0] : box;
const boxPart = box => Array.isArray(box) ? box[1] : 0;
const boxPseudo = box => boxPart(box) === 6 ? ($.name(box[0]) === 'select' ? '::picker-icon' : '::checkmark') : pseudoNames[boxPart(box)];
const effectBox = s => {
  if (!s.pseudo || !s.target) return s.target;
  const part = pseudoPart(s.pseudo);
  if (!part) return null;
  const box = boxFor(s.target, part);
  return part === 6 && boxPseudo(box) !== s.pseudo ? null : box;
};
// A pseudo-element of a view transition, or a select's picker, is animated as
// the node it has, when it is there. Pages see the element it is in, and its
// name.
const ownNode = n => $.ns(n) === VT_NS || $.ns(n) === PICKER_NS || $.ns(n) === DETAILS_NS;
const effectTarget = (target, pseudo) => {
  if (target && ownNode(target)) [target, pseudo] = publicEffect({ target, pseudo });
  const node = target && pseudo && pseudo.startsWith('::view-transition') && vtNode(target, pseudo);
  if (node) return [node, null];
  if (target && pseudo && pseudo.startsWith('::picker(')) {
    const picker = $.name(target) === 'select' && $.ns(target) === 0 && $.picker(target);
    if (picker) return [picker, pseudo.slice(16) || null];
  }
  if (target && pseudo && pseudo.startsWith('::details-content')) {
    const inside = $.name(target) === 'details' && $.ns(target) === 0 && $.picker(target);
    if (inside) return [inside, pseudo.slice(17) || null];
  }
  return [target, pseudo];
};
// Declarative SVG animation shares the cascade override with CSS and
// script effects. Preserve each layer when only the other one changes.
const svgApplySample = target => applyMotion(target, painted.get(target) || held.get(target)?.[MOTION].declaration || null);
const applyMotion = (box, text) => {
  if (svgSamples.size) {
    const svg = svgSamples.get(box);
    if (svg?.text) text = svg.text + (text || '');
    if (svg?.lists) return $.animate(box, text, svg.lists);
  }
  if (Array.isArray(box)) $.animate(box[0], text, box[1]);
  else $.animate(box, text);
};
const resolveBoxes = (list, stride) => {
  for (let i = 0; i < list.length; i += stride) {
    const b = list[i];
    if (Array.isArray(b)) list[i] = boxFor(b[0], b[1]);
  }
};
const live = new Set();       // animations in effect or still to come
// Composite order and sharing change when effects enter, leave or move
// between targets. A seek alone changes neither.
let composition = null;
// A paused script effect that owns the whole override can leave the frame
// loop without disappearing from getAnimations(). A seek, an edit or a
// second effect on that element puts its declaration back into composition.
const pendingEffects = new Set(), held = new Map(), dirtyEffects = new Set();
let needSweep = false, lastNowClock = NaN;
// Targets that lost an effect: what is left on them is composed again.
const dirtyTargets = new Set();
const contextEffects = new Map();
// A target can have several paused effects. Observe it once and release
// the subscription with its last dependent animation.
const watchContext = (a, target) => {
  const st = a[MOTION], prev = st.watching;
  if (prev === target) return;
  if (prev) {
    const set = contextEffects.get(prev);
    set.delete(a);
    if (!set.size) { contextEffects.delete(prev); $.watchMotion(prev,false); }
  }
  st.watching = target;
  if (target) {
    let set = contextEffects.get(target);
    if (!set) { contextEffects.set(target, set = new Set()); $.watchMotion(target,true); }
    set.add(a);
  }
};
// Animations of custom properties. Registering such a property changes how its
// text is read, so they are resolved again when the registrations change.
const customEffects = new Set();
let registrations = NaN;
const watchRegistered = a => { if (!customEffects.size) registrations = NaN; customEffects.add(a); };
const checkRegistrations = () => {
  const now = $.registered();
  if (now === registrations) return;
  registrations = now;
  for (const a of [...customEffects]) {
    const st = a[MOTION];
    if (st.effect && st.kind !== 'transition') st.effect[MOTION].tracks = null;
    activate(a);
  }
};
const relativeFrame = /\d(?:r?(?:e[mx]|ch|cap|ic|lh)|[sld]?v(?:h|w|min|max|b|i)|cq(?:h|w|min|max|b|i))\b|\b(?:currentcolor|inherit)\b|\b(?:var|attr|env|light-dark)\(/i;
let resolvedAt = -1;
const resumeTarget = target => {
  const a = held.get(target);
  if (!a) return;
  held.delete(target);
  const st = a[MOTION];
  st.heldTarget = null;
  st.lastClock = NaN;
  st.dirty = true;
  $.stir();
  if (st.declaration) painted.set(target, st.declaration);
  st.declaration = null;
  pendingEffects.add(a);
  dirtyEffects.add(a);
  joinComposition(a);
  if (st.timed) soonDirty = true;
  soonEffects.add(a);
};
// An Animation constructed in one document can target a node in
// another local frame. getAnimations follows the target, not its clock.
const FOREIGN_MOTION = $.symbol('foreign animations');
const foreignEffects = new Set();
hide(Document.prototype, FOREIGN_MOTION, foreignEffects);
const registerTarget = (a, st) => {
  const node = st.effect && st.effect[MOTION].target;
  const doc = node && node.ownerDocument;
  const set = doc && doc !== G.document && doc[FOREIGN_MOTION];
  if (st.foreign === set) return;
  if (st.foreign) st.foreign.delete(a);
  st.foreign = set;
  if (set) set.add(a);
};
const activate = a => {
  const st = a[MOTION];
  if (K.realms || K.frameParent || st.foreign) registerTarget(a,st);
  if (st.heldTarget) resumeTarget(st.heldTarget);
  if (held.size && st.effect) resumeTarget(effectBox(st.effect[MOTION]));
  st.applied = false;
  st.lastClock = NaN;
  st.dirty = true;
  dirtyEffects.add(a);
  if (st.timed) soonDirty = true;
  soonEffects.add(a);
  if (!pendingEffects.has(a)) {
    $.stir();
    if (st.replaceState !== 'removed') live.add(a);
    pendingEffects.add(a);
    joinComposition(a);
  }
};
const deactivate = a => {
  if (a[MOTION].heldTarget) resumeTarget(a[MOTION].heldTarget);
  a[MOTION].lastClock = NaN;
  a[MOTION].dirty = true;
  dirtyEffects.delete(a);
  soonEffects.delete(a);
  live.delete(a);
  if (customEffects.delete(a) && a[MOTION].effect && a[MOTION].kind !== 'transition') a[MOTION].effect[MOTION].tracks = null;
  if (a[MOTION].foreign) {
    a[MOTION].foreign.delete(a);
    a[MOTION].foreign = null;
  }
  if (a[MOTION].watching) {
    // Style can change while a cancelled or finished animation is not
    // observed. A subsequent play must resolve the endpoints again.
    const effect = a[MOTION].effect;
    if (effect) effect[MOTION].tracks = null;
    watchContext(a, null);
  }
  if (pendingEffects.delete(a)) {
    leaveComposition(a);
    if (a[MOTION].timed) soonDirty = true;
    needSweep = true;
    const box = a[MOTION].effect && effectBox(a[MOTION].effect[MOTION]);
    if (painted.has(box)) dirtyTargets.add(box);
  }
};
// All CSS animations on one element retain a common position in the
// composite order. The animation-name list determines their order within it.
const sequenceOrder = (a,b) => {
  const x = a[MOTION], y = b[MOTION];
  return (x.group ?? x.seq) - (y.group ?? y.seq) || (x.index || 0) - (y.index || 0);
};
const classOrder = { transition: 0, css: 1, script: 2 };
const animationRank = s => s.gone ? 2 : classOrder[s.kind];
const compositeOrder = (a, b) => animationRank(a[MOTION]) - animationRank(b[MOTION]) || sequenceOrder(a,b);
// Ties across different elements do not matter to the sampled value,
// so only walk the tree when exposing the order to script.
let transitionGeneration = 0;
const animationListOrder = (a, b) => {
  const x = a[MOTION], y = b[MOTION];
  const rank = animationRank(x) - animationRank(y);
  if (rank) return rank;
  if (x.kind !== 'script' && !x.gone) {
    if (x.target !== y.target) {
      const pos = Node.prototype.compareDocumentPosition.call(x.target, y.target);
      if (!(pos & 1)) return pos & 4 ? -1 : 1;
    } else if (x.box !== y.box) {
      // The element precedes ::marker, ::before, then ::after.
      const order = [0, 2, 3, 1, 4, 5, 6];
      return order[boxPart(x.box)] - order[boxPart(y.box)];
    } else if (x.kind === 'transition') {
      return x.generation - y.generation || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0);
    }
  }
  return sequenceOrder(a, b);
};
// Put an effect at its place, looking from the end: new ones go on top.
const insertEffect = (list, a) => {
  let i = list.length;
  while (i && compositeOrder(list[i - 1], a) > 0) i--;
  if (i === list.length) list.push(a); else list.splice(i, 0, a);
};
const composeOne = (to, a) => {
  const st = a[MOTION];
  if (st.driven) to.driven = true;
  if (st.replaceState === 'removed') return;
  const effect = st.effect, target = effect && effectBox(effect[MOTION]);
  if (!target) return;
  const on = to.targets.get(target);
  if (on) { insertEffect(on, a); to.shared.add(target); }
  else to.targets.set(target, [a]);
};
const compose = () => {
  if (composition) return composition;
  const made = { sorted: [...pendingEffects].sort(compositeOrder), shared: new Set(), targets: new Map(), driven: false };
  for (const a of made.sorted) composeOne(made, a);
  return composition = made;
};
// A script can start or settle one effect after another, with a style read in
// between. Change the composition in place then: making it anew each time
// takes longer with every effect there is.
let sampling = false;
const joinComposition = a => {
  if (!composition) return;
  if (sampling) { composition = null; return; }
  insertEffect(composition.sorted, a);
  composeOne(composition, a);
};
const leaveComposition = a => {
  if (!composition) return;
  const st = a[MOTION], { sorted, targets, shared } = composition, at = sampling || st.driven ? -1 : sorted.lastIndexOf(a);
  const target = at >= 0 && st.replaceState !== 'removed' && st.effect && effectBox(st.effect[MOTION]);
  const on = target && targets.get(target), place = on ? on.indexOf(a) : -1;
  if (place < 0) { composition = null; return; }
  sorted.splice(at, 1);
  on.splice(place, 1);
  if (on.length < 2) shared.delete(target);
  if (!on.length) targets.delete(target);
};
const cssAnims = new Map();   // element -> Map(name -> Animation)
const transitions = new Map(); // element -> Map(property -> Animation)
const painted = new Map();    // element -> the declarations laid over it
let animationSeq = 0;
// The time stands still while a script runs.
let motionAt = null;
const motionNow = () => { if (motionAt === null) { motionAt = K.now(); $.stir(); } return motionAt; };

// -- easing
const bezier = (x1, y1, x2, y2) => {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  return x => {
    if (x <= 0) return x1 > 0 ? (x * y1) / x1 : 0;
    if (x >= 1) return x2 < 1 ? 1 + ((x - 1) * (y2 - 1)) / (x2 - 1) : 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const err = ((ax * t + bx) * t + cx) * t - x;
      if (err > -1e-7 && err < 1e-7) return ((ay * t + by) * t + cy) * t;
      const d = (3 * ax * t + 2 * bx) * t + cx;
      if (d > -1e-6 && d < 1e-6) break;
      t -= err / d;
      if (t < 0 || t > 1) break;
    }
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) * 0.5;
      const value = ((ax * m + bx) * m + cx) * m;
      if (value === x) return ((ay * m + by) * m + cy) * m;
      if (value < x) lo = m; else hi = m;
    }
    t = (lo + hi) * 0.5;
    return ((ay * t + by) * t + cy) * t;
  };
};
const steps = (n, where) => (x, before) => {
  const jumps = where === 'jump-none' ? n - 1 : where === 'jump-both' ? n + 1 : n;
  let s = Math.floor(x * n + 1e-9);
  if (where === 'start' || where === 'jump-start' || where === 'jump-both') s++;
  if (before && Math.abs(x * n - Math.round(x * n)) < 1e-9) s--;
  if (x >= 0 && s < 0) s = 0;
  if (x <= 1 && s > jumps) s = jumps;
  return s / jumps;
};
const straight = x => x;
const EASINGS = { linear: straight, ease: bezier(0.25, 0.1, 0.25, 1), 'ease-in': bezier(0.42, 0, 1, 1), 'ease-out': bezier(0, 0, 0.58, 1), 'ease-in-out': bezier(0.42, 0, 0.58, 1), 'step-start': steps(1, 'start'), 'step-end': steps(1, 'end') };
const easing = text => {
  text = lc(text).trim();
  if (EASINGS[text]) return EASINGS[text];
  const m = /^([a-z-]+)\((.*)\)$/.exec(text);
  if (!m) return null;
  const args = m[2].split(',').map(a => a.trim());
  if (m[1] === 'cubic-bezier') { const p = args.map(Number); return p.length === 4 && p.every(Number.isFinite) && p[0] >= 0 && p[0] <= 1 && p[2] >= 0 && p[2] <= 1 ? (EASINGS[text] = bezier(...p)) : null; }
  if (m[1] === 'steps') { const n = parseInt(args[0], 10); return n >= 1 ? (EASINGS[text] = steps(n, args[1] || 'end')) : null; }
  if (m[1] === 'linear') {
    const stops = args.map(a => { const p = a.split(/\s+/); const at = p.find(x => x.endsWith('%')); return { v: Number(p.find(x => !x.endsWith('%'))), at: at ? parseFloat(at) / 100 : null }; });
    spaceOut(stops, 'at');
    return EASINGS[text] = x => { let i = 0; while (i < stops.length - 2 && x >= stops[i + 1].at) i++; const a = stops[i], b = stops[i + 1] || a; return b.at === a.at ? b.v : a.v + (b.v - a.v) * (x - a.at) / (b.at - a.at); };
  }
  return null;
};
// Give entries without a position one between their neighbours.
const spaceOut = (list, key) => {
  if (!list.length) return;
  if (list[list.length - 1][key] === null) list[list.length - 1][key] = 1;
  if (list[0][key] === null) list[0][key] = 0;
  for (let i = 1; i < list.length; i++) {
    if (list[i][key] !== null) continue;
    let j = i;
    while (list[j][key] === null) j++;
    const a = list[i - 1][key], b = list[j][key];
    for (let k = i; k < j; k++) list[k][key] = a + (b - a) * (k - i + 1) / (j - i + 1);
  }
};

// -- interpolation
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const rgba = t => { const m = /^rgba?\(([^)]*)\)$/.exec(t); if (!m) return null; const p = m[1].split(',').map(Number); return p.length === 3 ? [...p, 1] : p; };
const round = (x, n) => { const k = Math.pow(10, n); return Math.round(x * k) / k; };
const mixColor = (a, b, p, clipAlpha = false, add = false) => {
  // Legacy CSS rgba() values enter interpolation with byte alpha. Keep
  // those bytes through premultiplication and round at output precision.
  const x = Math.round(a[3] * 255), y = Math.round(b[3] * 255);
  const rawAlpha = add ? x + y : x + (y - x) * p;
  // Only a sum has more than all of the alpha there is.
  const alpha = clipAlpha || x > 255 || y > 255 ? Math.min(255, rawAlpha) : rawAlpha;
  if (alpha <= 0) return 'rgba(0, 0, 0, 0)';
  const c = [0, 1, 2].map(i => {
    const sample = (a[i] * x + (add ? b[i] * y : (b[i] * y - a[i] * x) * p)) / alpha;
    return Math.max(0, Math.min(255, Math.round(Math.fround(sample))));
  });
  const byte = Math.round(Math.fround(alpha));
  if (byte >= 255) return `rgb(${c.join(', ')})`;
  const value = round(byte / 255, 2);
  return `rgba(${c.join(', ')}, ${Math.round(value * 255) === byte ? value : round(byte / 255, 3)})`;
};
// The sum of two colours, which may go beyond what a colour can be: what is
// between two sums still can be one. Equal alphas stay as they are.
const addColor = (a, b) => {
  // Alphas are bytes, as in mixColor.
  const x = Math.round(a[3] * 255) / 255, y = Math.round(b[3] * 255) / 255;
  const alpha = x === y ? x : x + y;
  const c = [0, 1, 2].map(i => x === y ? a[i] + b[i] : (a[i] * x + b[i] * y) / alpha);
  return `rgba(${c.join(', ')}, ${alpha})`;
};
// Compile a transform segment once per keyframe pair. Compatible operations
// retain full turns and percentage lengths. Only a mismatched suffix needs
// matrix decomposition, which would otherwise lose the number of turns.
const lerp = (a, b, p) => a + (b - a) * p;
const transformOps = text => {
  if (text === 'none') return [];
  const ops = [];
  let s = text.trim();
  while (s) {
    const m = /^([a-z0-9]+)\(((?:[^()]|\([^()]*\))*)\)\s*/i.exec(s);
    if (!m) return null;
    const name = lc(m[1]), args = m[2].split(',').map(a => a.trim());
    s = s.slice(m[0].length);
    const kind = /^(scale|translate)[xy]$/.test(name) ? name.slice(0, -1) : name === 'rotatez' ? 'rotate' : name;
    if (kind === 'translate' || kind === 'scale') {
      const rest = kind === 'scale' ? '1' : '0px';
      if (name.endsWith('y')) args.unshift(rest);
      if (args.length === 1) args.push(name === 'scale' ? args[0] : rest);
    }
    ops.push({ kind, args, text: m[0] });
  }
  return ops;
};
// Promote related 2D and 3D functions before deciding where the
// lists diverge. A 2D scale leaves Z unchanged, translation adds zero.
const commonOps = (a, b) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i], y = b[i];
    if (x.kind === y.kind) continue;
    const k = x.kind.startsWith('scale') ? 'scale' : x.kind.startsWith('translate') ? 'translate' : '';
    if (!k || !y.kind.startsWith(k)) continue;
    const identity = k === 'scale' ? '1' : '0px';
    for (const op of [x, y]) {
      if (op.kind === k + 'z') op.args.unshift(identity, identity);
      if (op.kind === k) op.args.push(identity);
      op.kind = k + '3d';
    }
  }
};
const transformValue = (kind, text) => {
  if (text === undefined) return [kind.startsWith('scale') ? 1 : 0, ''];
  const m = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)([a-z%]*)$/i.exec(text);
  if (!m) return null;
  const n = +m[1], unit = lc(m[2]);
  if (kind.startsWith('scale')) return [unit === '%' ? n / 100 : n, ''];
  if (kind.startsWith('translate')) return unit in PX ? [n * PX[unit], 'px'] : [n, unit];
  return unit in TURN ? [n * TURN[unit], 'deg'] : [n, unit];
};
const argumentPlan = (kind, a, b) => {
  const x = transformValue(kind, a), y = transformValue(kind, b);
  if (!x || !y) {
    return kind.startsWith('translate') ? coordinatePlan(a || '0px', b || '0px', false, false) : null;
  }
  const u = x[0], v = y[0];
  if (x[1] === y[1] || !u || !v) {
    const unit = u ? x[1] : y[1] || x[1];
    return {start:u, delta:v-u, unit};
  }
  if (!kind.startsWith('translate')) return null;
  return p => `calc(${round(u * (1 - p), 6)}${x[1]} + ${round(v * p, 6)}${y[1]})`;
};
// Split a homogeneous matrix into perspective, translation, rotation,
// shear and scale. The columns of the affine part form the local axes.
const decompose3D = matrix => {
  if (!matrix[15]) return null;
  const m = matrix.map(v => v / matrix[15]);
  const perspective = [m[3], m[7], m[11], 1];
  m[3] = m[7] = m[11] = 0;
  if (perspective[0] || perspective[1] || perspective[2]) {
    const inv = inverse(m);
    if (!inv) return null;
    const row = perspective.slice();
    for (let i = 0; i < 4; i++) perspective[i] = row.reduce((sum, v, j) => sum + v * inv[4*i+j], 0);
  }
  const axes = [], scale = [], shear = [];
  for (let i = 0; i < 3; i++) {
    const col = m.slice(4*i, 4*i+3);
    for (const axis of axes) {
      const projection = axis.reduce((sum, v, j) => sum + v * col[j], 0);
      shear.push(projection);
      for (let j = 0; j < 3; j++) col[j] -= projection * axis[j];
    }
    const length = Math.hypot(...col);
    if (!length) return null;
    axes.push(col.map(v => v / length));
    scale.push(length);
  }
  shear[0] /= scale[1]; shear[1] /= scale[2]; shear[2] /= scale[2];
  const [a,b,c] = axes;
  const det = a[0]*(b[1]*c[2]-b[2]*c[1]) + a[1]*(b[2]*c[0]-b[0]*c[2]) + a[2]*(b[0]*c[1]-b[1]*c[0]);
  if (det < 0) for (let i = 0; i < 3; i++) {
    scale[i] *= -1;
    for (let j = 0; j < 3; j++) axes[i][j] *= -1;
  }
  // Start with the largest quaternion component to stay stable near 180°.
  const trace = a[0] + b[1] + c[2];
  const terms = [2*a[0]-trace, 2*b[1]-trace, 2*c[2]-trace, trace];
  const i = terms.indexOf(Math.max(...terms)), q = [];
  q[i] = Math.sqrt(1 + terms[i]) / 2;
  const d = 4*q[i];
  if (i === 3) {
    q[0] = (b[2]-c[1])/d; q[1] = (c[0]-a[2])/d; q[2] = (a[1]-b[0])/d;
  } else {
    const j = (i+1)%3, k = (i+2)%3;
    q[j] = (axes[i][j]+axes[j][i])/d;
    q[k] = (axes[i][k]+axes[k][i])/d;
    q[3] = (axes[j][k]-axes[k][j])/d;
  }
  return { perspective, offset:m.slice(12,15), q, scale, shear };
};
const compose3D = (q, shear, perspective, offset, scale) => {
  const [x,y,z,w] = q;
  const skew = IDENTITY.slice(), depth = IDENTITY.slice();
  [skew[4], skew[8], skew[9]] = shear;
  [depth[3], depth[7], depth[11], depth[15]] = perspective;
  const r = rotation(x,y,z, Math.atan2(Math.hypot(x,y,z), w) * 360 / Math.PI);
  const m = multiply(multiply(depth, translation(...offset)), multiply(r, multiply(skew, scaling(...scale))));
  return 'matrix3d(' + m.map(v => round(v, 12)).join(', ') + ')';
};
const matrix3DPlan = (from, to) => {
  const a = decompose3D(from), b = decompose3D(to);
  if (!a || !b) return null;
  const turn = quaternionPlan(a.q, b.q);
  return p => {
    const blend = key => a[key].map((v, i) => lerp(v, b[key][i], p));
    return compose3D(turn(p), blend('shear'), blend('perspective'), blend('offset'), blend('scale'));
  };
};
const decompose2D = m => {
  const a = m[0], b = m[1], c = m[4], d = m[5], det = a * d - b * c;
  if (!det) return null;
  const sx = Math.hypot(a, b) * (det < 0 && a < d ? -1 : 1);
  return { x:m[12], y:m[13], angle:Math.atan2(b / sx, a / sx), sx, sy:det / sx, skew:(a*c + b*d) / det };
};
const matrixPlan = (from, to, target) => {
  const parse = ops => parseTransform(ops.map(op => op.text).join(' '), target);
  let x, y;
  try { x = parse(from); y = parse(to); } catch { return null; }
  if (!x.is2D || !y.is2D) return matrix3DPlan(x.m, y.m);
  const a = decompose2D(x.m), b = decompose2D(y.m);
  if (!a || !b) return null;
  if (a.sx * b.sx < 0 && a.sy * b.sy < 0) {
    a.sx *= -1; a.sy *= -1;
    a.angle += a.angle < 0 ? Math.PI : -Math.PI;
  }
  if (b.angle - a.angle > Math.PI) a.angle += 2 * Math.PI;
  if (a.angle - b.angle > Math.PI) b.angle += 2 * Math.PI;
  return p => {
    const angle = lerp(a.angle, b.angle, p), c = Math.cos(angle), s = Math.sin(angle);
    const x = lerp(a.sx, b.sx, p), y = lerp(a.sy, b.sy, p), k = lerp(a.skew, b.skew, p);
    const matrix = [c*x, s*x, (c*k-s)*y, (s*k+c)*y, lerp(a.x,b.x,p), lerp(a.y,b.y,p)];
    return 'matrix(' + matrix.map(n => round(n, 10)).join(', ') + ')';
  };
};
// CSS perspective interpolates reciprocal distance. An absent perspective
// has zero reciprocal distance, as does a nonpositive extrapolated value.
const inverseDepth = op => {
  if (!op || op.args[0] === 'none') return 0;
  const v = transformValue('translate', op.args[0]);
  return v && v[1] === 'px' ? 1 / Math.max(1, v[0]) : null;
};
const axisAngle = op => {
  if (!op) return [0, 0, 1, 0];
  const { kind, args } = op;
  const v = transformValue(kind, args[args.length - 1]);
  if (!v || (v[1] !== 'deg' && v[0])) return null;
  let axis = kind === 'rotatex' ? [1,0,0] : kind === 'rotatey' ? [0,1,0] : [0,0,1];
  if (kind === 'rotate3d') axis = args.slice(0, 3).map(Number);
  const length = Math.hypot(...axis);
  if (!length) return [0,0,1,0];
  return [...axis.map(x => x / length), v[0]];
};
const quaternion = v => {
  const half = v[3] * Math.PI / 360;
  return [...v.slice(0, 3).map(x => x * Math.sin(half)), Math.cos(half)];
};
const combineTurns = ([x,y,z,w], [u,v,r,t]) =>
  [w*u+x*t+y*r-z*v, w*v+y*t+z*u-x*r, w*r+z*t+x*v-y*u, w*t-x*u-y*v-z*r];
// Individual rotate and rotation functions use the same axis/angle
// interpolation. Keep whole turns about a shared axis. For different
// axes, rotate along the shorter arc, or multiply for composition.
const turnPlan = (a, b, add, format) => {
  if (!a || !b) return null;
  const dot = a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  if (!a[3] || !b[3] || dot > 1 - 1e-12) {
    const [x, y, z] = a[3] ? a : b;
    return t => format(x, y, z, add ? a[3] + b[3] : lerp(a[3], b[3], t));
  }
  // With different axes, a complete revolution is the identity.
  if (!(a[3] % 360) && !(b[3] % 360)) return () => format();
  if (!(a[3] % 360)) return t => !add && t === 0 ? format() : format(b[0], b[1], b[2], add ? b[3] : t * b[3]);
  if (!(b[3] % 360)) return t => !add && t === 1 ? format() : format(a[0], a[1], a[2], add ? a[3] : (1 - t) * a[3]);
  const p = quaternion(a), q = quaternion(b);
  const turn = add ? () => combineTurns(p, q) : quaternionPlan(p, q);
  return t => {
    const [x, y, z, w] = turn(t);
    const length = Math.hypot(x, y, z);
    if (length < 1e-12) return format();
    return format(x/length, y/length, z/length, 2 * Math.atan2(length, w) * 180 / Math.PI);
  };
};
const rotationFunction = (x, y, z, angle) => angle === undefined ? 'rotate(0deg)' :
  `rotate3d(${x}, ${y}, ${z}, ${angle}deg)`;
const rotateProperty = (x, y, z, angle) => angle === undefined ? '0deg' :
  [x,y,z,angle].map(n => round(n, 9)).join(' ') + 'deg';
const rotationPlan = (left, right, add = false) =>
  turnPlan(axisAngle(left), axisAngle(right), add, rotationFunction);
const quaternionPlan = (x, y) => {
  const cos = x.reduce((sum, n, i) => sum + n * y[i], 0);
  const arc = Math.acos(Math.min(1, Math.abs(cos))), sin = Math.sin(arc);
  return p => {
    const u = sin ? Math.sin((1 - p) * arc) / sin : 1;
    const v = sin ? Math.sin(p * arc) / sin * (cos < 0 ? -1 : 1) : 0;
    return x.map((n, idx) => u * n + v * y[idx]);
  };
};
const transformPlan = (from, to, target) => {
  const a = transformOps(from), b = transformOps(to);
  if (!a || !b) return null;
  commonOps(a, b);
  // Combine punctuation, units and constant arguments once per keyframe
  // pair. Only changing numeric slots or more complex plans run per frame.
  const slots = [];
  let text = '';
  const slot = plan => {
    if (typeof plan === 'function') { slots.push({prefix:text, sample:plan}); text = ''; }
    else if (!plan.delta) text += Math.round(plan.start * 1e6) / 1e6 + plan.unit;
    else {
      slots.push({prefix:text, start:plan.start, delta:plan.delta});
      text = plan.unit;
    }
  };
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i) text += ' ';
    const left = a[i], right = b[i], { kind, args } = left || right;
    const mismatch = left && right && left.kind !== right.kind;
    if (kind === 'perspective' && !mismatch) {
      const u = inverseDepth(left), v = inverseDepth(right);
      if (u === null || v === null) return null;
      slot(p => {
        const d = lerp(u, v, p);
        return d > 0 ? `perspective(${1/d}px)` : 'perspective(none)';
      });
      continue;
    }
    if (kind === 'rotate3d' && !mismatch || mismatch && left.kind.startsWith('rotate') && right.kind.startsWith('rotate')) {
      const turn = rotationPlan(left, right);
      if (!turn) return null;
      slot(turn);
      continue;
    }
    // A pair of matrices is a single matching transform function.
    // Folding later operations into this pair would lose whole turns.
    if (kind.startsWith('matrix') && (!mismatch || right.kind.startsWith('matrix'))) {
      const pair = matrixPlan(left ? [left] : [], right ? [right] : [], target);
      if (!pair) return null;
      slot(pair);
      continue;
    }
    if (mismatch) {
      const suffix = matrixPlan(a.slice(i), b.slice(i), target);
      if (!suffix) return null;
      slot(suffix);
      break;
    }
    if (!/^(?:translate(?:3d|z)?|scale(?:3d|z)?|rotate[xy]?|skew[xy]?)$/.test(kind)) return null;
    if (left && right && left.args.length !== right.args.length) return null;
    text += kind + '(';
    for (let j = 0; j < args.length; j++) {
      const arg = argumentPlan(kind, left && left.args[j], right && right.args[j]);
      if (!arg) return null;
      if (j) text += ', ';
      slot(arg);
    }
    text += ')';
  }
  if (!slots.length) return () => text || 'none';
  return p => {
    let result = '';
    for (let i = 0; i < slots.length; i++) {
      const v = slots[i];
      result += v.prefix + (v.sample ? v.sample(p) : Math.round((v.start + v.delta * p) * 1e6) / 1e6);
    }
    return result + text;
  };
};
// The transform list that does nothing but matches t's functions.
const stillness = t => t.replace(/([a-z0-9]+)\(([^)]*)\)/gi, (m, f, args) => { let i = 0; return f + '(' + args.replace(NUMBER, () => { const k = i++; return /^scale/i.test(f) ? '1' : /^matrix$/i.test(f) ? (k === 0 || k === 3 ? '1' : '0') : '0'; }) + ')'; });
const lengthParts = t => {
  if (!t) return null;
  if (t.endsWith('px') || t.endsWith('%')) {
    const m = /^(-?[\d.]+)(px|%)$/.exec(t);
    return m ? (m[2] === 'px' ? [+m[1], 0] : [0, +m[1]]) : null;
  }
  if (t.startsWith('calc(')) {
    const c = /^calc\((-?[\d.]+)% ([-+]) (-?[\d.]+)px\)$/.exec(t);
    return c ? [c[2] === '-' ? -c[3] : +c[3], +c[1]] : null;
  }
  return null;
};
// Filter functions pair up; what one list lacks is the other's doing nothing.
const FILTER_REST = { brightness: '1', contrast: '1', saturate: '1', opacity: '1', grayscale: '0', sepia: '0', invert: '0', 'hue-rotate': '0deg', blur: '0px', 'drop-shadow': 'rgba(0, 0, 0, 0) 0px 0px 0px' };
const filterList = t => {
  if (t === 'none') return [];
  const out = [];
  for (const m of t.matchAll(/([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)/gi)) {
    const f = lc(m[1]);
    if (!(f in FILTER_REST)) return null;
    let v = m[2].trim() || (/^(?:brightness|contrast|saturate|opacity|grayscale|sepia|invert)$/.test(f) ? '1' : FILTER_REST[f]);
    const pc = /^(-?[\d.]+)%$/.exec(v);
    if (pc) v = str(+pc[1] / 100);
    const ang = /^(-?[\d.e-]+)(deg|rad|turn|grad)$/.exec(v);
    if (ang) v = str(+ang[1] * { deg: 1, rad: 180 / Math.PI, turn: 360, grad: 0.9 }[ang[2]]) + 'deg';
    if (f === 'hue-rotate' && v === '0') v = '0deg';
    if (f === 'drop-shadow') {
      const parts = CSSP.splitTop(v), n = [], cols = [];
      for (const tok of parts) {
        if (/^[-+.\d]/.test(tok)) n.push(parseFloat(tok));
        else cols.push(tok);
      }
      let colStr = 'rgb(0, 0, 0)';
      // Sums of colours go beyond what parsing one keeps.
      if (cols.length === 1 && rgba(cols[0])?.every(Number.isFinite)) colStr = cols[0];
      else if (cols.length) {
        const ts = CSSV.tokenize(cols.join(' '));
        const parsed = ts.length === 1 ? CSSV.computing({ color: () => ({ sp: 'srgb', c: [0, 0, 0], a: 1, old: true }), unit: () => undefined }, () => CSSV.colorText(ts[0])) : null;
        colStr = parsed || cols.join(' ');
      }
      v = `${colStr} ${n[0] || 0}px ${n[1] || 0}px ${n[2] || 0}px`;
    }
    out.push([f, v]);
  }
  return out;
};
const mixFilter = (a, b, p, accumulate = false) => {
  const x = filterList(a), y = filterList(b);
  if (!x || !y) return null;
  const n = Math.max(x.length, y.length), out = [];
  for (let i = 0; i < n; i++) {
    const f = (x[i] || y[i])[0];
    if (x[i] && y[i] && x[i][0] !== y[i][0]) return null;
    const u = x[i] ? x[i][1] : FILTER_REST[f], v = y[i] ? y[i][1] : FILTER_REST[f];
    let t;
    if (f === 'drop-shadow') {
      const mcu = /rgba?\([^)]*\)/.exec(u), mcv = /rgba?\([^)]*\)/.exec(v);
      if (!mcu || !mcv) return null;
      const cu = mcu[0], cv = mcv[0], nu = u.replace(cu, '').match(NUMBER), nv = v.replace(cv, '').match(NUMBER);
      t = accumulate ? addColor(rgba(cu), rgba(cv)) + ' ' + nu.map((q, j) => round(+q + +nv[j], 6) + 'px').join(' ')
        : mixColor(rgba(cu), rgba(cv), p, true) + ' ' + nu.map((q, j) => round(Math.max(j === 2 ? 0 : -Infinity, +q + (nv[j] - q) * p), 6) + 'px').join(' ');
    } else {
      // More than all of these is all of them, though not in a sum.
      const part = accumulate && /^(?:opacity|grayscale|sepia|invert)$/.test(f) ? x => Math.min(1, parseFloat(x)) : parseFloat;
      let q = accumulate ? part(u) + part(v) - parseFloat(FILTER_REST[f])
        : parseFloat(u) + (parseFloat(v) - parseFloat(u)) * p;
      // A sum is only clamped once something between two of them is taken.
      if (f !== 'hue-rotate' && !accumulate) q = Math.max(0, q);
      if (!accumulate && /^(?:opacity|grayscale|sepia|invert)$/.test(f)) q = Math.min(1, q);
      t = round(q, 6) + (f === 'hue-rotate' ? 'deg' : f === 'blur' ? 'px' : '');
    }
    out.push(`${f}(${t})`);
  }
  return out.length ? out.join(' ') : 'none';
};
// Sizing interpolation keeps 'size' symbolic until layout. The same
// keyframes can run in a different containing block on the next frame.
const sizingProperty = /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|flex-basis)$/;
const sizeWord = /^(?:auto|min-content|max-content|fit-content|stretch|content)$/;
const sizeEndpoint = value => sizeWord.test(value) || value.startsWith('calc-size(');
const underlyingValue = (s, prop) => {
  const target = s.target, pe = s.pseudo || '';
  if (shadowProperty(prop)) {
    const raw = $.computed(target, prop, pe ? pseudoPart(pe) : true);
    return COMPUTED.shadow(target, pe, prop, raw === undefined ? $.style(target, prop, pe) : raw);
  }
  // Longhands kept as tokens need their normal CSSOM computation too.
  if (!COMPUTED.native(prop) && !prop.startsWith('--')) return COMPUTED.underlying(target, prop, pe);
  const base = $.computed(target, prop, pe ? pseudoPart(pe) : true);
  if (base !== undefined) return computedPaint(target, pe, prop, base);
  // The length that was asked for, not the one that layout made of it.
  return sizingProperty.test(prop) || prop === 'transform' || /^(?:padding-|margin-|(?:top|right|bottom|left|line-height)$)/.test(prop) ? $.computed(target, prop, pe) : computedPaint(target, pe, prop, COMPUTED.underlying(target, prop, pe));
};
const sizeOperand = value => {
  if (sizeWord.test(value)) return { basis: value, term: 'size' };
  if (!value.startsWith('calc-size(')) return { basis: 'any', term: value };
  const parts = CSSP.splitList(value.slice(10, -1));
  return { basis: parts[0], term: parts[1] };
};
// A percentage in the basis participates in interpolation's percentage
// type. A percentage in the calculation alone has no such effect.
const percentBasis = value => {
  while (value.startsWith('calc-size(')) value = sizeOperand(value).basis;
  return value.includes('%');
};
// Substitute only the size keyword. Bound expansion before constructing
// text, since a nested calculation can reference its own basis repeatedly.
const expandSize = ({ basis, term }) => {
  let levels = 0;
  while (basis !== 'any' && !sizeWord.test(basis)) {
    if (++levels > 64 || !basis || !term) return null;
    let input;
    if (basis.startsWith('calc-size(')) {
      const inner = sizeOperand(basis);
      basis = inner.basis;
      input = inner.term;
    } else {
      const pct = basis.includes('%');
      input = pct ? basis.replace(/(-?(?:\d*\.)?\d+(?:e[+-]?\d+)?)%/gi, (_, v) => '(' + (+v / 100) + ' * size)') : basis;
      basis = pct ? '100%' : 'any';
    }
    const names = /(^|[^\w-])size\b/g;
    if (!input || term.length + (term.match(names) || []).length * (input.length + 2) > 16384) return null;
    term = term.replace(names, (_, prefix) => prefix + '(' + input + ')');
    if (basis === '100%') break;
  }
  return { basis, term };
};
const sizePlan = (target, a, b, add = false) => {
  if (a === 'none' || b === 'none') return null;
  const left = sizeWord.test(a), right = sizeWord.test(b);
  const xCalc = a.startsWith('calc-size('), yCalc = b.startsWith('calc-size(');
  if (!xCalc && !yCalc && (left || right)) {
    if (left && right || COMPUTED.underlying(target, 'interpolate-size') !== 'allow-keywords') return null;
  }
  let x = sizeOperand(a), y = sizeOperand(b);
  if (x.basis !== y.basis && (xCalc || left) && (yCalc || right)) {
    x = expandSize(x);
    y = expandSize(y);
    if (!x || !y || x.basis !== y.basis && x.basis !== 'any' && y.basis !== 'any') return null;
  }
  const basis = x.basis === 'any' ? y.basis : x.basis;
  const ax = percentBasis(a), by = percentBasis(b);
  if (ax !== by && basis !== '100%') {
    const other = ax ? y : x;
    other.term = '0% + (' + other.term + ')';
  }
  const calc = left || right || xCalc || yCalc;
  const start = calc ? 'calc-size(' + basis + ', ' : 'calc(';
  if (add) return () => start + '(' + x.term + ') + (' + y.term + '))';
  return p => start + round(1 - p, 8) + ' * (' + x.term + ') + ' + round(p, 8) + ' * (' + y.term + '))';
};
// Basic shapes interpolate their computed length-percentage components.
// Expand shared sides and radii before matching the two sets of coordinates.
const shapeProperty = k => k === 'clip-path' || k === 'shape-outside' || k === 'offset-path';
const shapeEndpoint = (el, prop, text) => {
  if (!/^(circle|ellipse|inset|polygon|rect|xywh|shape)\(/.test(text)) return text;
  const value = COMPUTED.computeFor(el, '', prop, text);
  return value ? COMPUTED.insetsOf(value) : text;
};
const basicPartsCache = new Map();
const basicParts = (prop, text) => {
  const key = text.length <= 512 ? (prop === 'shape-outside' ? '1\0' : '0\0') + text : null;
  if (key !== null) {
    const hit = basicPartsCache.get(key);
    if (hit !== undefined) return hit;
  }
  const match = /^(circle|ellipse|inset|polygon)\((.*)\)(.*)$/.exec(text);
  if (!match) {
    if (key !== null) { if (basicPartsCache.size >= 128) basicPartsCache.clear(); basicPartsCache.set(key, null); }
    return null;
  }
  let [, type, body, box] = match;
  if (box === ' border-box' && prop !== 'shape-outside') box = '';
  let values, fill = '', radiusStart = 0, radiusEnd = 0;
  if (type === 'polygon') {
    const points = CSSP.splitList(body);
    const options = /^(evenodd|nonzero|round)\b/.test(points[0]) ? CSSP.splitTop(points.shift()) : [];
    if (options[0] === 'evenodd') fill = 'evenodd';
    const radius = options.indexOf('round');
    values = [radius < 0 ? '0px' : options[radius + 1]];
    radiusEnd = 1;
    for (const point of points) {
      const pair = CSSP.splitTop(point.trim());
      if (pair.length !== 2) return null;
      values.push(...pair);
    }
  } else if (type === 'inset') {
    const four = ([a, b = a, c = a, d = b]) => [a,b,c,d];
    const [sides, radius = '0px'] = body.split(' round ');
    const [x, y = x] = radius.split(/\s*\/\s*/);
    values = [...four(CSSP.splitTop(sides)), ...four(CSSP.splitTop(x)), ...four(CSSP.splitTop(y))];
    radiusStart = 4;
    radiusEnd = 12;
  } else {
    radiusEnd = type === 'circle' ? 1 : 2;
    const [r, center = '50% 50%'] = body.split(' at ');
    values = [...CSSP.splitTop(r), ...CSSP.splitTop(center)];
    // closest-side and farthest-side have no fixed radius to interpolate.
    if (values.length !== radiusEnd + 2) return null;
  }
  const res = { type, values, fill, box, radiusStart, radiusEnd, explicitCenter: body.includes(' at ') };
  if (key !== null) {
    if (basicPartsCache.size >= 128) basicPartsCache.clear();
    basicPartsCache.set(key, res);
  }
  return res;
};
const coordinatePlan = (from, to, clamp, add) => {
  const x = lengthParts(from), y = lengthParts(to);
  if (!x || !y) return null;
  const percent = from.includes('%') || to.includes('%');
  const combine = add ? (a, b) => a + b : lerp;
  return t => {
    const px = round(combine(x[0], y[0], t), 6), pct = round(combine(x[1], y[1], t), 6);
    if (!percent) return (clamp ? Math.max(0, px) : px) + 'px';
    if (!px) return (clamp ? Math.max(0, pct) : pct) + '%';
    return 'calc(' + pct + '% ' + (px < 0 ? '- ' : '+ ') + Math.abs(px) + 'px)';
  };
};
// A single decoration inset applies to both ends of a line. Keep auto
// when both endpoints are auto. Otherwise resolve it in the element's
// current font and mix the two length-percentage pairs independently.
const insetPlan = (target, pe, from, to, add = false) => {
  if (from === 'auto' && to === 'auto') return () => 'auto';
  const ends = value => {
    if (value !== 'auto') return CSSP.splitTop(value);
    const size = parseFloat($.style(target, 'font-size', pe));
    return [Math.max(1, Math.min(2, size / 20)) + 'px'];
  };
  const x = ends(from), y = ends(to);
  const a = coordinatePlan(x[0], y[0], false, add);
  if (!a || (x.length === 1 && y.length === 1)) return a;
  const b = coordinatePlan(x[1] || x[0], y[1] || y[0], false, add);
  return b && (at => {
    const l = a(at), r = b(at);
    return l === r ? l : l + ' ' + r;
  });
};
// The three individual transform properties use their own identity
// values. Expand missing axes before combining effects or sampling.
const originProperty = k => k === 'transform-origin' || k === 'perspective-origin';
const individual = k => k === 'translate' || k === 'scale' || k === 'rotate' || originProperty(k);
const rotateAxis = args => {
  if (args.length === 0) return axisAngle(null);
  const kind = args.length === 4 ? 'rotate3d' : args.length === 2 ? 'rotate' + args[0] : 'rotate';
  return axisAngle({kind, args});
};
// A computed position is a pair; its keywords do not mix with one.
const offsetPosition = k => k === 'offset-position' || k === 'offset-anchor';
const positionPlan = (from, to, add) => {
  const a = CSSP.splitTop(from), b = CSSP.splitTop(to);
  if (a.length !== 2 || b.length !== 2) return null;
  const x = coordinatePlan(a[0], b[0], false, add), y = coordinatePlan(a[1], b[1], false, add);
  return x && y && (t => x(t) + ' ' + y(t));
};
const addOffsetTurn = (base, extra) => {
  const parts = text => {
    const m = /^(?:(auto|reverse) ?)?(?:(-?[\d.e+-]+)deg)?$/.exec(text);
    return m && {follows: !!m[1], angle: +(m[2] || 0) + (m[1] === 'reverse' ? 180 : 0)};
  };
  const a = parts(base), b = parts(extra);
  if (!a || !b || a.follows !== b.follows) return extra;
  return (a.follows ? 'auto ' : '') + round(a.angle + b.angle, 6) + 'deg';
};
const individualPlan = (k, from, to, add = false) => {
  if (from === 'none' && to === 'none') return () => 'none';
  const a = from === 'none' ? [] : CSSP.splitTop(from);
  const b = to === 'none' ? [] : CSSP.splitTop(to);
  if (k === 'rotate') return turnPlan(rotateAxis(a), rotateAxis(b), add, rotateProperty);
  if (k === 'scale') {
    const vector = ([x = '1', y = x, z = '1']) => [+x, +y, +z];
    const x = vector(a), y = vector(b);
    if (!x.every(Number.isFinite) || !y.every(Number.isFinite)) return null;
    const combine = add ? (a,b) => a * b : lerp;
    return at => {
      const i = round(combine(x[0], y[0], at), 7);
      const j = round(combine(x[1], y[1], at), 7);
      const z = round(combine(x[2], y[2], at), 7);
      return z !== 1 ? i + ' ' + j + ' ' + z : i === j ? str(i) : i + ' ' + j;
    };
  }
  const axes = [0,1,2].map(n => coordinatePlan(a[n] || '0px', b[n] || '0px', false, add));
  if (!axes.every(Boolean)) return null;
  return at => {
    const x = axes[0](at), y = axes[1](at), z = axes[2](at);
    if (z !== '0px') return x + ' ' + y + ' ' + z;
    return y !== '0px' || originProperty(k) ? x + ' ' + y : x;
  };
};
const basicPlan = (prop, from, to, add = false) => {
  const a = basicParts(prop, from), b = basicParts(prop, to);
  if (!a || !b || a.type !== b.type || a.box !== b.box || a.fill !== b.fill || a.values.length !== b.values.length) return null;
  const terms = [];
  for (let i = 0; i < a.values.length; i++) {
    const term = coordinatePlan(a.values[i], b.values[i], i >= a.radiusStart && i < a.radiusEnd, add);
    if (!term) return null;
    terms.push(term);
  }
  return t => {
    const v = terms.map(term => term(t));
    let body;
    if (a.type === 'polygon') {
      const pairs = [];
      for (let i = 1; i < v.length; i += 2) pairs.push(v[i] + ' ' + v[i+1]);
      const prefix = [a.fill, v[0] === '0px' ? '' : 'round ' + v[0]].filter(Boolean).join(' ');
      if (prefix) pairs.unshift(prefix);
      body = pairs.join(', ');
    } else if (a.type === 'inset') {
      body = CSSP.four(v).join(' ');
      const x = CSSP.four(v.slice(4, 8)).join(' '), y = CSSP.four(v.slice(8)).join(' ');
      if (x !== '0px' || y !== '0px') body += ' round ' + x + (x === y ? '' : ' / ' + y);
    } else {
      body = v.slice(0, a.radiusEnd).join(' ');
      const position = v.slice(a.radiusEnd).join(' ');
      if (position !== '50% 50%' || (a.explicitCenter && b.explicitCenter)) body += ' at ' + position;
    }
    return a.type + '(' + body + ')' + a.box;
  };
};
// When one endpoint is shape(), preserve relative SVG commands. A "by"
// command only pairs with another "by", and a "to" with another "to".
const fromSegment = ([cmd, data], index) => {
  const name = cmd.toUpperCase();
  const px = data.map(x => CSSV.numText(x) + 'px');
  if (index === 0) return ['from', ...px];
  if (name === 'Z') return ['close'];
  const mode = cmd === name ? 'to' : 'by';
  if (name === 'A') {
    const arc = ['arc', mode, px[5], px[6], 'of', px[0], px[1]];
    if (data[4]) arc.push('cw');
    if (data[3]) arc.push('large');
    if (data[2]) arc.push('rotate', data[2] + 'deg');
    return arc;
  }
  if (name === 'Q' || name === 'C' || name === 'S') {
    const curve = [name === 'S' ? 'smooth' : 'curve', mode, ...px.slice(-2), 'with', px[0], px[1]];
    if (name === 'C') curve.push('/', px[2], px[3]);
    return curve;
  }
  const verb = {M:'move', L:'line', H:'hline', V:'vline', T:'smooth'}[name];
  return [verb, mode, ...px];
};
const commandList = text => {
  const shape = /^shape\((?:(evenodd|nonzero) )?(.*)\)(.*)$/.exec(text);
  if (shape) return { fill: shape[1] === 'evenodd', box: shape[3], commands: CSSP.splitList(shape[2]).map(CSSP.splitTop) };
  const path = CSSP.pathData(text, false);
  return path && { fill: !!path.fill, box: path.box, commands: path.segments.map(fromSegment) };
};
const arcParts = words => {
  const r = words.indexOf('rotate'), i = words.indexOf('of');
  if (i < 0) return null;
  const x = words[i + 1], y = lengthParts(words[i + 2]) ? words[i + 2] : null;
  return {x, y, cw: +words.includes('cw'), large: +words.includes('large'), angle: r < 0 ? 0 : parseFloat(words[r + 1])};
};
const arcPlan = (a, b) => {
  const u = arcParts(a), v = arcParts(b);
  if (!u || !v) return null;
  // A single radius uses the normalized diagonal. Keep it separate from
  // a pair of radii, which are relative to the width and height.
  const r = coordinatePlan(u.y ? '0px' : u.x, v.y ? '0px' : v.x, false);
  const x = coordinatePlan(u.y ? u.x : '0px', v.y ? v.x : '0px', false);
  const y = coordinatePlan(u.y || '0px', v.y || '0px', false);
  if (!r || !x || !y) return null;
  return t => {
    const angle = round(lerp(u.angle, v.angle, t), 6);
    const pair = t === 0 ? u.y : t === 1 ? v.y : u.y || v.y;
    const out = ['of', pair ? x(t) + ' ' + y(t) : r(t)];
    if (lerp(u.cw, v.cw, t) > 0) out.push('cw');
    if (lerp(u.large, v.large, t) > 0) out.push('large');
    if (angle) out.push('rotate', angle + 'deg');
    return out.join(' ');
  };
};
const commandPlan = (from, to) => {
  const a = commandList(from), b = commandList(to);
  if (!a || !b || a.fill !== b.fill || a.box !== b.box || a.commands.length !== b.commands.length) return null;
  const commands = [];
  for (let i = 0; i < a.commands.length; i++) {
    const x = a.commands[i], y = b.commands[i], arc = x[0] === 'arc';
    if (x[0] !== y[0] || (!arc && x.length !== y.length)) return null;
    const parts = [];
    for (let j = 0; j < (arc ? 4 : x.length); j++) {
      if (x[j] === y[j]) parts.push(x[j]);
      else {
        const coordinate = coordinatePlan(x[j], y[j], false);
        if (!coordinate) return null;
        parts.push(coordinate);
      }
    }
    if (arc) {
      const flags = arcPlan(x, y);
      if (!flags) return null;
      parts.push(flags);
    }
    commands.push(parts);
  }
  return t => {
    const text = commands.map(parts => parts.map(p => typeof p === 'string' ? p : p(t)).join(' '));
    return 'shape(' + (a.fill ? 'evenodd ' : '') + text.join(', ') + ')' + a.box;
  };
};
const pathPlan = (from, to, add = false) => {
  const a = CSSP.pathData(from, true), b = CSSP.pathData(to, true);
  if (!a || !b || a.fill !== b.fill || a.box !== b.box || a.segments.length !== b.segments.length) return null;
  for (let i = 0; i < a.segments.length; i++) if (a.segments[i][0] !== b.segments[i][0]) return null;
  const samples = a.segments.map(([cmd, args]) => [cmd, args.slice()]);
  return t => {
    for (let i = 0; i < samples.length; i++) {
      const [cmd, args] = samples[i], x = a.segments[i][1], y = b.segments[i][1];
      for (let j = 0; j < args.length; j++) {
        const value = add ? x[j] + y[j] : lerp(x[j], y[j], t);
        args[j] = cmd === 'A' && (j === 3 || j === 4) ? +(value >= 0.5) : value;
      }
    }
    return CSSP.pathValue({segments:samples, fill:a.fill, box:a.box});
  };
};
const addShape = (k, base, extra) => {
  if (k === 'offset-path' && base.startsWith('ray(')) {
    const ray = /^ray\((-?[\d.]+)deg(.*)$/;
    const a = ray.exec(base), b = ray.exec(extra);
    if (a && b && a[2] === b[2]) return 'ray(' + (+a[1] + +b[1]) + 'deg' + a[2];
    return extra;
  }
  const plan = base.startsWith('path(') ? pathPlan(base, extra, true) :
    k === 'shape-margin' ? coordinatePlan(base, extra, true, true) : basicPlan(k, base, extra, true);
  return plan ? plan(1) : extra;
};
// Text between a and b at p, or null when the two do not mix.
// A radius is never below zero.
const above0 = t => t.replace(/(^|[\s,(])-\d*\.?\d+(?:e[-+]?\d+)?(?=px|%|s\b|fr\b|\s|,|\)|$)/g, '$10');
// Return undefined for other interpolation types, null for a discrete pair.
const geometryPlan = (prop, a, b) => {
  if (shapeProperty(prop)) {
    if (a.startsWith('shape(') || b.startsWith('shape(')) return commandPlan(a, b);
    if (/^(circle|ellipse|inset|polygon)\(/.test(a)) return basicPlan(prop, a, b);
  } else if (prop !== 'd') return;
  if (a.startsWith('path(') && b.startsWith('path(')) return pathPlan(a, b);
};
// Pair shadow lists by index. The shorter list is padded with transparent
// zero shadows of the corresponding type. Inset and outer shadows cannot
// interpolate with one another, even if other pairs in the list match.
const shadowProperty = p => p === 'text-shadow' || p === 'box-shadow';
const computedPaint = (el, pe, prop, text) => {
  if (shadowProperty(prop)) return COMPUTED.shadow(el, pe, prop, text);
  if (originProperty(prop) || prop === 'mask-position' || prop === 'object-position' && /[a-z]{3}/.test(text) || prop === 'transform' && /(?:\dem\b|\drem\b|\d(?:v[wh]|ex|ch)\b|calc\()/i.test(text))
    return COMPUTED.computeFor(el, pe, prop, text) || text;
  if (text && (prop === 'color' || prop.endsWith('-color') || prop === 'fill' || prop === 'stroke') &&
      (prop === 'accent-color' || /^(?:currentcolor|color-mix\(|(?:color|rgba?|hsla?|hwb|lch|lab|oklch|oklab)\(from\s)/i.test(text)))
    return COMPUTED.computeFor(el, pe, prop, text) || text;
  return text;
};
const colorStop = text => {
  const tokens = CSSV.tokenize(text);
  if (tokens.length !== 1) return null;
  const color = CSSV.readColor(tokens[0]);
  return color && !color.text ? color : null;
};
const modernColors = /^(?:color|oklch|oklab|lch|lab|color-mix)\(/;
const oklabPlan = (from, to) => {
  const a = colorStop(from), b = colorStop(to);
  if (!a || !b) return null;
  return at => {
    if (at === 0) return from;
    if (at === 1) return to;
    const color = CSSV.blend({sp:'oklab'}, a, b, 1-at);
    if (color.a !== null) color.a = Math.max(0, Math.min(1, color.a));
    if (color.c[0] !== null) color.c[0] = Math.max(0, Math.min(1, color.c[0]));
    for (let i=1;i<3;i++) if (Math.abs(color.c[i]) < 1e-7 && color.c[i] !== null) color.c[i] = 0;
    return CSSV.colText(color);
  };
};
const shadowList = (p, value) => {
  if (value === 'none') return [];
  const count = p === 'text-shadow' ? 3 : 4, list = [];
  for (const item of CSSP.splitList(value)) {
    const parts = CSSP.splitTop(item.trim());
    const inset = parts[parts.length-1] === 'inset';
    const color = parts[0];
    if (!color || parts.length !== count + 1 + (inset ? 1 : 0)) return null;
    const lengths = [];
    for (let i=1; i<=count; i++) {
      const t = parts[i], v = parseFloat(t);
      if (!t.endsWith('px') || !Number.isFinite(v)) return null;
      lengths.push(v);
    }
    list.push({color, lengths, inset});
  }
  return list;
};
const shadowPlan = (k, from, to) => {
  const x = shadowList(k, from), y = shadowList(k, to);
  if (!x || !y) return null;
  const count = Math.max(x.length, y.length);
  if (!count) return () => 'none';
  const zero = inset => ({color:'rgba(0, 0, 0, 0)', lengths:[0,0,0,0], inset});
  for (let i=0; i<count; i++) {
    if (!x[i]) x[i] = zero(y[i].inset);
    if (!y[i]) y[i] = zero(x[i].inset);
    if (x[i].inset !== y[i].inset) return null;
    const a = rgba(x[i].color), b = rgba(y[i].color);
    x[i].paint = a && b ? at => mixColor(a,b,at,true) : oklabPlan(x[i].color, y[i].color);
    if (!x[i].paint) return null;
  }
  const size = k === 'text-shadow' ? 3 : 4;
  return at => {
    let result = '';
    for (let i=0; i<count; i++) {
      const a = x[i], b = y[i];
      if (i) result += ', ';
      result += a.paint(at);
      for (let j=0; j<size; j++) {
        const d = lerp(a.lengths[j], b.lengths[j], at);
        result += ' ' + round(j === 2 ? Math.max(0, d) : d, 6) + 'px';
      }
      if (a.inset) result += ' inset';
    }
    return result;
  };
};
const NONNEG_PROP = /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|padding-[a-z-]+|border-(?:top|right|bottom|left)-width|border-.*-radius|border-image-(?:width|outset|slice)|mask-border-(?:width|outset|slice)|row-gap|column-gap|outline-width|column-width|column-height|flex-basis|flex-grow|flex-shrink|interest-delay-(?:start|end)|font-size|font-size-adjust|line-height|border-spacing)$/;
const box4Expand = parts => {
  const [a, b = a, c = a, d = b] = parts;
  return [a, b, c, d];
};
// How far to go from a to b, or their sum.
const mixUnitToken = (a, b, p, nonneg = false, add = false) => {
  if (a === b && !add) return a;
  const join = add ? (x, y) => x + y : (x, y) => x + (y - x) * p;
  const rx = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)([a-z%]*)$/i;
  const ma = rx.exec(a), mb = rx.exec(b);
  if (ma && mb) {
    if (ma[2] === mb[2]) {
      let v = join(+ma[1], +mb[1]);
      if (nonneg && v < 0) v = 0;
      return round(v, 6) + ma[2];
    }
    if ((ma[2] === 'px' || ma[2] === '%') && (mb[2] === 'px' || mb[2] === '%')) {
      const la = lengthParts(a), lb = lengthParts(b);
      if (la && lb) {
        const px = round(join(la[0], lb[0]), 6), pc = round(join(la[1], lb[1]), 6);
        if (px === 0 && pc !== 0) return `${pc}%`;
        return `calc(${pc}% ${px < 0 ? '- ' + (-px) : '+ ' + px}px)`;
      }
    }
    return null;
  }
  const la = lengthParts(a), lb = lengthParts(b);
  if (la && lb) {
    const px = round(join(la[0], lb[0]), 6), pc = round(join(la[1], lb[1]), 6);
    if (px === 0 && pc !== 0) return `${pc}%`;
    return `calc(${pc}% ${px < 0 ? '- ' + (-px) : '+ ' + px}px)`;
  }
  return null;
};
const repeatedList = /^(?:background|mask)-(?:position(?:-[xy])?|size)$/;
const gcdInt = (a, b) => (b ? gcdInt(b, a % b) : a);
const mixRepeatableList = (prop, a, b, p, nonneg = false, add = false) => {
  const la = CSSP.splitList(a), lb = CSSP.splitList(b);
  const n = (la.length * lb.length) / gcdInt(la.length, lb.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    const ta = CSSP.splitTop(la[i % la.length]), tb = CSSP.splitTop(lb[i % lb.length]);
    if (ta.length !== tb.length) return null;
    const item = [];
    for (let j = 0; j < ta.length; j++) {
      const m = mixUnitToken(ta[j], tb[j], p, nonneg, add);
      if (m === null) return null;
      item.push(m);
    }
    out.push(item.join(' '));
  }
  return out.join(', ');
};
// Fixed repeats contribute individual entries. An auto repeat keeps
// its position and repeats only the entries inside its own pattern.
const ruleList = text => {
  const head = [], tail = [];
  let auto = null;
  for (const part of CSSP.splitList(text)) {
    const values = auto ? tail : head;
    if (!part.startsWith('repeat(')) { values.push(part); continue; }
    const items = CSSP.splitList(part.slice(7, -1));
    const count = items.shift();
    if (!items.length) return null;
    if (count === 'auto') { auto = items; continue; }
    // Bound the expanded result even when a short rule names a huge count.
    if (!Number.isInteger(+count) || +count < 1 || values.length + count * items.length > 10000) return null;
    for (let i = 0; i < count; ++i) for (const entry of items) values.push(entry);
  }
  return {head, auto, tail};
};
const ruleProperty = /^(?:row|column)-rule-(?:width|color)$/;
const mixRule = (prop, a, b, p, add = false) => {
  const x = ruleList(a), y = ruleList(b);
  if (!x || !y || !!x.auto !== !!y.auto) return null;
  if (x.auto && (x.head.length !== y.head.length || x.tail.length !== y.tail.length)) return null;
  const color = prop.endsWith('-color');
  const join = (u, v) => {
    if (!u.length) return '';
    const n = u.length * v.length / gcdInt(u.length, v.length);
    if (n > 10000) return null;
    const out = [];
    for (let i = 0; i < n; ++i) {
      const l = u[i % u.length], r = v[i % v.length];
      if (color) {
        const c = rgba(l), d = rgba(r);
        if (c && d) out.push(mixColor(c, d, p, true, add));
        else {
          const plan = !add && oklabPlan(l, r);
          if (!plan) return null;
          out.push(plan(p));
        }
      } else {
        if (!l.endsWith('px') || !r.endsWith('px')) return null;
        const value = add ? parseFloat(l) + parseFloat(r) : lerp(parseFloat(l), parseFloat(r), p);
        // Sample gap widths in whole pixels, retaining fractional endpoints until now.
        out.push(Math.max(0, Math.floor(round(value, 6))) + 'px');
      }
    }
    return out.join(', ');
  };
  const head = join(x.head, y.head);
  if (!x.auto || head === null) return head;
  const auto = join(x.auto, y.auto), tail = join(x.tail, y.tail);
  if (!auto || tail === null) return null;
  return [head, `repeat(auto, ${auto})`, tail].filter(Boolean).join(', ');
};
// Track lists of the same form pair up. In a sum, what doesn't add up is
// the second list's.
const mixTracks = (a, b, p, add = false) => {
  const early = !add && p < 0.5;
  const splitTracks = s => {
    const toks = CSSP.splitTop(s);
    const tracks = [];
    let lead = '';
    for (const t of toks) {
      if (t.startsWith('[')) { lead = lead ? lead + ' ' + t : t; continue; }
      tracks.push([lead, t]);
      lead = '';
    }
    return { tracks, tail: lead };
  };
  const mixTrackVal = (x, y) => {
    if (x === y && !add) return [x, false];
    const fx = /^(-?[\d.eE+-]+)fr$/.exec(x), fy = /^(-?[\d.eE+-]+)fr$/.exec(y);
    if (fx && fy) return [Math.max(0, round(add ? +fx[1] + +fy[1] : lerp(+fx[1], +fy[1], p), 6)) + 'fr', true];
    const mmx = /^minmax\((.+)\)$/.exec(x), mmy = /^minmax\((.+)\)$/.exec(y);
    if (mmx && mmy) {
      const ax = CSSP.splitList(mmx[1]), ay = CSSP.splitList(mmy[1]);
      if (ax.length !== 2 || ay.length !== 2) return null;
      const r0 = mixTrackVal(ax[0].trim(), ay[0].trim()), r1 = mixTrackVal(ax[1].trim(), ay[1].trim());
      if (!r0 && !r1) return null;
      const v0 = r0 ? r0[0] : (early ? ax[0].trim() : ay[0].trim());
      const v1 = r1 ? r1[0] : (early ? ax[1].trim() : ay[1].trim());
      return [`minmax(${v0}, ${v1})`, (r0 && r0[1]) || (r1 && r1[1])];
    }
    const fcx = /^fit-content\((.+)\)$/.exec(x), fcy = /^fit-content\((.+)\)$/.exec(y);
    if (fcx && fcy) {
      const r0 = mixTrackVal(fcx[1].trim(), fcy[1].trim());
      return r0 ? [`fit-content(${r0[0]})`, r0[1]] : null;
    }
    const rpx = /^repeat\(([^,]+),\s*(.+)\)$/.exec(x), rpy = /^repeat\(([^,]+),\s*(.+)\)$/.exec(y);
    if (rpx || rpy) {
      if (!rpx || !rpy || rpx[1].trim() !== rpy[1].trim() || !/^\d+$/.test(rpx[1].trim())) return false;
      const inner = mixTrackList(rpx[2].trim(), rpy[2].trim());
      return inner !== null ? [`repeat(${rpx[1].trim()}, ${inner})`, true] : false;
    }
    const u = mixUnitToken(x, y, p, true, add);
    return u !== null ? [u, true] : null;
  };
  const mixTrackList = (sa, sb) => {
    if (sa === 'none' || sb === 'none' || sa.startsWith('subgrid') || sb.startsWith('subgrid')) return null;
    const pa = splitTracks(sa), pb = splitTracks(sb);
    if (pa.tracks.length !== pb.tracks.length || !pa.tracks.length) return null;
    const out = [];
    for (let i = 0; i < pa.tracks.length; i++) {
      const ln = early ? pa.tracks[i][0] : pb.tracks[i][0];
      const r = mixTrackVal(pa.tracks[i][1], pb.tracks[i][1]);
      if (r === false) return null;
      const mv = r ? r[0] : (early ? pa.tracks[i][1] : pb.tracks[i][1]);
      if (ln) out.push(ln);
      out.push(mv);
    }
    const tail = early ? pa.tail : pb.tail;
    if (tail) out.push(tail);
    return out.join(' ');
  };
  return mixTrackList(a, b);
};
const mixVariations = (a, b, join) => {
  const read = text => {
    if (text === 'normal') return null;
    const m = new Map();
    for (const item of CSSP.splitList(text)) {
      const x = /^"([^"]{4})"\s+(-?(?:\d+\.?\d*|\.\d+))$/.exec(item.trim());
      if (!x) return null;
      m.set(x[1], +x[2]);
    }
    return m;
  };
  const x = read(a), y = read(b);
  if (!x || !y || x.size !== y.size) return null;
  const out = [];
  for (const k of [...x.keys()].sort()) {
    if (!y.has(k)) return null;
    out.push(`"${k}" ${round(join(x.get(k), y.get(k)), 6)}`);
  }
  return out.join(', ');
};
// A corner's two radii, which are the same when only one is said.
const cornerProperty = /^border-(?:top|bottom|start|end)-(?:left|right|start|end)-radius$/;
const mixCorner = (a, b, p, nonneg, add) => {
  const x = CSSP.splitTop(a), y = CSSP.splitTop(b);
  const u = mixUnitToken(x[0], y[0], p, nonneg, add), v = mixUnitToken(x[1] || x[0], y[1] || y[0], p, nonneg, add);
  return u === null || v === null ? null : u === v ? u : u + ' ' + v;
};
// An indent keeps its words when both ends have the same ones.
const mixIndent = (a, b, p, add) => {
  const split = text => { const t = CSSP.splitTop(text); return [t[0], t.slice(1).join(' ')]; };
  const x = split(a), y = split(b);
  if (x[1] !== y[1]) return null;
  const length = mixUnitToken(x[0], y[0], p, false, add);
  return length === null ? null : length + (x[1] && ' ' + x[1]);
};
const mix = (prop, a, b, p) => {
  if (offsetPosition(prop)) {
    const plan = positionPlan(a, b, false);
    return plan && plan(p);
  }
  if (prop === 'offset-distance' || /^(?:column|row)-rule-inset-/.test(prop)) {
    const plan = coordinatePlan(a, b, false, false);
    return plan ? plan(p) : null;
  }
  if (prop === 'object-position') {
    const plan = positionPlan(a, b, false);
    if (plan) return plan(p);
  }
  if (cornerProperty.test(prop)) return mixCorner(a, b, p, true);
  if (prop === 'text-indent') return mixIndent(a, b, p);
  if (ruleProperty.test(prop)) return mixRule(prop, a, b, p);
  if (shadowProperty(prop)) {
    const plan = shadowPlan(prop,a,b);
    return plan && plan(p);
  }
  const shape = geometryPlan(prop, a, b);
  if (shape !== undefined) return shape && shape(p);
  // Weights are kept in quarters.
  if (prop === 'font-weight' && +a && +b) return str(Math.min(1000, Math.max(1, Math.floor(Math.fround(+a * (1 - p) + b * p) * 4) / 4)));
  const t = mixed(prop, a, b, p);
  // An overshooting easing can move a non-negative length or number below zero.
  // Clamp sampled plain components (not calc() terms) before declaration parsing.
  if (t && NONNEG_PROP.test(prop) && t.includes('-') && !t.includes('calc(')) return above0(t);
  if (t === null || prop !== 'clip-path' && prop !== 'shape-outside') return t;
  return t.replace(/\b(?:circle|ellipse)\([^)]*?(?=\)| at )/g, above0).replace(/ round ([^)]*)/g, (m, r) => { const s = above0(r); return /[1-9]/.test(s) ? ' round ' + s : ''; });
};
const mixed = (prop, a, b, p) => {
  if (a === b && !a.startsWith('rgb')) {
    if (a === 'Infinitypx') return '3.35544e+07px';
    if (a === '-Infinitypx') return '-3.35544e+07px';
    return a;
  }
  if (prop === 'fit-tolerance') return mixUnitToken(a, b, p, true);
  // Anchor distances depend on the current containing block and tree
  // scope. Keep both queries live until layout resolves the length.
  if ((a.includes('anchor(') || b.includes('anchor(') || a.includes('anchor-size(') || b.includes('anchor-size(')) &&
      /^(?:top|right|bottom|left|inset-(?:block|inline)-(?:start|end)|(?:min-|max-)?(?:width|height|inline-size|block-size)|margin-(?:top|right|bottom|left))$/.test(prop)) {
    const length = v => /^(?:anchor(?:-size)?|calc|min|max|clamp)\(/.test(v) || lengthParts(v);
    if (length(a) && length(b)) {
      if (p === 0) return a;
      if (p === 1) return b;
      return `calc(${1 - p} * ${a} + ${p} * ${b})`;
    }
  }
  if (prop === 'font-style') { const deg = t => (t === 'normal' ? 0 : t === 'oblique' ? 14 : /^oblique (-?[\d.]+)deg$/.test(t) ? parseFloat(t.slice(8)) : null), x = deg(a), y = deg(b); return x === null || y === null ? null : `oblique ${round(x + (y - x) * p, 6)}deg`; }
  if (prop === 'font-palette') {
    if (p <= 0) return a;
    if (p >= 1) return b;
    const p1 = round((1 - p) * 100, 6), p2 = round(p * 100, 6);
    return p1 === 50 && p2 === 50 ? `palette-mix(in oklab, ${a}, ${b})` : `palette-mix(in oklab, ${a} ${p1}%, ${b} ${p2}%)`;
  }
  if (prop === 'font-variation-settings') {
    return mixVariations(a, b, (x, y) => x + (y - x) * p);
  }
  if (prop.startsWith('--')) { const s = $.registered(prop); if (s === null || s === '*') return null; }
  if (prop === 'list-style-image') return p < 0.5 ? a : b;
  if (/^counter-|^math-depth$|^font-(?:feature|variant)|^quotes$|^content$|^overflow-clip-margin$|^mask-border-source$|^border-image-source$|^background-image$|^mask-image$/.test(prop)) return null;
  if (prop === 'grid-template-columns' || prop === 'grid-template-rows') {
    return mixTracks(a, b, p);
  }
  if (prop === 'aspect-ratio') {
    const parseR = s => {
      const auto = s.startsWith('auto ');
      const rest = auto ? s.slice(5).trim() : s.trim();
      if (rest === 'auto') return null;
      const m = /^([\d.eE+-]+)(?:\s*\/\s*([\d.eE+-]+))?$/.exec(rest);
      if (!m) return null;
      const num = +m[1], den = m[2] !== undefined ? +m[2] : 1;
      return num > 0 && den > 0 ? { auto, r: num / den } : null;
    };
    const ra = parseR(a), rb = parseR(b);
    if (!ra || !rb || ra.auto !== rb.auto) return null;
    // Keyframe ratios interpolate in log space. Keep CSS float precision
    // through layout. Decimal serialization belongs at the CSSOM boundary.
    const start = Math.fround(Math.log(ra.r)), end = Math.fround(Math.log(rb.r));
    const r = Math.fround(Math.exp(start * (1 - p) + end * p));
    return (ra.auto ? 'auto ' : '') + r + ' / 1';
  }
  if (prop === 'clip') {
    const ma = /^rect\((.*)\)$/.exec(a), mb = /^rect\((.*)\)$/.exec(b);
    if (!ma || !mb) return null;
    const pa = ma[1].split(/[,\s]+/).filter(Boolean), pb = mb[1].split(/[,\s]+/).filter(Boolean);
    if (pa.length !== 4 || pb.length !== 4) return null;
    const out = [];
    for (let i = 0; i < 4; i++) {
      if (pa[i] === 'auto' || pb[i] === 'auto') {
        if (pa[i] !== pb[i]) return null;
        out.push('auto');
      } else {
        const m = mixUnitToken(pa[i], pb[i], p, false);
        if (m === null) return null;
        out.push(m);
      }
    }
    return `rect(${out.join(', ')})`;
  }
  if (repeatedList.test(prop)) {
    return mixRepeatableList(prop, a, b, p, prop.endsWith('-size'));
  }
  if (/^(?:mask|border)-border-(?:width|outset|slice)$|^border-image-(?:width|outset|slice)$/.test(prop)) {
    const pa0 = CSSP.splitTop(a), pb0 = CSSP.splitTop(b);
    const fillA = pa0[pa0.length - 1] === 'fill', fillB = pb0[pb0.length - 1] === 'fill';
    if (fillA !== fillB) return null;
    const pa = box4Expand(fillA ? pa0.slice(0, -1) : pa0), pb = box4Expand(fillB ? pb0.slice(0, -1) : pb0);
    const out = [];
    for (let i = 0; i < 4; i++) {
      const m = mixUnitToken(pa[i], pb[i], p, true);
      if (m === null) return null;
      out.push(m);
    }
    return out.join(' ') + (fillA ? ' fill' : '');
  }
  if (prop.startsWith('contain-intrinsic-')) {
    const pa = CSSP.splitTop(a), pb = CSSP.splitTop(b);
    if (pa.length !== pb.length) return null;
    const out = [];
    for (let i = 0; i < pa.length; i++) {
      if (pa[i] === 'auto' || pb[i] === 'auto' || pa[i] === 'none' || pb[i] === 'none') {
        if (pa[i] !== pb[i]) return null;
        out.push(pa[i]);
      } else {
        const m = mixUnitToken(pa[i], pb[i], p, true);
        if (m === null) return null;
        out.push(m);
      }
    }
    return out.join(' ');
  }
  if (prop === 'perspective' && a.endsWith('px') && b.endsWith('px')) return Math.max(0, round(lerp(parseFloat(a), parseFloat(b), p), 6)) + 'px';
  if (prop === 'visibility' || prop === 'content-visibility' && a !== 'auto' && b !== 'auto') return a === 'visible' || b === 'visible' ? (p <= 0 ? a : p >= 1 ? b : 'visible') : null;
  const ca = rgba(a), cb = rgba(b);
  if (ca && cb) return mixColor(ca, cb, p);
  if (modernColors.test(a) || modernColors.test(b)) {
    const plan = oklabPlan(a,b);
    if (plan) return plan(p);
  }
  if (prop === 'filter' || prop === 'backdrop-filter') return mixFilter(a, b, p);
  if (prop === 'transform') {
    const plan = transformPlan(a, b);
    if (plan) return plan(p);
    // A non-invertible matrix has no decomposition. Its coefficients
    // must not fall through to component-wise number interpolation.
    if (/matrix(?:3d)?\(/i.test(a) || /matrix(?:3d)?\(/i.test(b)) return null;
    if (a === 'none') a = stillness(b);
    else if (b === 'none') b = stillness(a);
  }
  if (/-gradient\(/i.test(a) || /-gradient\(/i.test(b)) return null;
  if (a.includes('Infinity') || b.includes('Infinity')) {
    const ir = /^(-?Infinity|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)([a-z%]*)$/i;
    const ma = ir.exec(a), mb = ir.exec(b);
    if (ma && mb && ma[2] === mb[2]) {
      const va = +ma[1], vb = +mb[1];
      let v = p === 0 ? va : p === 1 ? vb : va * (1 - p) + vb * p;
      if (!Number.isFinite(v)) v = v !== v ? 0 : (v > 0 ? 33554400 : -33554400);
      return (v === 33554400 ? '3.35544e+07' : v === -33554400 ? '-3.35544e+07' : round(v, 6)) + ma[2];
    }
  }
  const shape = t => t.replace(NUMBER, '#');
  const sa = shape(a);
  if (sa !== shape(b)) {
    const la = lengthParts(a), lb = lengthParts(b);
    if (!la || !lb) return null;
    return `calc(${round(la[1] + (lb[1] - la[1]) * p, 6)}% + ${round(la[0] + (lb[0] - la[0]) * p, 6)}px)`;
  }
  if (!sa.includes('#')) return null;
  if (prop === 'z-index' || prop === 'order') return str(Math.round(round(lerp(+a, +b, p), 10)));
  if (prop === 'column-count') return str(Math.max(1, Math.round(round(lerp(+a, +b, p), 10))));
  const nums = b.match(NUMBER).map(Number);
  let i = 0;
  const colours = [...a.matchAll(/rgba?\([^)]*\)/g)].map(m => [m.index, m.index + m[0].length]);
  return a.replace(NUMBER, (n, at) => {
    const v = +n + (nums[i++] - +n) * p;
    return colours.some(([s, e]) => at > s && at < e) && v > 1 ? Math.round(v) : round(v, 6);
  });
};
const discrete = (prop, a, b, p) => {
  // Keep the box visible for the full duration of an entry or exit.
  // This is still discrete for deciding whether to start a transition.
  if (prop === 'display' || prop === 'overlay') {
    if (b === 'none') return p < 1 ? a : b;
    if (a === 'none') return p > 0 ? b : a;
  }
  const m = mix(prop, a, b, p);
  return m === null ? (p < 0.5 ? a : b) : m;
};

// -- timing
const DIRECTIONS = ['normal', 'reverse', 'alternate', 'alternate-reverse'], FILLS = ['none', 'forwards', 'backwards', 'both', 'auto'];
const timingOf = (opts, old, set) => {
  const t = old || { delay: 0, endDelay: 0, fill: 'auto', iterationStart: 0, iterations: 1, duration: 'auto', direction: 'normal', easing: 'linear' };
  if (opts == null) return t;
  if (typeof opts !== 'object' && typeof opts !== 'function') opts = { duration: +opts };
  for (const k of Object.keys(t)) {
    let v = opts && opts[k];
    if (v === undefined) continue;
    if (k === 'duration') { if (v !== 'auto' && (typeof v !== 'number' || v < 0 || v !== v)) throw new TypeError('duration must be non-negative or auto'); }
    else if (k === 'iterations') { v = +v; if (v < 0 || v !== v) throw new TypeError('iterationCount must be non-negative.'); }
    else if (k === 'easing') v = keyEasing(v);
    else if (k === 'fill') { if (!FILLS.includes(v)) throw new TypeError(`The provided value '${v}' is not a valid enum value of type FillMode.`); }
    else if (k === 'direction') { if (!DIRECTIONS.includes(v)) throw new TypeError(`The provided value '${v}' is not a valid enum value of type PlaybackDirection.`); }
    else if ((k === 'delay' || k === 'endDelay') && v instanceof G.CSSUnitValue && v.unit === 'percent') {
      v = CSSFACTORIES.percent(v.value);
    } else {
      v = +v;
      if (!Number.isFinite(v) || (k === 'iterationStart' && v < 0)) throw new TypeError('Invalid ' + k);
    }
    t[k] = v;
    if (set) set.add(k);
  }
  return t;
};
// End times are also needed by playState and the wake-up timer. Compute
// them when timing changes, without sampling progress or exposing a copy.
const setEffectTiming = (s, t) => {
  s.timing = t;
  s.ease = easing(t.easing);
  const progress = s.owner?.[MOTION].driven;
  const auto = t.duration === 'auto' || (progress && t.duration === Infinity);
  // Keep the specified percentages for subsequent updates. The public
  // delay fields report only the millisecond part of a relative delay.
  const relStart = typeof t.delay === 'object', relEnd = typeof t.endDelay === 'object';
  const start = relStart && progress ? t.delay.value : 0;
  const end = relEnd && progress ? t.endDelay.value : 0;
  const available = Math.max(0, 100 - start - end);
  s.delay = relStart ? (auto ? start : 0) : t.delay;
  s.endDelay = relEnd ? (auto ? end : 0) : t.endDelay;
  // Infinite repeats cannot fit a finite progress timeline. CSS allows
  // this combination and treats each iteration as having zero duration.
  s.duration = progress && t.iterations === Infinity ? 0 :
    auto ? (progress && t.iterations ? available / t.iterations : 0) : t.duration;
  s.active = s.duration && t.iterations ? s.duration * t.iterations : 0;
  s.end = Math.max(0, s.delay + s.active + s.endDelay);
  s.progressEnd = progress && (relStart || relEnd) ? (auto ? s.end : s.end * available / 100) : s.end;
  s.beforeEdge = Math.max(0, Math.min(s.delay, s.end));
  s.afterEdge = Math.max(0, Math.min(s.delay + s.active, s.end));
};
const reportedTiming = t => ({
  ...t, delay:typeof t.delay === 'number' ? t.delay : 0, endDelay:typeof t.endDelay === 'number' ? t.endDelay : 0,
});
class AnimationEffect {
  constructor() { if (new.target === AnimationEffect) illegal(); }
  get parent() { if (!this[MOTION]) illegal(); return this[MOTION].parent || null; }
  get previousSibling() {
    const s = this[MOTION]; if (!s) illegal();
    const list = s.parent?.[MOTION]?.children;
    if (!list) return null;
    const i = list.indexOf(this);
    return i > 0 ? list[i - 1] : null;
  }
  get nextSibling() {
    const s = this[MOTION]; if (!s) illegal();
    const list = s.parent?.[MOTION]?.children;
    if (!list) return null;
    const i = list.indexOf(this);
    return i >= 0 && i + 1 < list.length ? list[i + 1] : null;
  }
  before(...effects) {
    const s = this[MOTION]; if (!s) illegal();
    if (!s.parent) return;
    const list = s.parent[MOTION].children, i = list.indexOf(this);
    for (const e of effects) { if (!(e instanceof AnimationEffect)) throw new TypeError('Expected an AnimationEffect'); e.remove(); e[MOTION].parent = s.parent; }
    list.splice(i, 0, ...effects);
  }
  after(...effects) {
    const s = this[MOTION]; if (!s) illegal();
    if (!s.parent) return;
    const list = s.parent[MOTION].children, i = list.indexOf(this);
    for (const e of effects) { if (!(e instanceof AnimationEffect)) throw new TypeError('Expected an AnimationEffect'); e.remove(); e[MOTION].parent = s.parent; }
    list.splice(i + 1, 0, ...effects);
  }
  replace(...effects) {
    const s = this[MOTION]; if (!s) illegal();
    if (!s.parent) return;
    const list = s.parent[MOTION].children, i = list.indexOf(this);
    for (const e of effects) { if (!(e instanceof AnimationEffect)) throw new TypeError('Expected an AnimationEffect'); e.remove(); e[MOTION].parent = s.parent; }
    s.parent = null;
    list.splice(i, 1, ...effects);
  }
  remove() {
    const s = this[MOTION]; if (!s) illegal();
    if (!s.parent) return;
    const list = s.parent[MOTION].children, i = list.indexOf(this);
    if (i >= 0) list.splice(i, 1);
    s.parent = null;
  }
  getTiming() {
    if (this[MOTION].cssEase !== undefined) K.motionCheck();
    return reportedTiming(this[MOTION].timing);
  }
  updateTiming(o = {}) {
    const s = this[MOTION];
    const fields = s.cssEase === undefined ? null : new Set(s.override || []);
    const timing = timingOf(o, { ...s.timing }, fields);
    if (fields) s.override = fields;
    const st = s.owner && s.owner[MOTION];
    if (st?.driven && timing.iterations === Infinity) throw new TypeError('Infinite iterations require a time-based timeline');
    const current = st && animNow(st);
    const oldEnd = s.end;
    setEffectTiming(s, timing);
    if (st?.driven && oldEnd !== s.end) {
      // A seek or finish on a progress timeline retains its percentage
      // when the effect duration or the iteration count changes.
      if (oldEnd && s.end) {
        if (st.start !== null) st.start *= s.end / oldEnd;
        if (st.hold !== null) st.hold *= s.end / oldEnd;
      } else if (st.told && st.rate > 0) {
        st.hold = s.end;
        const clock = animClock(st);
        if (clock !== null) st.start = clock - s.end / st.rate;
      }
    }
    if (st) {
      // Changing the duration may move the end across the playhead.
      // Keep that time even when the new boundary is earlier.
      if (!st.driven && current !== null && st.rate > 0 && current >= s.end) st.hold = current;
      animChanged(s.owner, st);
      animSettle(s.owner, st);
    }
  }
  getComputedTiming() {
    if (this[MOTION].cssEase !== undefined) K.motionCheck();
    const s = this[MOTION], t = s.timing, d = s.duration;
    const now = effectNow(s);
    const st = s.owner?.[MOTION];
    if (st?.driven) {
      return { ...reportedTiming(t), fill:t.fill === 'auto' ? 'none' : t.fill,
        startTime:publicTime(st, 0), duration:publicTime(st, t.iterations ? d : 0), activeDuration:publicTime(st, s.active),
        endTime:publicTime(st, s.end), localTime:publicTime(st, now.local),
        progress:now.progress, currentIteration:now.iteration };
    }
    return { ...reportedTiming(t), fill: t.fill === 'auto' ? 'none' : t.fill, duration: d, activeDuration: s.active, endTime: s.end, localTime: now.local, progress: now.progress, currentIteration: now.iteration };
  }
}
tag(AnimationEffect, 'AnimationEffect');
const keyName = k => (k === 'cssFloat' ? 'float' : k === 'cssOffset' ? 'offset' : k.startsWith('--') ? k : kebab(k));
const keyEasing = value => {
  const text = str(value);
  if (text === 'linear' || text === 'ease' || text === 'ease-in' || text === 'ease-out' || text === 'ease-in-out') return text;
  const css = CSSP.parseLonghand('animation-timing-function', text);
  if (!css || !easing(css) || motionList(css).length !== 1) throw new TypeError(`'${text}' is not a valid value for easing`);
  // CSS numeric serialization can round Bézier control points. Preserve
  // their precision through both sampling and timing readback.
  if (css.startsWith('cubic-bezier(') && easing(text)) {
    const values = text.slice(text.indexOf('(') + 1, text.lastIndexOf(')')).split(',').map(Number);
    return 'cubic-bezier(' + values.join(', ') + ')';
  }
  return css;
};
const keyComposite = (value, frame = true) => {
  const c = str(value);
  if (c === 'replace' || c === 'add' || c === 'accumulate' || (frame && c === 'auto')) return c;
  throw new TypeError('Invalid composite operation');
};
const keyOffset = v => {
  if (v == null) return null;
  if ((typeof v === 'object' && 'rangeName' in v) ||
      (typeof v === 'string' && /^\s*(?:cover|contain|entry-crossing|exit-crossing|entry|exit|scroll)\s+/.test(v))) {
    let edge;
    try { edge = rangeBoundary(v, false); } catch { throw new TypeError('Invalid keyframe offset'); }
    if (!edge.name || edge.offset.unit !== 'percent') throw new TypeError('Expected a named percentage');
    return edge;
  }
  let value = v;
  if (typeof value !== 'number') {
    const text = str(value);
    const parts = CSSV.computing({}, () => CSSV.matchAll(CSSV.compile('<number> | <percentage>'), CSSV.tokenize(text)));
    if (!parts) throw new TypeError('Invalid keyframe offset');
    const t = CSSV.join(parts);
    value = t.endsWith('%') ? parseFloat(t) / 100 : +t;
  }
  if (!(value >= 0 && value <= 1)) throw new TypeError('Offsets must be null or in the range [0,1].');
  return value;
};
// Read the Web IDL dictionary members first. The remaining enumerable
// properties must be animatable names before invoking any author getters.
const frameProperty = k => {
  if (k.startsWith('--')) return k.length > 2;
  if (k === 'offset' || k === 'easing' || k === 'composite' || k === 'float' || k.includes('-')) return false;
  const name = keyName(k);
  return CSSP.isProperty(name) && !/^(?:animation(?:-|$)|transition(?:-|$)|contain$|direction$|text-combine-upright$|text-orientation$|unicode-bidi$|will-change$|writing-mode$)/.test(name);
};
const keyInput = f => {
  if (f == null) return {};
  if (typeof f !== 'object' && typeof f !== 'function') throw new TypeError('Keyframes must be objects');
  return f;
};
const keyList = value => typeof value === 'object' && value !== null && typeof value[Symbol.iterator] === 'function' ? [...value] : [value];
const readFrames = input => {
  if (input == null) return [];
  keyInput(input);
  let frames;
  if (input[Symbol.iterator] != null) {
    frames = [];
    for (const entry of input) {
      const f = keyInput(entry);
      const { composite = 'auto', easing = 'linear', offset } = f;
      const out = { composite: keyComposite(composite), easing: str(easing), offset: keyOffset(offset), props: {} };
      for (const k of Object.keys(f).sort()) if (frameProperty(k)) out.props[k] = str(f[k]);
      frames.push(out);
    }
  } else {
    const { composite = 'auto', easing = 'linear', offset } = input;
    const composites = keyList(composite).map(v => keyComposite(v));
    const easings = keyList(easing).map(v => str(v));
    const offsets = keyList(offset).map(keyOffset);
    // Each property's values are spaced independently. At equal computed
    // offsets their declarations share a frame, with no specified offset
    // until the author's offset vector is applied.
    const by = new Map();
    for (const k of Object.keys(input).sort()) {
      if (!frameProperty(k)) continue;
      const vs = keyList(input[k]);
      for (let i=0; i<vs.length; i++) {
        const at = vs.length === 1 ? 1 : i / (vs.length - 1);
        if (!by.has(at)) by.set(at, {});
        by.get(at)[k] = str(vs[i]);
      }
    }
    // Easing parse errors are reported only after reading every property,
    // including easings beyond the number of generated frames.
    for (let i=by.size; i<easings.length; i++) keyEasing(easings[i]);
    frames = [...by].sort((a,b) => a[0]-b[0]).map(([,props], i) => ({
      offset: i < offsets.length ? offsets[i] : null,
      easing: easings.length ? easings[i % easings.length] : 'linear',
      composite: composites.length ? composites[i % composites.length] : 'auto', props
    }));
  }
  let last = -1;
  for (const f of frames) {
    if (f.offset && typeof f.offset === 'object') {
      frames.ranged = true;
      f.at = null;
      f.easing = keyEasing(f.easing);
      continue;
    }
    if (f.offset !== null) {
      if (f.offset < last) throw new TypeError('Offsets must be monotonically non-decreasing.');
      last = f.offset;
    }
    f.at = f.offset;
    f.easing = keyEasing(f.easing);
  }
  spaceOut(frames.ranged ? frames.filter(f => !f.offset?.name) : frames, 'at');
  return frames;
};
const frameText = (k, value) => {
  const name = keyName(k);
  const props = new Map();
  if (!DECLS.declare(props, name, value, false, false)) return null;
  return DECLS.get(props, name);
};
// Range offsets are independent of the spacing of numeric keyframes.
// Keep declaration order for getKeyframes, sorting only the sampled tracks.
const resolveFrameOffsets = s => {
  const st = s.owner?.[MOTION];
  const r = st?.driven && timelineRange(st.timeline);
  const a = r && boundaryPosition(r, st.rangeStart, false);
  const b = r && boundaryPosition(r, st.rangeEnd, true);
  for (const f of s.frames) {
    if (!f.offset?.name) continue;
    const at = r && b > a ? (boundaryPosition(r, f.offset, false) - a) / (b - a) : null;
    if (at !== f.at) {
      f.at = at;
      s.tracks = null;
    }
  }
};
const publicFrame = f => {
  const out = { offset: f.offset?.name ? rangeValue(f.offset) : f.offset, computedOffset: f.at, easing: f.easing, composite: f.composite };
  for (const k of Object.keys(f.props)) {
    const text = frameText(k, f.props[k]);
    if (text !== null) out[frameIDL(k)] = text;
  }
  return out;
};
const animationPseudo = value => {
  if (value == null) return null;
  const raw = str(value), paren = raw.indexOf('(');
  let name = paren < 0 ? lc(raw) : lc(raw.slice(0, paren)) + raw.slice(paren);
  if (/^:(before|after|first-line|first-letter)$/.test(name)) name = ':' + name;
  if (!/^::(before|after|marker|first-line|first-letter|backdrop|placeholder|selection|file-selector-button|checkmark|picker-icon|picker\(select\)(?:::(?:before|after|first-line|first-letter|backdrop))?|(?:highlight|part)\([^)]+\))$/.test(name)) {
    const v = vtParse(raw);
    if (v && raw.startsWith('::')) return vtText([null, ...v]);
    fail('SyntaxError', 'Invalid animation pseudo-element');
  }
  return name;
};
const effectNow = (state, inclusive = false) => {
  const t = state.timing, local = state.owner ? animNow(state.owner[MOTION]) : null;
  if (local === null) return { local, progress: null, iteration: null, phase: 'idle' };
  const d = state.duration, active = state.active;
  const backward = state.owner[MOTION].rate < 0;
  const beforeEdge = state.beforeEdge, afterEdge = state.afterEdge;
  const phase = local < beforeEdge || (backward && local === beforeEdge) ? 'before' : local > afterEdge || (!backward && local === afterEdge) ? 'after' : 'active';
  // A progress timeline cannot scroll past its physical limits. Include
  // an effect boundary coinciding with that limit, even with no fill.
  const owner = state.owner[MOTION];
  if (owner.driven && !inclusive && (local === beforeEdge || local === afterEdge)) {
    const r = timelineRange(owner.timeline);
    if (r) {
      const limit = backward && r[4] !== undefined ? 0 : r[4] ?? r[2];
      inclusive = (backward ? state.delay <= 0 : state.endDelay <= 0) && Math.abs(owner.rate) === 1 &&
        r[0] === limit && Math.abs(boundaryPosition(r, owner.rangeEnd, true) - limit) < 1 / 64;
    }
  }
  const fill = inclusive && (local === beforeEdge || local === afterEdge) ? 'both' :
    t.fill === 'auto' ? 'none' : t.fill;
  let at = null;
  if (phase === 'active') at = local - state.delay;
  else if (phase === 'before') { if (fill === 'backwards' || fill === 'both') at = Math.max(local - state.delay, 0); }
  else if (fill === 'forwards' || fill === 'both') at = Math.max(Math.min(local - state.delay, active), 0);
  if (at === null) return { local, progress: null, iteration: null, phase };
  const overall = (d === 0 ? (phase === 'before' ? 0 : t.iterations) : at / d) + t.iterationStart;
  let simple = overall === Infinity ? t.iterationStart % 1 : overall % 1;
  if (simple === 0 && (phase === 'active' || phase === 'after') && at === active && t.iterations !== 0) simple = 1;
  const iteration = phase === 'after' && t.iterations === Infinity ? Infinity : simple === 1 ? Math.floor(overall) - 1 : Math.floor(overall);
  const odd = iteration % 2 === 1;
  const back = t.direction === 'reverse' || (t.direction === 'alternate' && odd) || (t.direction === 'alternate-reverse' && !odd);
  const directed = back ? 1 - simple : simple;
  return { local, progress: state.ease(directed, phase === 'before' && !back), iteration, phase };
};
const makeEffect = (target, frames, timing, composite = 'replace', pseudo = null) => {
  const e = Object.create(KeyframeEffect.prototype);
  const state = { target: target || null, frames, timing, composite, pseudo, owner: null, tracks: null };
  hide(e, MOTION, state);
  setEffectTiming(state, timing);
  return e;
};
class KeyframeEffect extends AnimationEffect {
  constructor(target, frames = null, opts) {
    super();
    if (!(target instanceof KeyframeEffect)) need(2, arguments, "'KeyframeEffect'");
    if (target instanceof KeyframeEffect) { const s = target[MOTION]; opts = { ...s.timing, composite:s.composite, pseudoElement:target.pseudoElement }; frames = target.getKeyframes().map(f => ({ ...f, computedOffset: undefined })); target = target.target; }
    const state = { target: target || null, frames: readFrames(frames), timing: timingOf(opts), composite: opts && opts.composite !== undefined ? keyComposite(opts.composite, false) : 'replace', iterationComposite: opts && opts.iterationComposite !== undefined ? (['replace', 'accumulate'].includes(str(opts.iterationComposite)) ? str(opts.iterationComposite) : (() => { throw new TypeError('Invalid iterationComposite'); })()) : 'replace', pseudo: animationPseudo(opts && typeof opts === 'object' ? opts.pseudoElement : null), owner: null, tracks: null };
    if (state.pseudo) [state.target, state.pseudo] = effectTarget(state.target, state.pseudo);
    hide(this, MOTION, state);
    setEffectTiming(state, state.timing);
  }
  get target() { return publicEffect(this[MOTION])[0]; }
  set target(t) {
    const s = this[MOTION];
    if (t === publicEffect(s)[0]) return;
    composition = null;
    needSweep = true;
    lastNowClock = NaN;
    if (s.owner && s.owner[MOTION].watching) watchContext(s.owner,null);
    [s.target, s.pseudo] = effectTarget(t, publicEffect(s)[1]);
    s.tracks = null;
    if (s.owner) animChanged(s.owner, s.owner[MOTION]);
  }
  get pseudoElement() { return publicEffect(this[MOTION])[1]; }
  set pseudoElement(value) {
    const s = this[MOTION];
    if (!s) illegal();
    const pe = animationPseudo(value);
    if (pe === publicEffect(s)[1]) return;
    composition = null;
    needSweep = true;
    lastNowClock = NaN;
    [s.target, s.pseudo] = effectTarget(publicEffect(s)[0], pe);
    s.tracks = null;
    if (s.owner) animChanged(s.owner, s.owner[MOTION]);
  }
  get composite() { return this[MOTION].composite; }
  set composite(value) {
    const s = this[MOTION];
    if (!s) illegal();
    value = str(value);
    if (!['add','accumulate','replace'].includes(value)) return;
    if (s.cssEase !== undefined) s.scriptComposite = true;
    if (value !== s.composite) {
      s.composite = value;
      s.tracks = null;
      if (s.owner) animChanged(s.owner, s.owner[MOTION]);
    }
  }
  get iterationComposite() { const s = this[MOTION]; if (!s) illegal(); return s.iterationComposite || 'replace'; }
  set iterationComposite(value) {
    const s = this[MOTION];
    if (!s) illegal();
    value = str(value);
    if (value !== 'replace' && value !== 'accumulate') return;
    s.iterationComposite = value;
  }
  getKeyframes() {
    if (this[MOTION].cssEase !== undefined) K.motionCheck();
    const state = this[MOTION];
    if (state.cssBody != null && state.target && frameRendered(state.target)) return computedKeyframes(state);
    if (state.frames.ranged) resolveFrameOffsets(state);
    return state.frames.map(publicFrame);
  }
  setKeyframes(f) { need(1, arguments, "'setKeyframes' on 'KeyframeEffect'"); this[MOTION].frames = readFrames(f); this[MOTION].cssBody = null; this[MOTION].tracks = null; if (this[MOTION].owner) animChanged(this[MOTION].owner, this[MOTION].owner[MOTION]); }
}
tag(KeyframeEffect, 'KeyframeEffect');
class AnimationNodeList {
  constructor() { illegal(); }
  get length() { const l = this[MOTION]; if (!l) illegal(); return l.length; }
  item(i) { const l = this[MOTION]; if (!l) illegal(); need(1, arguments, "'item' on 'AnimationNodeList'"); return l[toULong(i)] ?? null; }
}
tag(AnimationNodeList, 'AnimationNodeList');
const makeAnimNodeList = arr => {
  const o = Object.create(AnimationNodeList.prototype);
  hide(o, MOTION, arr);
  return new Proxy(o, {
    get(t, k, r) { const i = indexKey(k); return i >= 0 ? arr[i] : Reflect.get(t, k, t); },
    has(t, k) { const i = indexKey(k); return i >= 0 ? i < arr.length : k in t; },
    ownKeys(t) { return [...arr.keys()].map(String).concat(Reflect.ownKeys(t).filter(k => k !== MOTION)); },
    getOwnPropertyDescriptor(t, k) { const i = indexKey(k); if (i >= 0) return i < arr.length ? { value: arr[i], enumerable: true, configurable: true, writable: false } : undefined; return Reflect.getOwnPropertyDescriptor(t, k); },
  });
};
class GroupEffect {
  constructor(children, timing = undefined) {
    need(1, arguments, "'GroupEffect'");
    const list = children == null ? [] : [...children];
    for (const c of list) if (!(c instanceof AnimationEffect)) throw new TypeError('Expected an AnimationEffect');
    const state = { children: list, timing: timingOf(timing), owner: null, parent: null };
    hide(this, MOTION, state);
    setEffectTiming(state, state.timing);
    for (const c of list) { c.remove(); c[MOTION].parent = this; }
    state.nodeList = makeAnimNodeList(list);
  }
  get children() { const s = this[MOTION]; if (!s) illegal(); return s.nodeList; }
  get firstChild() { const s = this[MOTION]; if (!s) illegal(); return s.children[0] || null; }
  get lastChild() { const s = this[MOTION]; if (!s) illegal(); return s.children[s.children.length - 1] || null; }
  clone() { const s = this[MOTION]; if (!s) illegal(); return new GroupEffect(s.children.map(c => c.clone ? c.clone() : new KeyframeEffect(c)), { ...s.timing }); }
  prepend(...effects) {
    const s = this[MOTION]; if (!s) illegal();
    for (const e of effects) { if (!(e instanceof AnimationEffect)) throw new TypeError('Expected an AnimationEffect'); e.remove(); e[MOTION].parent = this; }
    s.children.unshift(...effects);
  }
  append(...effects) {
    const s = this[MOTION]; if (!s) illegal();
    for (const e of effects) { if (!(e instanceof AnimationEffect)) throw new TypeError('Expected an AnimationEffect'); e.remove(); e[MOTION].parent = this; }
    s.children.push(...effects);
  }
}
tag(GroupEffect, 'GroupEffect');
class SequenceEffect extends GroupEffect {
  constructor(children, timing = undefined) { need(1, arguments, "'SequenceEffect'"); super(children, timing); }
  clone() { const s = this[MOTION]; if (!s) illegal(); return new SequenceEffect(s.children.map(c => c.clone ? c.clone() : new KeyframeEffect(c)), { ...s.timing }); }
}
tag(SequenceEffect, 'SequenceEffect');
// property -> [{at, value, ease}], every one with a start and an end.
const treeFunction = /\bsibling-(?:index|count)\(/i;
const registeredFrame = (target, name, text) => {
  const syntax = $.registered(name);
  if (!syntax || !/^<(?:time|resolution|angle|number|integer|percentage|length|length-percentage|color)>[+#]?$/.test(syntax)) return text;
  const tokens = CSSV.tokenize(text), context = COMPUTED.contextOf(target, '');
  const parts = CSSV.computing(context, () => CSSV.withRandProp(name, tokens, () => CSSV.matchAll(CSSV.compile(syntax), tokens)));
  return parts ? CSSV.join(parts) : text;
};
// Apply the composite operation to each endpoint before interpolation.
// Add concatenates filter/transform lists. Accumulation of compatible
// filters adds their differences from the identity.
// Matrix accumulation adds decomposed components relative to their
// identities. A singular matrix falls back to replacing the base.
const accumulateMatrix = (base, extra, target) => {
  let a, b;
  try {
    a = decompose3D(parseTransform(base, target).m);
    b = decompose3D(parseTransform(extra, target).m);
  } catch { return extra; }
  if (!a || !b) return extra;
  const q = combineTurns(a.q, b.q);
  const add = name => a[name].map((n, i) => n + b[name][i]);
  const depth = add('perspective');
  depth[3] -= 1;
  return compose3D(q, add('shear'), depth, add('offset'), add('scale').map(n => n - 1));
};
// Accumulation adds each compatible transform's delta from identity.
// Preserve a shared prefix, pad the shorter list with identity, and
// decompose just the suffix from the first incompatible pair.
const accumulatedOp = (a, b, target) => {
  const k = a.kind;
  if (k.startsWith('rotate') && b.kind.startsWith('rotate')) {
    const turn = rotationPlan(a, b, true);
    return turn ? turn(1) : null;
  }
  if (k.startsWith('matrix') && b.kind.startsWith('matrix')) return accumulateMatrix(a.text, b.text, target);
  if (k !== b.kind) return null;
  if (k === 'perspective') {
    const x = inverseDepth(a), y = inverseDepth(b);
    if (x === null || y === null) return null;
    return x + y ? 'perspective(' + (1 / (x + y)) + 'px)' : 'perspective(none)';
  }
  const scale = k.startsWith('scale'), skew = k.startsWith('skew');
  if (!scale && !skew && !k.startsWith('translate')) return null;
  const args = [];
  for (let i = 0; i < Math.max(a.args.length, b.args.length); i++) {
    const x = transformValue(k, a.args[i]), y = transformValue(k, b.args[i]);
    if (!x || !y) return null;
    if (scale) args.push(str(x[0] + y[0] - 1));
    else if (skew) args.push((x[0] + y[0]) + 'deg');
    else {
      const px = v => v[0] + (v[1] || 'px');
      const plan = coordinatePlan(px(x), px(y), false, true);
      if (!plan) return null;
      args.push(plan(1));
    }
  }
  return k + '(' + args.join(', ') + ')';
};
const accumulateTransforms = (base, extra, target) => {
  const a = transformOps(base), b = transformOps(extra);
  if (!a || !b) return accumulateMatrix(base, extra, target);
  commonOps(a, b);
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (!a[i] || !b[i]) out.push((a[i] || b[i]).text.trim());
    else {
      const pair = accumulatedOp(a[i], b[i], target);
      if (pair === null) {
        const suffix = steps => steps.slice(i).map(s => s.text).join(' ');
        out.push(accumulateMatrix(suffix(a),suffix(b),target));
        break;
      }
      out.push(pair);
    }
  }
  return out.join(' ') || 'none';
};
const compositeValue = (k, base, extra, op, target, pe = '') => {
  if (ruleProperty.test(k)) return mixRule(k, base, extra, 1, true) ?? extra;
  if (individual(k)) {
    const plan = individualPlan(k, base, extra, true);
    return plan ? plan(1) : extra;
  }
  if (k === 'offset-rotate') return addOffsetTurn(base, extra);
  if (offsetPosition(k)) {
    const plan = positionPlan(base, extra, true);
    return plan ? plan(1) : extra;
  }
  if (k === 'text-decoration-inset') {
    const plan = insetPlan(target, pe, base, extra, true);
    return plan ? plan(1) : extra;
  }
  if (shadowProperty(k)) {
    if (base === 'none') return extra;
    if (extra === 'none') return base;
    return base + ', ' + extra;
  }
  if (k === 'filter' || k === 'backdrop-filter' || k === 'transform') {
    if (base === 'none') return extra;
    if (extra === 'none') return base;
    if (op === 'accumulate' && k === 'transform') return accumulateTransforms(base,extra,target);
    if (op === 'accumulate') {
      return mixFilter(base, extra, 1, true) || extra;
    }
    return base + ' ' + extra;
  }
  if (k === 'aspect-ratio') {
    const parseR = s => {
      const auto = s.startsWith('auto ');
      const rest = auto ? s.slice(5).trim() : s.trim();
      const m = /^([\d.eE+-]+)(?:\s*\/\s*([\d.eE+-]+))?$/.exec(rest);
      if (!m) return null;
      const num = +m[1], den = m[2] !== undefined ? +m[2] : 1;
      return num > 0 && den > 0 ? { auto, r: num / den } : null;
    };
    const ra = parseR(base), rb = parseR(extra);
    if (ra && rb && ra.auto === rb.auto) return (ra.auto ? 'auto ' : '') + round(ra.r * rb.r, 6) + ' / 1';
    return extra;
  }
  const c0 = rgba(base), c1 = rgba(extra);
  if (c0 && c1 && !k.startsWith('--')) return addColor(c0, c1);
  if (k === 'stroke-dasharray') return extra;
  if (k === 'font-variation-settings') return mixVariations(base, extra, (x, y) => x + y) ?? extra;
  if (k === 'grid-template-columns' || k === 'grid-template-rows') return mixTracks(base, extra, 1, true) ?? extra;
  if (repeatedList.test(k)) return mixRepeatableList(k, base, extra, 1, k.endsWith('-size'), true) ?? extra;
  if (cornerProperty.test(k)) return mixCorner(base, extra, 1, true, true) ?? extra;
  if (k === 'text-indent') return mixIndent(base, extra, 1, true) ?? extra;
  if (k === 'font-size-adjust' && base.includes(' ')) {
    const x = base.split(' '), y = extra.split(' ');
    return x[0] === y[0] && y.length === 2 ? x[0] + ' ' + round(+x[1] + +y[1], 6) : extra;
  }
  const numbers = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)([a-z%]*)$/i;
  const x = numbers.exec(base), y = numbers.exec(extra);
  if (x && y && x[2] === y[2]) {
    const value = k === 'scale' ? (op === 'add' ? +x[1] * +y[1] : +x[1] + +y[1] - 1) : +x[1] + +y[1];
    return round(value, 6) + x[2];
  }
  if (k.startsWith('--') && op === 'add' && x && /\battr\(/i.test(extra)) {
    return `calc(${base.trim()} + ${extra.trim()})`;
  }
  if (k === 'clip') {
    const ma = /^rect\((.*)\)$/.exec(base), mb = /^rect\((.*)\)$/.exec(extra);
    if (ma && mb) {
      const pa = ma[1].split(/[,\s]+/).filter(Boolean), pb = mb[1].split(/[,\s]+/).filter(Boolean);
      if (pa.length === 4 && pb.length === 4) {
        const out = [];
        let ok = true;
        for (let i = 0; i < 4; i++) {
          if (pa[i] === 'auto' || pb[i] === 'auto') { if (pa[i] !== pb[i]) { ok = false; break; } out.push('auto'); }
          else {
            const xa = numbers.exec(pa[i]), xb = numbers.exec(pb[i]);
            if (xa && xb && xa[2] === xb[2]) out.push(round(+xa[1] + +xb[1], 6) + xa[2]);
            else { ok = false; break; }
          }
        }
        if (ok) return `rect(${out.join(', ')})`;
      }
    }
    return extra;
  }
  if (/^(?:mask|border)-border-(?:width|outset|slice)$|^border-image-(?:width|outset|slice)$/.test(k)) {
    const pa0 = CSSP.splitTop(base), pb0 = CSSP.splitTop(extra);
    const fillA = pa0[pa0.length - 1] === 'fill', fillB = pb0[pb0.length - 1] === 'fill';
    if (fillA === fillB) {
      const pa = box4Expand(fillA ? pa0.slice(0, -1) : pa0), pb = box4Expand(fillB ? pb0.slice(0, -1) : pb0);
      const out = [];
      let ok = true;
      for (let i = 0; i < 4; i++) {
        const xa = numbers.exec(pa[i]), xb = numbers.exec(pb[i]);
        if (xa && xb && xa[2] === xb[2]) out.push(round(Math.max(0, +xa[1] + +xb[1]), 6) + xa[2]);
        else { ok = false; break; }
      }
      if (ok) return out.join(' ') + (fillA ? ' fill' : '');
    }
    return extra;
  }
  if (!k.startsWith('--')) {
    const pa = CSSP.splitTop(base), pb = CSSP.splitTop(extra);
    if (pa.length > 1 && pa.length === pb.length) {
      const out = [];
      let ok = true;
      for (let i = 0; i < pa.length; i++) {
        const xa = numbers.exec(pa[i]), xb = numbers.exec(pb[i]);
        if (xa && xb && xa[2] === xb[2]) out.push(round(+xa[1] + +xb[1], 6) + xa[2]);
        else { const plan = coordinatePlan(pa[i], pb[i], false, true); if (plan) out.push(plan(1)); else { ok = false; break; } }
      }
      if (ok) return out.join(' ');
    }
    // Combine lengths and percentages in their own units. The unit
    // conversion can depend on layout and belongs after composition.
    const plan = coordinatePlan(base, extra, false, true);
    if (plan) return plan(1);
  }
  return extra;
};
const frameLonghands = (s, text, rawProps) => {
  const l = s.pseudo ? $.longhands(s.target, text, pseudoPart(s.pseudo)) : $.longhands(s.target, text);
  const seen = new Map();
  for (let i=0; i<l.length; i+=2) {
    const p = l[i];
    if (/^(?:animation|transition)-/.test(p)) continue;
    let v = l[i+1];
    if (!p.startsWith('--')) v = computedPaint(s.target, s.pseudo || '', p, v);
    else if (/^(?:revert|revert-layer|unset)$/i.test(v)) v = $.style(s.target,p,s.pseudo || '');
    seen.set(p,v);
  }
  if (rawProps) {
    for (const k in rawProps) {
      const p = keyName(k), raw = rawProps[k];
      if (!raw || typeof raw !== 'string') continue;
      if ((p === 'font-style' || p === 'font-weight' || p === 'font-palette' || p === 'font-variation-settings') &&
          /(?:calc|sign|palette-mix|random)\(/i.test(raw)) {
        const cv = COMPUTED.computeFor(s.target, s.pseudo || '', p, raw);
        if (cv) seen.set(p, cv);
      }
      if (/\binfinity\b/i.test(raw) && seen.has(p)) {
        const cur = seen.get(p);
        const m = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)px$/i.exec(cur);
        if (m && Math.abs(+m[1]) >= 33554000) seen.set(p, (+m[1] > 0 ? 'Infinity' : '-Infinity') + 'px');
      }
    }
  }
  // The cascade keeps some shorthands as tokens as well as expanding
  // their native longhands. Reapplying that token after interpolation
  // would overwrite the sampled longhands with a discrete jump.
  for (const [k, v] of [...seen]) if (!k.startsWith('--') && (!COMPUTED.native(k) || (CSSP.SHORTS.has(k) && k !== 'white-space'))) {
    seen.delete(k);
    for (const [p, t] of COMPUTED.keyframed(s.target, k, v, s.pseudo || '')) seen.set(p, t);
  }
  return seen;
};
const frameIDL = p => p === 'float' ? 'cssFloat' : p === 'offset' ? 'cssOffset' :
  p.startsWith('--') ? p : p.replace(/^-webkit-/, 'webkit-').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const frameRendered = el => {
  if (!$.connected(el)) return false;
  for (let n = el; n; n = flatUp(n)) {
    if ($.kind(n) !== 1) continue;
    if ($.style(n, 'display') === 'none') return false;
    const p = $.parent(n);
    if (p && $.kind(p) === 1 && $.shadow(p, false) && !slotOf(n)) return false;
  }
  return true;
};
const frameValue = (target, p, text) => {
  if (p === 'background-size') return COMPUTED.computeFor(target, '', p, text) || text;
  if (p === 'transform') return text.replace(/\btranslate\(([^,()]+),\s*0(?:px)?\)/gi, 'translate($1)');
  if ((p === 'filter' || p === 'backdrop-filter') && text.includes('drop-shadow(')) {
    const parts = filterList(text);
    if (parts && parts.length) return parts.map(([fn, value]) => fn + '(' + value + ')').join(' ');
  }
  return text;
};
// CSS-generated frames expose computed longhands. Preserve distinct
// easings at the same offset, with the last declaration of each property
// winning. This expansion is only needed when script asks for the list.
const computedKeyframes = s => {
  const groups = [], properties = new Map(), owners = new Map();
  let custom = false;
  const base = keyEasing(s.cssEase);
  if (s.frames.ranged) resolveFrameOffsets(s);
  let at;
  for (const f of s.frames) {
    if (at !== f.at) { at = f.at; owners.clear(); }
    const ease = keyEasing(f.easing);
    const range = f.offset?.name;
    const match = groups.findIndex(g => g.easing === ease && g.composite === f.composite &&
      (range ? g.offset?.rangeName === range && g.offset.offset.value === f.offset.percent : g.offset === at));
    let frame;
    if (match < 0) {
      frame = { offset: range ? rangeValue(f.offset) : at, computedOffset: at, easing: ease, composite: f.composite };
      groups.push(frame);
    } else {
      frame = groups[match];
      if (range) groups.push(groups.splice(match, 1)[0]);
    }
    const text = Object.keys(f.props).map(k => k + ':' + f.props[k]).join(';');
    if (!text) continue;
    for (const [p, value] of frameLonghands(s, text)) {
      // Custom declarations contribute to var() resolution and to the
      // list of offsets, but are not exposed as IDL attributes.
      if (p.startsWith('--')) { custom = true; continue; }
      const key = frameIDL(p);
      if (!frameProperty(key)) continue;
      if (!range) {
        const prev = owners.get(key);
        if (prev && prev !== frame) delete prev[key];
        owners.set(key, frame);
      }
      if (at !== null) properties.set(key, p);
      frame[key] = frameValue(s.target, p, value);
    }
  }
  if (!properties.size && !custom && !s.frames.ranged) return [];
  for (const offset of [0, 1]) {
    const edges = groups.filter(f => f.offset === offset);
    let dest = edges.find(f => f.easing === base && (f.composite === 'auto' || f.composite === 'replace'));
    if (custom && !edges.length) {
      dest = {offset, computedOffset:offset, easing:base, composite:'replace'};
      groups.push(dest);
    }
    for (const [key, p] of properties) {
      if (groups.some(f => f[key] !== undefined && f.computedOffset !== null &&
          (offset ? f.computedOffset >= 1 : f.computedOffset <= 0))) continue;
      if (!dest) {
        dest = {offset, computedOffset:offset, easing:base, composite:'replace'};
        groups.push(dest);
      }
      dest[key] = frameValue(s.target, p, underlyingValue(s, p));
    }
  }
  if (!s.frames.ranged) return groups.sort((a,b) => a.offset - b.offset);
  for (const f of groups) if (f.computedOffset === null) f.computedOffset = NaN;
  return groups.sort((a,b) =>
    (!!a.offset?.rangeName - !!b.offset?.rangeName) || a.computedOffset - b.computedOffset);
};
const tracksOf = s => {
  if (s.frames.ranged) resolveFrameOffsets(s);
  if (s.tracks && !s.tracks.detached && (s.tracks.tree === undefined || s.tracks.tree === $.version(true))) return s.tracks;
  // animate() can run before insertion. Resolve the declarations when
  // the target first has a style, so a detached sample cannot cache an
  // empty set of tracks for the rest of the animation.
  if (!$.connected(s.target)) {
    if (s.tracks && s.tracks.detached) return s.tracks;
    const none = [];
    // The target reports its first style once it is watched. Until then
    // this effect has nothing to say and need not be sampled again.
    if (s.owner && live.has(s.owner) && s.target.ownerDocument === G.document) {
      watchContext(s.owner, s.target);
      none.detached = none.stable = true;
      s.tracks = none;
    }
    return none;
  }
  const tracks = new Map();
  let tree = false, local = !!s.pseudo;
  const frames = s.frames.ranged ? s.frames.filter(f => f.at !== null).sort((a,b) => a.at - b.at) : s.frames;
  for (const f of frames) {
    const text = Object.keys(f.props).map(k => `${keyName(k)}:${f.props[k]}`).join(';');
    if (!text) continue;
    if (treeFunction.test(text)) tree = true;
    if (!local && relativeFrame.test(text)) local = true;
    const seen = frameLonghands(s, text, f.props);
    for (const [k, v] of seen) {
      // Normalize equivalent shape commands once, before comparing
      // their control points and interpolating the coordinates.
      if (k === 'interpolate-size') continue;
      if (k === 'text-decoration-inset') local = true;
      let value = k === 'border-shape' || shapeProperty(k) && /^shape\(/i.test(v)
        ? CSSP.parseLonghand(k, v) || v : v;
      if (shapeProperty(k) && COMPUTED.native(k)) value = shapeEndpoint(s.target, k, value);
      if (k === 'transform' && value.includes('%')) local = true;
      if (k.startsWith('--') && (treeFunction.test(value) || (/\(/.test(value) && !/\battr\(/i.test(value)))) value = registeredFrame(s.target, k, value);
      if (k === 'transform' && /\([^()]*\(/.test(value)) value = COMPUTED.computeFor(s.target, s.pseudo || '', k, value) || value;
      const composite = f.composite === 'auto' ? s.composite : f.composite;
      if (composite !== 'replace' && (shapeProperty(k) || k === 'shape-margin')) {
        const base = underlyingValue(s, k);
        value = addShape(k, shapeProperty(k) ? shapeEndpoint(s.target, k, base) : base, value);
      }
      if (composite !== 'replace' && sizingProperty.test(k)) {
        const base = underlyingValue(s, k);
        const add = coordinatePlan(base, value, false, true) || sizePlan(s.target, base, value, true);
        if (add) value = add(1);
      }
      if (!tracks.has(k)) tracks.set(k, []);
      const part = { at: f.at, value, ease: easing(f.easing) };
      if (composite !== 'replace') {
        local = true;
        if (!sizingProperty.test(k) && !shapeProperty(k) && k !== 'shape-margin') {
          part.operation = composite;
          part.specified = value;
          part.value = compositeValue(k, underlyingValue(s,k), value, composite, s.target, s.pseudo || '');
        }
      }
      tracks.get(k).push(part);
    }
  }
  for (const [k, l] of tracks) {
    if (l[0].at > 0 || l[l.length - 1].at < 1) {
      local = true;
      const base = underlyingValue(s, k);
      if (l[0].at > 0) l.unshift({ at: 0, value: base, underlying: true, ease: s.rest || straight });
      if (l[l.length - 1].at < 1) l.push({ at: 1, value: base, underlying: true, ease: straight });
    }
  }
  const list = [...tracks];
  if (tree) list.tree = $.version(true);
  if (s.owner) watchContext(s.owner,local && live.has(s.owner) ? s.target : null);
  list.samples = local || tree ? null : sharedSamples(list);
  const custom = list.some(track => track[0].startsWith('--')), watched = custom && s.owner && live.has(s.owner);
  if (watched) watchRegistered(s.owner);
  list.stable = !tree && (!custom || watched);
  return s.tracks = list;
};
// Identical keyframes often repeat at staggered times. Only share fully
// resolved, linear two-stop declarations with no target-dependent values.
const sampleGroups = new Map();
const sharedSamples = list => {
  const values = [];
  for (const [k, l] of list) {
    if ((k !== 'transform' && k !== 'opacity') || l.length !== 2 ||
        l[0].at !== 0 || l[1].at !== 1 || l[0].ease !== straight) return null;
    values.push(k, l[0].value, l[1].value);
  }
  const key = JSON.stringify(values);
  if (!values.length || key.length > 512) return null;
  let group = sampleGroups.get(key);
  if (group) {
    if (!group.values) group.values = new Map();
    return group;
  }
  if (sampleGroups.size >= 16) {
    for (const g of sampleGroups.values()) g.values = null;
    sampleGroups.clear();
  }
  group = {values:null};
  sampleGroups.set(key, group);
  return group;
};
// Tag transition insets only in the internal declaration string. Maps
// used for interpolation and commitStyles keep ordinary property values.
const transitionInset = k => k === 'top' || k === 'right' || k === 'bottom' || k === 'left';
const sampleInto = (a, out, sample) => {
  const eff = a[MOTION].effect, s = eff && eff[MOTION];
  if (!s || !s.target || (s.pseudo && !pseudoPart(s.pseudo))) return '';
  const { progress } = sample || effectNow(s);
  if (progress === null) return '';
  let text = '';
  const tracks = tracksOf(s);
  const cache = !out && tracks.samples && tracks.samples.values;
  if (cache) {
    const hit = cache.get(progress);
    if (hit !== undefined) return hit;
  }
  for (let j = 0; j < tracks.length; j++) {
    const k = tracks[j][0], l = tracks[j][1];
    let i = 0;
    while (i < l.length - 2 && progress >= l[i + 1].at) i++;
    let x = l[i], y = l[i + 1] || x;
    // The result of earlier effects is the underlying value at this
    // instant. Do not retain a plan tied to it on the resolved segment.
    if (out && (x.underlying || y.underlying || x.operation || y.operation) && out.has(k)) {
      const base = out.get(k);
      const endpoint = f => f.underlying ? base : f.operation ? compositeValue(k, base, f.specified, f.operation, s.target, s.pseudo || '') : f.value;
      x = { at: x.at, ease: x.ease, value: endpoint(x) };
      y = { at: y.at, value: endpoint(y) };
    }
    const p = y.at === x.at ? 1 : (progress - x.at) / (y.at - x.at);
    if (x.plan === undefined) {
      if (k === 'transform') x.plan = transformPlan(x.value, y.value, s.target);
      else if (individual(k)) x.plan = individualPlan(k, x.value, y.value);
      else if (shadowProperty(k)) x.plan = shadowPlan(k, x.value, y.value) || (p => p < .5 ? x.value : y.value);
      else if (modernColors.test(x.value) || modernColors.test(y.value)) x.plan = oklabPlan(x.value,y.value);
      else if (k === 'text-decoration-inset') x.plan = insetPlan(s.target, s.pseudo || '', x.value, y.value);
      else if (k === 'shape-margin') x.plan = coordinatePlan(x.value, y.value, true, false);
      else if (shapeProperty(k) || k === 'd') {
        const plan = geometryPlan(k, x.value, y.value);
        x.plan = plan === null ? (p => p < 0.5 ? x.value : y.value) : plan || null;
      }
      else if (k === 'opacity' && Number.isFinite(+x.value) && Number.isFinite(+y.value)) {
        const from = +x.value, delta = +y.value - from;
        x.plan = p => str(Math.round((from + delta * p) * 1e6) / 1e6);
      } else if (sizingProperty.test(k) && (sizeEndpoint(x.value) || sizeEndpoint(y.value))) {
        x.plan = sizePlan(s.target, x.value, y.value) || (p => p < 0.5 ? x.value : y.value);
      } else x.plan = null;
    }
    const at = x.ease(p);
    // A held effect may be sampled hundreds of times as other elements
    // change. Cache only the last interpolation on this resolved segment.
    // Registered values can change their syntax without changing the text.
    let value;
    if (k.startsWith('--')) value = x.plan ? x.plan(at) : discrete(k, x.value, y.value, at);
    else if (x.sampleAt === at) value = x.sampleValue;
    else {
      value = x.plan ? x.plan(at) : discrete(k, x.value, y.value, at);
      x.sampleAt = at;
      x.sampleValue = value;
    }
    if (out) out.set(k, value);
    else text += (text ? ';' : '') + k + ':' + value +
      (a[MOTION].kind === 'transition' && transitionInset(k) ? ' !important' : '');
  }
  if (cache) {
    if (cache.size >= 128) cache.clear();
    cache.set(progress, text);
  }
  return text;
};

// -- animations
class AnimationPlaybackEvent extends Event {
  constructor(type, init = {}) {
    need(1, arguments, "'AnimationPlaybackEvent'");
    super(type, init);
    hide(this, MOTION, { currentTime: init?.currentTime ?? null, timelineTime: init?.timelineTime ?? null });
  }
  get currentTime() { return this[MOTION].currentTime; }
  get timelineTime() { return this[MOTION].timelineTime; }
}
tag(AnimationPlaybackEvent, 'AnimationPlaybackEvent');
class AnimationTimeline {
  constructor() { if (new.target === AnimationTimeline) illegal(); }
  get currentTime() { return motionNow() - this[MOTION].origin; }
  get duration() { if (!this[MOTION]) illegal(); return null; }
  play(effect = null) {
    if (!this[MOTION]) illegal();
    const a = new Animation(effect, this);
    a.play();
    return a;
  }
}
tag(AnimationTimeline, 'AnimationTimeline');
// Timeline progress is a percentage of the scroll range. Read layout
// directly here because an effect can itself be sampled during layout.
const timelineAxis = axis => {
  axis = axis === undefined ? 'block' : str(axis);
  if (!['block', 'inline', 'x', 'y'].includes(axis)) throw new TypeError('Invalid scroll axis');
  return axis;
};
const horizontalAxis = (el, axis) => {
  if (axis === 'x' || axis === 'y') return axis === 'x';
  const doc = docOf(el);
  if (el === doc.documentElement && doc.body && $.style(doc.body, 'contain') === 'none' &&
      $.style(el, 'contain') === 'none') el = doc.body;
  return (axis === 'inline') === ($.style(el, 'writing-mode') === 'horizontal-tb');
};
const scrollContainer = (el, axis) => {
  if (el === docOf(el).scrollingElement) return $.style(el, horizontalAxis(el, axis) ? 'overflow-x' : 'overflow-y') !== 'clip';
  const display = $.style(el, 'display');
  if (display === 'inline' || display === 'none' || display === 'contents') return false;
  const prop = horizontalAxis(el, axis) ? 'overflow-x' : 'overflow-y';
  const overflow = $.style(el, prop);
  return overflow === 'auto' || overflow === 'scroll' || overflow === 'hidden';
};
const viewSource = (subject, axis, pseudo) => {
  if (!subject || !$.connected(subject) || $.style(subject, 'display') === 'none') return null;
  const doc = docOf(subject);
  if (pseudo && scrollContainer(subject, axis)) return [subject, axis];
  let e = subject;
  while (e) {
    const position = $.style(e, 'position');
    e = position === 'absolute' || position === 'fixed' ? $.metrics(e, 3) : (K.shadows && slotOf(e)) || $.parent(e);
    if (!e || $.kind(e) === 9) break;
    if ($.kind(e) === 11) e = $.hostOf(e);
    if (!e) break;
    // Resolve a logical axis at the nearest scrolling box. If that
    // box clips this axis, keep looking along the same physical axis.
    if (e === doc.scrollingElement) return [e,axis];
    if (axis !== 'x' && axis !== 'y' && (scrollContainer(e, 'x') || scrollContainer(e, 'y'))) {
      axis = horizontalAxis(e, axis) ? 'x' : 'y';
    }
    if (scrollContainer(e, axis)) return [e, axis];
  }
  return [doc.scrollingElement, axis];
};
const timelineElement = el => {
  if (el != null && (!$.isNode(el) || $.kind(el) !== 1)) throw new TypeError('Expected an Element');
  return el ?? null;
};
const viewInsets = input => {
  const values = typeof input === 'string' ? CSSP.splitTop(input.trim()) : Array.isArray(input) ? input : [input];
  if (values.length < 1 || values.length > 2) throw new TypeError('Invalid view inset');
  return values.map(v => {
    if (v === 'auto') return null;
    if (typeof v === 'string') {
      const match = /^([-+]?(?:\d*\.)?\d+)(px|%)$/.exec(v);
      if (match) return [+match[1], match[2] === '%'];
      if (/^(?:calc|min|max|clamp)\(/.test(v)) {
        const {px, percent} = rangeBoundary(v, false);
        return [percent, true, px];
      }
    } else if (v?.to) {
      if (v.unit === 'percent') return [v.value, true];
      return [v.to('px').value, false];
    }
    throw new TypeError('Expected a view inset length or percentage');
  });
};
// Style reads inside a frame must use the same scroll sample, even
// when an effect itself changes the scrollable extent.
let samplingScroll = false;
const timelineRange = line => {
  const s = line[MOTION];
  if (!samplingScroll && !inFrame) return measureTimeline(line);
  if (s.frame !== presented) {
    s.frame = presented;
    s.range = measureTimeline(line);
  }
  return s.range;
};
const measureTimeline = line => {
  const {subject, insets, axis:requested, source, nearest, pseudo} = line[MOTION];
  const part = pseudoPart(pseudo);
  if (pseudo && !subject) {
    // The public source is the originating element. Its generated box
    // has a separate scrollable area and no DOM scroll position setter.
    if (!part || !source || !$.connected(source)) return null;
    const room = $.metrics(source, 9 + part);
    const max = room && room[horizontalAxis(source, requested) ? 0 : 1] / $.zoom(source);
    return max > 0 ? [0,0,max] : null;
  }
  const [el, axis] = insets || nearest ? viewSource(subject || nearest, requested, pseudo) || [] : [source, requested];
  if (!el || !$.connected(el) || !scrollContainer(el, axis)) return null;
  const x = horizontalAxis(el, axis);
  const m = $.metrics(el), zoom = $.zoom(el);
  let size = m[x ? 0 : 1] / zoom;
  const pos = Math.abs(m[x ? 7 : 6]) / zoom;
  const max = m[x ? 4 : 5] / zoom - size;
  if (!subject) return max > 0 ? [pos, 0, max] : null;
  const mode = $.style(el, 'writing-mode');
  const rtl = $.style(el, 'direction') === 'rtl';
  const reversed = x ? (mode === 'horizontal-tb' ? rtl : mode.endsWith('-rl')) : mode !== 'horizontal-tb' && (mode === 'sideways-lr') !== rtl;
  const root = el === docOf(el).scrollingElement;
  // HTML layout supplies the untransformed location and the full travel
  // of sticky boxes. SVG subjects are measured in viewport coordinates.
  const geometry = $.ns(subject) === 0 && $.metrics(subject, (x ? 4 : 5) + 2 * part, root ? null : el);
  if (part && !geometry) return null;
  let start, extent;
  if (geometry) {
    size -= geometry[2] / zoom;
    extent = geometry[1] / zoom;
    const offset = geometry[0] / zoom;
    start = reversed ? size - offset - extent : offset;
  } else {
    const rect = $.rect(subject), side = x ? 0 : 1;
    extent = rect[side + 2];
    const offset = rect[side] - (root ? 0 : $.rect(el)[side] + m[x ? 3 : 2] / zoom);
    start = pos + (reversed ? size - offset - extent : offset);
  }
  let style;
  const inset = i => {
    const v = insets[i % insets.length];
    if (v) return v[1] ? v[0] * size / 100 + (v[2] || 0) : v[0];
    const side = (i === 0) !== reversed ? (x ? 'left' : 'top') : (x ? 'right' : 'bottom');
    return usedScrollPadding(style ??= COMPUTED.style(el, ''), side, size);
  };
  const a = start - size + inset(1), b = start + extent - inset(0);
  if (!geometry) return [pos, a, b, extent, max, a + extent, b - extent];
  const shift = i => (reversed ? -geometry[6-i] : geometry[3+i]) / zoom;
  return [pos, a + shift(0), b + shift(3), extent, max, a + extent + shift(1), b - extent + shift(2)];
};
// Named view ranges are intervals on the same axis as the scroller.
// "contain" starts at the earlier of the two edge alignments even for
// a subject larger than its scrollport.
const timelineInterval = (r, name) => {
  const [,a,b,extent,max,entry,exit] = r;
  if (name === 'scroll') return [0, max];
  if (!extent || !name || name === 'cover') return [a,b];
  const first = Math.min(entry, exit), last = Math.max(entry, exit);
  if (name === 'contain') return [first,last];
  if (name === 'entry') return [a,first];
  if (name === 'exit') return [last,b];
  if (name === 'entry-crossing') return [a,entry];
  if (name === 'exit-crossing') return [exit,b];
  return [a,b];
};
const rangeBoundary = (input, end) => {
  if (input === undefined || input === 'normal') return null;
  let name = '', offset;
  if (typeof input === 'string') {
    const m = /^(?:(cover|contain|entry-crossing|exit-crossing|entry|exit|scroll)\b\s*)?([\s\S]*)$/.exec(input.trim());
    name = m[1] || '';
    if (m[2]) {
      // Evaluate CSS math before converting to the Typed OM sum. Only
      // absolute lengths and percentages can resolve without a target.
      const parts = CSSV.computing({unit:() => undefined}, () =>
        CSSV.matchAll(CSSV.compile('<length-percentage>'), CSSV.tokenize(m[2])));
      if (!parts) throw new TypeError('Expected animation range offset');
      offset = G.CSSNumericValue.parse(CSSV.join(parts));
    }
    else if (!name) throw new TypeError('Expected animation range');
  } else {
    name = input.rangeName ?? '';
    if (name && !/^(?:cover|contain|entry-crossing|exit-crossing|entry|exit|scroll)$/.test(name)) throw new TypeError('Invalid range name');
    offset = input.offset;
  }
  if (offset === undefined) offset = CSSFACTORIES.percent(end ? 100 : 0);
  const parts = offset.toSum('px','percent').values;
  let px = 0, percent = 0;
  for (const part of parts) {
    if (part.unit === 'px') px += part.value;
    else if (part.unit === 'percent') percent += part.value;
    else throw new TypeError('Expected a length or percentage');
  }
  if (!px && (percent || offset.unit !== 'px')) offset = CSSFACTORIES.percent(percent);
  else if (!percent) offset = CSSFACTORIES.px(px);
  return {name, px, percent, offset};
};
const boundaryPosition = (r, item, end) => {
  if (!item) return r[end ? 2 : 1];
  const [a,b] = timelineInterval(r, item.name);
  return a + item.px + (b-a)*item.percent/100;
};
const rangeValue = item => item ? {rangeName:item.name, offset:item.offset} : 'normal';
const changeRange = (a, v, end) => {
  const st = a[MOTION];
  st[end ? 'rangeEnd' : 'rangeStart'] = rangeBoundary(v, end);
  if (!st.paused && st.start !== null && st.driven) {
    st.start = st.rate < 0 ? animEnd(st) : 0;
    st.hold = null;
  }
  if (st.start !== null || st.pending || st.hold !== null) animChanged(a, st);
};
const timelinePercent = (line, st) => {
  const r = timelineRange(line);
  if (r && st && (st.rangeStart || st.rangeEnd)) {
    const start = boundaryPosition(r, st.rangeStart, false), end = boundaryPosition(r, st.rangeEnd, true);
    return end === start ? (r[0] < start ? 0 : 100) : 100 * (r[0] - start) / (end - start);
  }
  return r && r[2] > r[1] ? 100 * (r[0] - r[1]) / (r[2] - r[1]) : null;
};
class ScrollTimeline extends AnimationTimeline {
  constructor(options = {}) {
    super();
    const axis = timelineAxis(options?.axis);
    const el = options?.source;
    const source = el === undefined ? G.document.scrollingElement : timelineElement(el);
    hide(this, MOTION, {axis, source});
  }
  get axis() { return this[MOTION].axis; }
  get source() { const s = this[MOTION]; return s.insets || s.nearest ? viewSource(s.subject || s.nearest, s.axis, s.pseudo)?.[0] ?? null : s.source; }
  get duration() { return CSSFACTORIES.percent(100); }
  get currentTime() {
    const p = timelinePercent(this);
    return p === null ? null : CSSFACTORIES.percent(p);
  }
}
tag(ScrollTimeline, 'ScrollTimeline');
class ViewTimeline extends ScrollTimeline {
  constructor(options = {}) {
    super({axis:options?.axis, source:null});
    this[MOTION].insets = viewInsets(options?.inset ?? 'auto');
    this[MOTION].subject = timelineElement(options?.subject);
  }
  get subject() { return this[MOTION].subject; }
  getCurrentTime(name = 'cover') {
    const r = timelineRange(this);
    if (!r || r[2] <= r[1] || !/^(?:cover|contain|entry-crossing|exit-crossing|entry|exit|scroll)$/.test(name)) return null;
    const [a,b] = timelineInterval(r, name);
    return b > a ? CSSFACTORIES.percent(100 * (r[0] - a) / (b - a)) : null;
  }
  get startOffset() { const r = timelineRange(this); return r && CSSFACTORIES.px(r[1]); }
  get endOffset() { const r = timelineRange(this); return r && CSSFACTORIES.px(r[2]); }
}
tag(ViewTimeline, 'ViewTimeline');
class DocumentTimeline extends AnimationTimeline {
  constructor(options = {}) {
    super();
    const origin = +(options?.originTime ?? 0);
    if (!Number.isFinite(origin)) throw new TypeError('Invalid timeline origin');
    hide(this, MOTION, { origin });
  }
}
tag(DocumentTimeline, 'DocumentTimeline');
const timeline = new DocumentTimeline();
const deferred = () => { const d = {}; d.promise = new Promise((y, n) => { d.resolve = y; d.reject = n; }); d.promise.catch(() => {}); return d; };
// A play or pause request stays pending through the current task. Batch
// playheads on the same timeline before resolving their ready promises.
const waitingPlayback = new Set();
let playbackQueued = false;
const becomeReady = (a, abort = false) => {
  const st = a[MOTION];
  if (!st.pending) return;
  waitingPlayback.delete(a);
  st.pending = false;
  st.autoAlign = false;
  st.readyDone = true;
  if (abort) {
    if (st.ready) st.ready.reject(new DOMException('The operation was aborted.', 'AbortError'));
    st.ready = null;
  } else if (st.ready) st.ready.resolve(a);
};
const applyPendingRate = st => {
  if (st.nextRate === undefined) return;
  st.rate = st.nextRate;
  st.nextRate = undefined;
};
const completePlayback = (onlyDriven = false) => {
  if (!onlyDriven) playbackQueued = false;
  if (K.renderHeld) return;
  if (!waitingPlayback.size) return;
  for (const a of [...waitingPlayback]) {
    const st = a[MOTION];
    if (onlyDriven && !st.driven) continue;
    const clock = animClock(st);
    if (clock === null && st.pending && st.driven) continue;
    waitingPlayback.delete(a);
    if (clock === null || !st.pending) continue;
    if (st.paused) {
      if (st.hold === null) st.hold = (clock - (st.start ?? 0)) * st.rate;
      st.start = null;
    }
    // A rate change can be pending while the old start time is still
    // resolved. Sample with the old rate at readiness, not request time.
    if (!st.driven && !st.paused && st.nextRate !== undefined && st.hold === null && st.start !== null)
      st.hold = (clock - st.start) * st.rate;
    applyPendingRate(st);
    if (!st.paused) {
      if (st.driven && st.autoAlign) st.start = st.rate < 0 ? animEnd(st) : 0;
      else if (st.hold !== null || st.start === null) st.start = clock - (st.rate ? st.hold / st.rate : 0);
      if (st.driven && st.autoAlign) st.hold = null;
      st.autoAlign = false;
      if (st.driven && st.rate === 0) st.hold = 0;
      if (st.rate && (st.rate > 0 ? st.hold < animEnd(st) : st.hold > 0)) st.hold = null;
    }
    becomeReady(a);
    activate(a);
    animSettle(a, st);
  }
  checked = sampledVersion = -1;
  K.motion();
};
const requestPlayback = a => {
  const st = a[MOTION];
  if (!st.pending) { st.pending = true; st.ready = null; st.readyDone = false; }
  if (!st.timeline) { waitingPlayback.delete(a); return; }
  waitingPlayback.add(a);
  if (!playbackQueued) { playbackQueued = true; setTimeout(completePlayback, 0); }
};
// The sampling path works in local effect time. Public scroll-driven
// playheads and the timeline itself use percentages.
// The playhead advances over the attachment range, while percentages
// exposed by Animation refer to the full length of its timeline.
const attachment = st => {
  if (!st.rangeStart && !st.rangeEnd) return null;
  const r = timelineRange(st.timeline);
  if (!r || r[2] <= r[1]) return null;
  const a = boundaryPosition(r, st.rangeStart, false);
  const b = boundaryPosition(r, st.rangeEnd, true);
  return [(a - r[1]) / (r[2] - r[1]), (b - a) / (r[2] - r[1])];
};
const progressScale = st => (animEnd(st) || 100) / 100;
const rangeScale = st => {
  const s = st.effect?.[MOTION];
  const relative = s?.end && s.progressEnd !== undefined ? s.progressEnd / s.end : 1;
  return Math.max(0, attachment(st)?.[1] ?? 1) * relative;
};
const publicTime = (st, n) => n === null || !st.driven ? n : CSSFACTORIES.percent(n / progressScale(st) * rangeScale(st));
const toLocalTime = (st, v) => {
  if (!st.driven) {
    if (v instanceof G.CSSNumericValue) {
      // A time-valued Typed OM expression must convert to milliseconds;
      // dimensionless numbers are also accepted as milliseconds.
      try { return G.CSSNumericValue.prototype.to.call(v, 'ms').value; }
      catch { return G.CSSNumericValue.prototype.to.call(v, 'number').value; }
    }
    const value = +v;
    if (!Number.isFinite(value)) throw new TypeError('Expected finite animation time');
    return value;
  }
  if (v?.unit !== 'percent') throw new TypeError('Expected percentage time');
  return v.value * progressScale(st) / (rangeScale(st) || 1);
};
const animClock = st => {
  if (st.timeline === timeline) return motionNow();
  if (st.driven) {
    const pct = timelinePercent(st.timeline, st);
    const s = st.effect?.[MOTION];
    if (pct === null) return null;
    if (s?.end && s.progressEnd !== s.end) {
      return s.progressEnd ? pct * progressScale(st) * s.end / s.progressEnd : s.end;
    }
    return pct * progressScale(st);
  }
  return st.timeline?.currentTime ?? null;
};
const animNow = st => {
  if (st.hold !== null) return st.hold;
  if (st.start === null || !st.timeline) return null;
  const clock = animClock(st);
  return clock === null ? null : (clock - st.start) * st.rate;
};
const animEnd = st => (st.effect ? st.effect[MOTION].end : 0);
const animPlayState = (st, sampled = undefined) => {
  if (st.paused) return 'paused';
  const t = sampled === undefined ? animNow(st) : sampled;
  if (t === null) return st.start === null && !st.pending ? 'idle' : 'running';
  if (st.start === null && !st.pending) return 'paused';
  const rate = st.nextRate ?? st.rate;
  return (rate > 0 && t >= animEnd(st)) || (rate < 0 && t <= 0) ? 'finished' : 'running';
};
const animChanged = (self, st) => {
  checked = sampledVersion = -1;
  activate(self);
  // A paused seek cannot introduce an earlier deadline. Reconcile
  // the timer once when the pending effects are sampled together.
  if (!st.paused && !moving) K.motionSoon();
};
// Time passes unnoticed for what CSS moves while its element is skipped.
const unseenMotion = st => {
  if (st.kind === 'script' || st.gone || !st.target || !$.skips()) return false;
  const n = ownNode(st.target) ? $.parent(st.target) : st.target;
  return !!n && $.connected(n) && !!$.locked(n, true);
};
const animSettle = (self, st, explicit = false) => {
  let sampled;
  // hold at the edges, and say when it is over
  if (st.start !== null && st.timeline && !st.paused && !(st.driven && st.pending) && st.rate !== 0) {
    const clock = animClock(st);
    if (clock === null) return;
    const now = (clock - st.start) * st.rate, end = animEnd(st);
    // A seek past the boundary keeps the explicitly requested time. A
    // running animation reaching that boundary holds the boundary itself.
    if (st.rate > 0 && now >= end) st.hold = st.hold === null ? end : Math.max(end, st.hold);
    else if (st.rate < 0 && now <= 0) st.hold = st.hold === null ? 0 : Math.min(0, st.hold);
    else st.hold = null;
    // The internal document clock cannot change within this step. Keep
    // custom/progress timeline reads on their established path.
    if (st.timeline === timeline) sampled = st.hold ?? now;
  }
  if (st.paused || (st.pending && st.autoAlign) || animPlayState(st, sampled) !== 'finished') {
    if (st.told) { st.told = false; st.finished = null; }
    return;
  }
  if (st.told || (!explicit && st.settling)) return;
  if (st.unseen = !explicit && unseenMotion(st)) return;
  // A later seek in this task can undo the finish. Defer the promise
  // and event together, except for an explicit call to finish().
  const settle = () => {
    st.settling = false;
    if (st.told || (st.pending && st.autoAlign) || animPlayState(st) !== 'finished') return;
    if (st.pending && !(explicit && st.driven)) {
      const clock = animClock(st);
      if (clock === null) return;
      const local = animNow(st);
      applyPendingRate(st);
      st.start = clock - local / st.rate;
      becomeReady(self);
    }
    st.told = true;
    if (st.finished) st.finished.resolve(self);
    const at = publicTime(st, animNow(st)), when = st.timeline?.currentTime ?? null;
    const dispatch = () => fire(self, new AnimationPlaybackEvent('finish', { currentTime: at, timelineTime: when }));
    if (st.driven && !explicit) queueMicrotask(dispatch);
    else setTimeout(dispatch, 0);
  };
  if (explicit) settle();
  else { st.settling = true; queueMicrotask(settle); }
};
// Reassigning an effect severs the link to the original @keyframes.
// Subsequent edits to that rule must not replace the script's effect.
const disownCssEffect = effect => {
  const s = effect[MOTION];
  if (s.cssEase === undefined) return;
  s.cssBody = null;
  s.cssEase = undefined;
};
class Animation extends EventTarget {
  constructor(effect = null, line) {
    super();
    const st = {
      seq: ++animationSeq, effect: null, start: null, hold: null, rate: 1, paused: false, pending: false, kind: 'script', phase: 'idle', iteration: 0, told: false,
      ready: null, readyDone: true, finished: null, timeline: line === undefined ? timeline : line,
      driven: line instanceof ScrollTimeline,
      id: '', replaceState: 'active', dirty: true, lastClock: NaN, lastLocal: NaN, lastText: undefined,
    };
    hide(this, MOTION, st);
    this.effect = effect;
  }
  get id() { return this[MOTION].id; }
  set id(value) { this[MOTION].id = str(value); }
  get rangeStart() { return rangeValue(this[MOTION].rangeStart); }
  set rangeStart(v) { changeRange(this, v, false); this[MOTION].scriptRangeStart = true; }
  get rangeEnd() { return rangeValue(this[MOTION].rangeEnd); }
  set rangeEnd(v) { changeRange(this, v, true); this[MOTION].scriptRangeEnd = true; }
  get trigger() { if (!this[MOTION]) illegal(); return this[MOTION].trigger || null; }
  set trigger(value) { if (!this[MOTION]) illegal(); this[MOTION].trigger = value ?? null; }
  get effect() { return this[MOTION].effect; }
  set effect(e) {
    const st = this[MOTION];
    if (e === st.effect) return;
    if (e != null && !(e instanceof AnimationEffect)) throw new TypeError('Expected an AnimationEffect');
    // A new animation is not in the composition yet.
    if (st.effect || pendingEffects.has(this) || e && e[MOTION].owner) {
      composition = null;
      needSweep = true;
      lastNowClock = NaN;
    }
    if (st.watching) watchContext(this, null);
    if (st.effect) {
      st.effect[MOTION].tracks = null;
      st.effect[MOTION].owner = null;
      if (st.driven) setEffectTiming(st.effect[MOTION], st.effect[MOTION].timing);
      disownCssEffect(st.effect);
    }
    st.effect = e || null;
    st.lastClock = NaN;
    st.dirty = true;
    dirtyEffects.add(this);
    if (e) {
      const prev = e[MOTION].owner;
      if (prev && prev !== this) {
        if (prev[MOTION].heldTarget) resumeTarget(prev[MOTION].heldTarget);
        if (prev[MOTION].watching) watchContext(prev, null);
        prev[MOTION].effect = null;
        disownCssEffect(e);
        prev[MOTION].dirty = true;
        dirtyEffects.add(prev);
        animSettle(prev, prev[MOTION]);
        e[MOTION].tracks = null;
      }
      e[MOTION].owner = this;
      if (st.driven) setEffectTiming(e[MOTION], e[MOTION].timing);
    }
    if (st.start !== null || st.hold !== null) animChanged(this, st);
  }
  get timeline() {
    const line = this[MOTION].timeline;
    return line?.[MOTION]?.unresolved ? null : line;
  }
  set timeline(t) {
    const st = this[MOTION];
    if (st.kind === 'css' && !moving) st.scriptTimeline = true;
    if (t === st.timeline) return;
    const wasDriven = st.driven;
    const changingProgress = wasDriven || t instanceof ScrollTimeline;
    const current = changingProgress || !t ? animNow(st) : null;
    const previousEnd = animEnd(st);
    if (!t) st.cancelTime = current;
    st.timeline = t;
    st.driven = t instanceof ScrollTimeline;
    composition = null;
    if (wasDriven !== st.driven && st.effect) setEffectTiming(st.effect[MOTION], st.effect[MOTION].timing);
    if (changingProgress) {
      // Preserve the fraction of the effect for a paused animation or
      // when returning to elapsed time. Running progress animations
      // align to the new scroll position on the next sample.
      const nextEnd = animEnd(st);
      const saved = current === null ? null : previousEnd && Number.isFinite(nextEnd)
        ? current / previousEnd * nextEnd : 0;
      if (st.driven && !st.paused && (st.start !== null || st.pending)) {
        st.autoAlign = true;
        st.start = null;
        st.hold = st.timeline[MOTION].unresolved ? null : saved;
        requestPlayback(this);
      } else if (current !== null) {
        st.autoAlign = false;
        st.hold = saved;
        st.start = null;
        if (!st.paused && t && st.rate && saved !== null) {
          const clock = animClock(st);
          if (clock !== null) {
            st.start = clock - saved / st.rate;
            st.hold = null;
          }
        }
      }
    }
    if (st.pending) requestPlayback(this);
    st.lastClock = NaN; st.dirty = true; dirtyEffects.add(this); lastNowClock = NaN;
    if (st.start !== null || st.hold !== null) animChanged(this, st);
  }
  get startTime() {
    const st = this[MOTION];
    if (st.start === null || !st.driven) return st.start;
    const [base, span] = attachment(st) || [0, 1];
    return CSSFACTORIES.percent(base * 100 + st.start / progressScale(st) * span);
  }
  set startTime(v) {
    const st = this[MOTION], paused = st.paused;
    let start = v === null ? null : toLocalTime(st, v);
    if (start !== null && st.driven) {
      const [base, span] = attachment(st) || [0, 1];
      start -= base * 100 * progressScale(st) / (span || 1);
    }
    const current = v === null ? animNow(st) : null;
    applyPendingRate(st);
    becomeReady(this);
    if (v === null) {
      st.hold = current;
      st.start = null;
      st.paused = st.hold !== null;
    } else {
      st.start = start; st.hold = null; st.paused = false;
      // An explicit start-time seek can place the playhead beyond an
      // endpoint. Hold that exact position instead of clamping it on the next tick.
      if (st.driven || st.rate !== 0) {
        const t = animNow(st);
        if (t !== null && (st.rate > 0 ? t >= animEnd(st) : t <= 0)) st.hold = t;
      }
    }
    if (st.kind === 'css' && paused !== st.paused) st.scriptPlay = true;
    animChanged(this, st);
    if (!st.driven) animSettle(this, st);
  }
  get currentTime() { return publicTime(this[MOTION], animNow(this[MOTION])); }
  set currentTime(v) {
    const st = this[MOTION];
    if (v === null) { if (animNow(st) !== null) throw new TypeError('currentTime may not be changed from resolved to unresolved'); return; }
    v = toLocalTime(st, v);
    st.autoAlign = false;
    const clock = !st.paused && st.start !== null && st.rate ? animClock(st) : null;
    if (clock !== null) {
      st.start = clock - v / st.rate;
      st.hold = (st.rate > 0 ? v >= animEnd(st) : v <= 0) ? v : null;
    } else {
      st.hold = v;
      if (st.driven) st.start = null;
    }
    if (st.paused) { st.start = null; applyPendingRate(st); becomeReady(this); }
    animChanged(this, st); animSettle(this, st);
  }
  get playbackRate() { return this[MOTION].rate; }
  set playbackRate(v) {
    const st = this[MOTION], t = animNow(st), old = st.rate;
    st.rate = +v;
    st.nextRate = undefined;
    if (st.driven) {
      if (st.start !== null && !st.paused) {
        if ((old < 0) !== (st.rate < 0)) st.start = animEnd(st) - st.start;
        st.hold = null;
      }
      animChanged(this, st);
    } else if (t !== null) this.currentTime = t;
  }
  get playState() { if (this[MOTION].kind !== 'script') K.motionCheck(); return animPlayState(this[MOTION]); }
  get pending() { if (this[MOTION].kind === 'css') K.motionCheck(); return this[MOTION].pending; }
  get replaceState() { return this[MOTION].replaceState; }
  get overallProgress() {
    const st = this[MOTION], time = animNow(st);
    if (!st.effect || time === null) return null;
    const end = animEnd(st);
    if (time < 0 || end === Infinity) return 0;
    return !end || time >= end ? 1 : time / end;
  }
  get ready() {
    const st = this?.[MOTION];
    if (!st) return Promise.reject(new TypeError('Illegal invocation'));
    if (st.kind === 'css') K.motionCheck();
    if (!st.ready) st.ready = st.readyDone ? { promise: Promise.resolve(this), resolve() {}, reject() {} } : deferred();
    return st.ready.promise;
  }
  get finished() {
    const st = this?.[MOTION];
    if (!st) return Promise.reject(new TypeError('Illegal invocation'));
    if (!st.finished) st.finished = st.told ? { promise: Promise.resolve(this), resolve() {}, reject() {} } : deferred();
    return st.finished.promise;
  }
  play() {
    const st = this[MOTION], end = animEnd(st);
    const previous = animNow(st), rate = st.nextRate ?? st.rate;
    let t = previous;
    if (rate >= 0 && (t === null || t < 0 || t >= end)) t = 0;
    else if (rate < 0 && (t === null || t <= 0 || t > end)) { if (end === Infinity) fail('InvalidStateError', "Failed to execute 'play' on 'Animation': Cannot play reversed Animation with infinite target effect end."); t = end; }
    if (st.kind === 'css' && !moving) st.scriptPlay = true;
    if (!st.driven && previous === t && !st.paused &&
        (st.pending || st.nextRate === undefined && st.start !== null && animPlayState(st) === 'running')) return;
    if (st.gone && !st.free) {
      st.free = true;
      st.group = undefined;
      st.index = 0;
      st.seq = ++animationSeq;
    }
    // Aborting a pending pause without a seek keeps the running clock.
    const keepStart = !st.driven && previous === t &&
      (st.paused ? st.pending : st.nextRate !== undefined) &&
      st.start !== null && st.hold === null;
    st.paused = false;
    if (!keepStart) {
      st.start = null;
      // A scroll timeline keeps its last sample until the pending play
      // aligns to the range. On first play that sample is unresolved.
      st.hold = st.driven ? previous : t;
    }
    if (st.driven) st.autoAlign = true;
    requestPlayback(this);
    animChanged(this, st);
    animSettle(this, st);
  }
  pause() {
    const st = this[MOTION];
    let t = animNow(st);
    if (t === null) {
      t = st.rate >= 0 ? 0 : animEnd(st);
      if (t === Infinity) fail('InvalidStateError', 'Cannot pause a reversed infinite animation at its end.');
    }
    if (st.kind === 'css' && !moving) st.scriptPlay = true;
    if (st.paused) return;
    if (st.driven) {
      st.hold = null;
      st.autoAlign = false;
    } else if (st.start === null) {
      st.hold = t;
    }
    st.paused = true;
    requestPlayback(this);
    animChanged(this, st); animSettle(this, st);
  }
  finish() {
    const st = this[MOTION], end = animEnd(st);
    const rate = st.nextRate ?? st.rate;
    if (!rate || (rate > 0 && end === Infinity)) fail('InvalidStateError', "Failed to execute 'finish' on 'Animation': Cannot finish Animation with an infinite target effect end.");
    applyPendingRate(st);
    const clock = animClock(st);
    if (!st.driven || clock !== null) becomeReady(this);
    const t = st.rate > 0 ? end : 0;
    st.autoAlign = false;
    st.paused = false; st.start = clock === null ? null : clock - t / st.rate; st.hold = t;
    animChanged(this, st); animSettle(this, st, true);
    K.motionNow();
  }
  cancel() {
    const st = this[MOTION];
    if (st.kind === 'css') st.scriptPlay = true;
    st.cancelTime = animNow(st);
    applyPendingRate(st);
    becomeReady(this, true);
    if (animNow(st) !== null || st.start !== null) {
      if (st.finished) st.finished.reject(new DOMException('The user aborted a request.', 'AbortError'));
      st.finished = null;
      const ev = new AnimationPlaybackEvent('cancel', { currentTime: null, timelineTime: st.timeline?.currentTime ?? null });
      setTimeout(() => fire(this, ev), 0);
    }
    st.start = st.hold = null; st.paused = false; st.told = false;
    if (st.dropped) st.dropped();
    activate(this);
    K.motionNow();
  }
  reverse() {
    const st = this[MOTION];
    if (animClock(st) === null) fail('InvalidStateError', 'Inactive timeline');
    const before = st.nextRate, override = st.scriptPlay;
    const wasRunning = !st.driven && animPlayState(st) === 'running';
    st.nextRate = -(before ?? st.rate) || 0;
    try {
      this.play();
    } catch (error) {
      st.nextRate = before;
      throw error;
    }
    if (wasRunning) st.scriptPlay = override;
  }
  updatePlaybackRate(r) {
    if (!this[MOTION]) illegal();
    need(1, arguments, "'updatePlaybackRate' on 'Animation'");
    const st = this[MOTION];
    if (st.driven && !st.pending && animPlayState(st) === 'finished') {
      st.hold = animNow(st);
      st.rate = +r;
      if (st.rate) st.start = animClock(st) - st.hold / st.rate;
      animChanged(this, st);
      return;
    }
    if (st.pending) { st.nextRate = +r; return; }
    const current = animNow(st);
    if (current !== null && animPlayState(st) === 'running') {
      st.nextRate = +r;
      if (st.driven) st.hold = current;
      requestPlayback(this);
      return;
    }
    this.playbackRate = r;
  }
  persist() {
    const st = this[MOTION], restore = st.replaceState === 'removed';
    st.replaceState = 'persisted';
    if (restore) { $.stir(); live.add(this); composition = null; animChanged(this, st); }
  }
  commitStyles() {
    if (!this[MOTION]) illegal();
    const s = this.effect && this.effect[MOTION];
    if (!s || !s.target) return;
    const target = s.target;
    if (s.pseudo || !target.style) fail('NoModificationAllowedError', 'The target has no inline style.');
    K.motionCheck();
    if (!$.connected(target)) fail('InvalidStateError', 'The target is not rendered.');
    for (let n = target; n; n = flatUp(n)) {
      if ($.kind(n) === 1 && $.style(n, 'display') === 'none') fail('InvalidStateError', 'The target is not rendered.');
    }
    // Sample the stack up through this effect, including the instant it
    // finished even for fill:none. Higher animations cannot affect a commit.
    const out = new Map(), lower = [];
    for (const a of live) {
      const effect = a[MOTION].effect;
      if (effect && effect[MOTION].target === target && !effect[MOTION].pseudo && compositeOrder(a, this) < 0) lower.push(a);
    }
    lower.sort(compositeOrder);
    for (const a of lower) sampleInto(a, out);
    if (!live.has(this)) s.tracks = null;
    sampleInto(this, out, effectNow(s, true));
    // Commit just this effect's properties as one style mutation.
    const [load, save] = inlineBlock(target), next = load();
    let changed = false;
    for (const [k] of tracksOf(s)) {
      if (!out.has(k)) continue;
      const before = DECLS.get(next, k), priority = DECLS.priority(next, k);
      if (DECLS.declare(next, k, out.get(k), false, false) && (DECLS.get(next, k) !== before || priority)) changed = true;
    }
    if (changed) save(next);
  }
}
tag(Animation, 'Animation');
// A shadow gets its own effect so retargeting it cannot take ownership
// of the original effect or change the source's target.
const SHADOW_SOURCE = $.symbol('source animation');
class ShadowAnimation extends Animation {
  constructor(source, target) {
    if (!(source instanceof Animation) || !(target instanceof Element || target instanceof CSSPseudoElement)) throw new TypeError('Expected an animation and an element or pseudo-element');
    const effect = source.effect && new KeyframeEffect(source.effect);
    if (effect) {
      const pseudo = target instanceof CSSPseudoElement;
      effect.target = pseudo ? target.element : target;
      effect.pseudoElement = pseudo ? target.type : null;
    }
    super(effect, source.timeline);
    hide(this, SHADOW_SOURCE, source);
    this.playbackRate = source.playbackRate;
    if (source.startTime !== null) this.startTime = source.startTime;
    else if (source.currentTime !== null) this.currentTime = source.currentTime;
  }
  get sourceAnimation() {
    if (!this[SHADOW_SOURCE]) throw new TypeError('Illegal invocation');
    return this[SHADOW_SOURCE];
  }
}
tag(ShadowAnimation, 'ShadowAnimation');
onHandlers(Animation.prototype, ['finish', 'cancel', 'remove']);
class CSSAnimation extends Animation { get animationName() { return this[MOTION].name; } }
tag(CSSAnimation, 'CSSAnimation');
class CSSTransition extends Animation { get transitionProperty() { return this[MOTION].name; } }
tag(CSSTransition, 'CSSTransition');

const relevant = (a, sample) => {
  const st = a[MOTION], effect = st.effect;
  if (!effect) return false;
  if (st.driven && (st.pending || st.start !== null)) return true;
  const n = sample || effectNow(effect[MOTION]);
  return n.progress !== null || n.phase === 'active' ||
    (st.rate > 0 && n.phase === 'before') || (st.rate < 0 && n.phase === 'after');
};
const listAnimations = keep => {
  // A newly inserted sheet can start the document's first transition
  // before a layout read or timer has discovered it.
  K.motion(true);
  const animations = [...live];
  if (foreignEffects.size) for (const a of foreignEffects) animations.push(a);
  return animations.filter(a => { const e = a[MOTION].effect; if (!e || !e[MOTION].target || !relevant(a)) return false; const [n, pe] = publicEffect(e[MOTION]); return keep(n, pe); }).sort(animationListOrder);
};
const within = (root, n) => { for (; n; n = n.parentNode) if (n === root) return true; return false; };
Object.defineProperties(Element.prototype, {
  animate: { value: function animate(frames, opts = undefined) {
    if (!$.isNode(this) || $.kind(this) !== 1) illegal();
    need(1, arguments, "'animate' on 'Element'");
    // Use the target element's realm even when another document's
    // Element.prototype.animate is called with this element as receiver.
    if (K.realms || K.frameParent) {
      const method = this[ANIMATE_ELEMENT];
      if (method && method !== animate) return method.call(this, frames, opts);
    }
    const a = new Animation(new KeyframeEffect(this, frames, opts), opts && typeof opts === 'object' ? opts.timeline : undefined);
    if (opts && typeof opts === 'object' && opts.id !== undefined) a.id = str(opts.id);
    if (opts && typeof opts === 'object') {
      if (opts.rangeStart !== undefined) a.rangeStart = opts.rangeStart;
      if (opts.rangeEnd !== undefined) a.rangeEnd = opts.rangeEnd;
    }
    if (!a[MOTION].timeline) return a;
    a.play();
    // Resolve the new tracks now. The next style read or settlement can
    // sample all pending effects together.
    tracksOf(a[MOTION].effect[MOTION]);
    return a;
  }, writable: true, configurable: true, enumerable: true },
  getAnimations: { value: function getAnimations(o = undefined) {
    if (!$.isNode(this) || $.kind(this) !== 1) illegal();
    const pe = animationPseudo(o?.pseudoElement), subtree = !!o?.subtree;
    // Effects on an element outside the document are not listed.
    if (!$.connected(this)) return [];
    return listAnimations((n, pseudo) => subtree ? within(this,n) && (!pe || pseudo === pe) : n === this && pseudo === pe);
  }, writable: true, configurable: true, enumerable: true },
});
const ANIMATE_ELEMENT = $.symbol('animate element');
hide(Element.prototype, ANIMATE_ELEMENT, Element.prototype.animate);
for (const C of [Document, ShadowRoot]) Object.defineProperty(C.prototype, 'getAnimations', { value: function getAnimations() { if (!(this instanceof C) || !$.isNode(this)) illegal(); return $.connected(this) ? listAnimations(n => n.getRootNode() === this) : []; }, writable: true, configurable: true, enumerable: true });

// -- CSS animations and transitions
const MOTION_LIST_CACHE = new Map();
const motionList = t => {
  const hit = MOTION_LIST_CACHE.get(t);
  if (hit !== undefined) return hit;
  let out;
  if (!t.includes(',')) out = [t.trim()];
  else {
    out = []; let depth = 0, start = 0;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === ',' && !depth) { out.push(t.slice(start, i).trim()); start = i + 1; }
    }
    out.push(t.slice(start).trim());
  }
  if (t.length <= 512) {
    if (MOTION_LIST_CACHE.size >= 256) MOTION_LIST_CACHE.clear();
    MOTION_LIST_CACHE.set(t, out);
  }
  return out;
};
const TRANS_PROP_CACHE = new Map();
const transitionPropFilter = raw => {
  const hit = TRANS_PROP_CACHE.get(raw);
  if (hit !== undefined) return hit;
  const props = motionList(raw);
  const res = props.includes('all') ? null : props.filter(p => p !== 'all' && p !== 'none');
  if (raw.length <= 512) {
    if (TRANS_PROP_CACHE.size >= 256) TRANS_PROP_CACHE.clear();
    TRANS_PROP_CACHE.set(raw, res);
  }
  return res;
};
const millis = t => (/ms$/.test(t) ? parseFloat(t) : parseFloat(t) * 1000) || 0;
const cyclic = (l, i) => l[i % l.length];
const kfCache = new Map();
const readKeyframes = body => {
  const hit = kfCache.get(body);
  if (hit !== undefined) return hit;
  const frames = [];
  const clean = body.includes('/*') ? body.replace(/\/\*[\s\S]*?\*\//g, '') : body;
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(clean))) {
    const props = {};
    let ease, composite;
    for (const d of m[2].split(/;(?![^(]*\))/)) {
      const c = d.indexOf(':');
      if (c < 0) continue;
      const k = d.slice(0, c).trim(), v = d.slice(c + 1).trim();
      if (/!\s*important$/i.test(v)) continue;
      if (k === 'animation-timing-function') ease = v;
      else if (k === 'animation-composition' && /^(replace|add|accumulate)$/.test(v)) composite = v;
      else if (k && v) {
        if (!k.startsWith('--') && /^(?:animation(?:-|$)|transition(?:-|$)|contain$|direction$|text-combine-upright$|text-orientation$|unicode-bidi$|will-change$|writing-mode$)/.test(lc(k))) continue;
        if (k === 'd' && !CSSP.parseLonghand(k, v)) continue;
        props[k] = v;
      }
    }
    for (const selector of m[1].split(',')) {
      const t = lc(selector).trim();
      const at = t === 'from' ? 0 : t === 'to' ? 1 : parseFloat(t) / 100;
      if (at >= 0 && at <= 1) frames.push({ at, ease, composite, props });
      else if (/^[a-z-]+\s/.test(t)) {
        let offset;
        try { offset = keyOffset(t); } catch { continue; }
        if (offset?.name) frames.push({ at:null, offset, ease, composite, props });
      }
    }
  }
  // Report named offsets after numeric selectors in declaration order.
  frames.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
  if (body.length <= 8192) {
    if (kfCache.size >= 128) kfCache.clear();
    kfCache.set(body, frames);
  }
  return frames;
};
// A single style update may cross several animation boundaries.
// Queue the scheduled time, then break ties by composite order. Reading
// getComputedStyle between seeks can produce several batches in one task.
let fireSoon = [], eventTask = false;
const queueMotion = (a, type, elapsed, delay = 0) => {
  const st = a[MOTION], cancel = type === 'animationcancel' || type === 'transitioncancel';
  const offset = (elapsed + delay) / (st.rate || 1);
  // A cancellation has no scheduled timeline time. A pending play
  // can still resolve its start time before this batch is dispatched.
  const time = cancel ? -Infinity : st.start === null ? null : st.start + offset;
  $.stir();
  fireSoon.push({a, type, elapsed, offset, time});
};
const dispatchMotion = () => {
  eventTask = false;
  const events = fireSoon;
  fireSoon = [];
  if (events.length > 1) {
    for (const e of events) if (e.time === null) e.time = (e.a[MOTION].start || 0) + e.offset;
    events.sort((x,y) => x.a === y.a ? 0 : x.time - y.time || animationListOrder(x.a,y.a));
  }
  for (const {a, type, elapsed} of events) {
    const st = a[MOTION], css = st.kind === 'css';
    const inTree = ownNode(st.target) && publicEffect({ target: st.target, pseudo: boxPseudo(st.box) });
    const init = { bubbles:true, animation:a, pseudoElement:inTree ? inTree[1] : boxPseudo(st.box) || '', elapsedTime:elapsed / 1000 };
    if (css) init.animationName = st.name;
    else init.propertyName = st.name;
    fire(inTree ? inTree[0] : st.target, css ? new AnimationEvent(type, init) : new TransitionEvent(type, init));
  }
};
const SIMPLE_POS_TIME = /^(?:\d+\.?\d*|\.\d+)m?s$/;
const SIMPLE_TIME = /^-?(?:\d+\.?\d*|\.\d+)m?s$/;
const SIMPLE_POS_NUM = /^(?:\d+\.?\d*|\.\d+)$/;
// Match each repeated name by occurrence in list order. Reused animations
// keep their timeline and any time or effect set by the script.
const animationKeys = names => {
  if (names.length < 2) return names;
  const counts = new Map(), keys = names.slice();
  for (let i=0;i<names.length;i++) {
    const name=names[i], count=counts.get(name) || 0;
    if (count) keys[i] = name+'\0'+count;
    counts.set(name,count+1);
  }
  return keys;
};
const cssFrames = (body, ease) => {
  const baseEase = easing(ease) ? ease : 'ease', raw = readKeyframes(body);
  const parsedFrames = new Array(raw.length);
  for (let fi = 0; fi < raw.length; fi++) {
    const f = raw[fi];
    if (f.offset) parsedFrames.ranged = true;
    parsedFrames[fi] = { offset: f.offset || f.at, at: f.at, easing: f.ease && easing(f.ease) ? f.ease : baseEase, composite: f.composite || 'auto', props: f.props };
  }
  return parsedFrames;
};
// A CSS animation can survive a class or font-size change while its
// computed range changes. An explicit script assignment wins on that edge.
const syncCssRange = (a, n, pseudo, index) => {
  const st = a[MOTION];
  for (const side of ['start','end']) {
    const end = side === 'end';
    if (end ? st.scriptRangeEnd : st.scriptRangeStart) continue;
    const value = cyclic(motionList(COMPUTED.get(n, 'animation-range-' + side, pseudo || '')), index) || 'normal';
    const key = end ? 'cssRangeEnd' : 'cssRangeStart';
    if ((st[key] || 'normal') === value) continue;
    st[key] = value;
    try { changeRange(a, value, end); } catch { changeRange(a, 'normal', end); }
  }
};
// A scope exposes matching timelines across sibling branches, except
// under another scope for that name. Walk in reverse flat-tree order
// because the last matching declaration supplies the timeline.
const timelineScope = (el, name, pseudo = '') => {
  const value = COMPUTED.get(el, 'timeline-scope', pseudo);
  return value === 'all' || value !== 'none' && motionList(value).includes(name);
};
const timelineDeclaration = (el, name, target, pseudo = '') => {
  for (const kind of ['scroll-timeline','view-timeline']) {
    const index = motionList(COMPUTED.get(el, kind + '-name', pseudo)).lastIndexOf(name);
    if (index < 0) continue;
    if (K.shadows && !$.motion(el, target, kind === 'view-timeline')) continue;
    return {el, kind, index, pseudo};
  }
  return null;
};
// Cache the result for this style pass so dependent animations share
// one search even if the scope has no timeline with this name.
let scopeMatches, resampleNames = false;
const scopedTimeline = (root, name, target) => {
  // A shadow stylesheet can give the same CSS name different visibility
  // for two targets, even when both share a flat-tree ancestor.
  if (K.shadows) return findTimeline(root, name, target);
  scopeMatches ??= new Map();
  let matches = scopeMatches.get(root);
  if (!matches) scopeMatches.set(root, matches = new Map());
  if (!matches.has(name)) matches.set(name, findTimeline(root, name, target));
  return matches.get(name);
};
const findTimeline = (root, name, target) => {
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    if (typeof n === 'number') {
      const el = stack.pop();
      if (n & 2) {
        const before = timelineDeclaration(el, name, target, '::before');
        if (before && !timelineScope(el, name, '::before')) return before;
      }
      if (n & 1) {
        const own = timelineDeclaration(el, name, target);
        if (own) return own;
      }
      continue;
    }
    const mask = $.motion(n);
    if (mask < 0 || (mask & 1) && n !== root && timelineScope(n, name)) continue;
    if (mask & 4) {
      const after = timelineDeclaration(n, name, target, '::after');
      if (after && !timelineScope(n, name, '::after')) return after;
    }
    if ($.name(n) === 'input' && n.type === 'file') {
      const button = timelineDeclaration(n, name, target, '::file-selector-button');
      if (button) return button;
    }
    if (mask & 3) stack.push(n, mask);
    const shadow = K.shadows && $.shadow(n, false);
    const nodes = K.shadows && isSlot(n) && isRoot($.root(n)) ? flattened(n) : $.kids(shadow || n, true);
    for (const child of nodes) if ($.kind(child) === 1) stack.push(child);
  }
  return null;
};
// Both scoped and direct references expose the same timeline object.
const namedSources = new WeakMap();
const namedTimeline = (target, name, prior, part) => {
  const root = docOf(target).documentElement;
  let found = part && timelineDeclaration(target, name, target, part);
  const local = part && timelineScope(target, name, part);
  for (let n = found || local ? null : target; n; n = flatUp(n)) {
    if ($.kind(n) !== 1) continue;
    found = timelineDeclaration(n, name, target);
    if (found) break;
    if (timelineScope(n, name) || n === root) { found = scopedTimeline(n, name, target); break; }
  }
  if (!found) {
    // Preserve playback and the pending play task while a CSS name
    // has no source. The public timeline is null during this interval.
    if (prior?.[MOTION]?.unresolved) return prior;
    // The effect still uses this frame's snapshot if its timeline
    // disappears inside a frame callback. Rebind at the next sample.
    if (prior instanceof ScrollTimeline && inFrame && prior[MOTION].frame === presented) {
      resampleNames = true;
      scheduleFrame();
      return prior;
    }
    const inactive = new ScrollTimeline({source:null});
    inactive[MOTION].unresolved = true;
    return inactive;
  }
  const {el, kind, index, pseudo} = found;
  const axis = cyclic(motionList(COMPUTED.get(el, kind + '-axis', pseudo)), index) || 'block';
  const view = kind === 'view-timeline';
  const inset = view && cyclic(motionList(COMPUTED.get(el, kind + '-inset', pseudo)), index) || 'auto';
  let sources = namedSources.get(el);
  if (!sources) namedSources.set(el, sources = new Map());
  const key = pseudo + ':' + kind + ':' + index;
  const old = sources.get(key);
  if (old && old[MOTION].cssName === name && old.axis === axis && old[MOTION].cssInset === inset) return old;
  const result = view ? new ViewTimeline({subject:el, axis, inset}) : new ScrollTimeline({source:el, axis});
  result[MOTION].cssName = name;
  result[MOTION].cssInset = inset;
  result[MOTION].pseudo = pseudo;
  sources.set(key, result);
  return result;
};
const startCssOne = (box, by, name, dur, ease, del, iters, dir, fill, paused, key=name, index=0) => {
  if (name.includes('\\')) { const T = CSSV.tokenize(name); if (T.length === 1 && T[0].t === 'i') name = T[0].v; }
  const n = boxNode(box), pseudo = boxPseudo(box);
  const timing = { duration: dur, delay: del, iterations: iters, direction: dir, fill };
  const had = by && by.get(key);
  const body = vtFrames(n, name) ?? $.keyframes(name);
  if (body === null) {
    if (had) { by.delete(key); stopCss(had); }
    return by;
  }
  const compositionMode = cyclic(motionList(COMPUTED.get(n, 'animation-composition', pseudo || '')), index) || 'replace';
  const timelineMode = cyclic(motionList(COMPUTED.get(n, 'animation-timeline', pseudo || '')), index);
  const fn = /^(scroll|view)\((.*)\)$/.exec(timelineMode);
  const named = timelineMode?.startsWith('--');
  let line = timelineMode === 'none' ? null : timeline;
  if (named) {
    line = namedTimeline(n, timelineMode, had?.[MOTION].timeline, pseudo);
  } else if (fn) {
    const tokens = CSSP.splitTop(fn[2].trim());
    const axis = tokens.find(k => ['x','y','block','inline'].includes(k)) || 'block';
    const nearest = fn[1] === 'scroll' && !tokens.includes('root') && !tokens.includes('self');
    if (had && had[MOTION].timelineMode === timelineMode) line = had.timeline;
    else if (fn[1] === 'view') {
      const inset = tokens.filter(token => token !== axis).join(' ') || 'auto';
      line = new ViewTimeline({subject:n, axis, inset});
      if (pseudo === '::before' || pseudo === '::after') line[MOTION].pseudo = pseudo;
    } else {
      const self = tokens.includes('self') || (nearest && pseudo && scrollContainer(n, axis));
      line = new ScrollTimeline({source:self ? n : docOf(n).scrollingElement, axis});
      // Changing overflow on an ancestor can replace the source even
      // when the animated element's own computed style did not change.
      if (nearest && !self) line[MOTION].nearest = n;
    }
  }
  if (had) {
    // Preserve current time and script changes to unrelated properties.
    const st = had[MOTION], delta = {};
    const effect = st.effect && st.effect[MOTION];
    if (!st.scriptTimeline && st.timeline !== line) had.timeline = line;
    if (fn || named || st.timelineMode) syncCssRange(had, n, pseudo, index);
    st.timelineMode = fn || named ? timelineMode : null;
    if (named) by.named = true;
    if (effect && effect.cssEase !== undefined && !effect.scriptComposite && effect.composite !== compositionMode) {
      effect.composite = compositionMode;
      effect.tracks = null;
      activate(had);
    }
    if (effect && effect.cssBody != null && (effect.cssBody !== body || effect.cssEase !== ease)) {
      effect.frames = cssFrames(body, ease);
      effect.tracks = null;
      effect.cssBody = body;
      effect.cssEase = ease;
      effect.rest = easing(ease) || EASINGS.ease;
      activate(had);
    }
    if (st.index !== index) { st.index = index; composition = null; activate(had); }
    let any = false;
    // Script timing edits pin only the fields supplied to updateTiming().
    if (effect && effect.cssEase !== undefined) {
      for (const k of Object.keys(timing)) {
        if (st.cssTiming[k] === timing[k] || effect.override?.has(k)) continue;
        delta[k] = timing[k];
        any = true;
      }
      if (any) {
        setEffectTiming(effect, { ...effect.timing, ...delta });
        animChanged(had, st);
      }
    }
    st.cssTiming = timing;
    if (st.css !== paused && !st.scriptPlay) { st.css = paused; if (paused) had.pause(); else had.play(); }
    return by;
  }
  const fullTiming = { delay: del, endDelay: 0, fill: FILLS.includes(fill) ? fill : 'none', iterationStart: 0, iterations: iters >= 0 ? iters : 1, duration: dur === 'auto' || dur >= 0 ? dur : 0, direction: DIRECTIONS.includes(dir) ? dir : 'normal', easing: 'linear' };
  const e = makeEffect(n, cssFrames(body, ease), fullTiming, compositionMode, pseudo);
  e[MOTION].cssBody = body;
  e[MOTION].cssEase = ease;
  e[MOTION].rest = easing(ease) || EASINGS.ease;
  const a = new CSSAnimation(e, line), st = a[MOTION];
  if (fn || named) {
    st.timelineMode = timelineMode;
    syncCssRange(a, n, pseudo, index);
  }
  st.kind = 'css'; st.cssTiming = timing; st.name = name; st.css = paused; st.target = n; st.box = box;
  if (!by) { by = new Map(); by.group = st.seq; cssAnims.set(box,by); }
  st.group = by.group;
  st.index = index;
  if (named) by.named = true;
  by.set(key,a);
  if (paused) {
    st.hold = 0; st.start = null; st.paused = true;
    requestPlayback(a);
    animChanged(a, st);
    animSettle(a, st);
  } else {
    a.play();
  }
  return by;
};
const startCss = box => {
  const n = boxNode(box), part = boxPart(box);
  const raw = part ? $.animStyles(n, part) : $.animStyles(n);
  if (!raw) return null;
  const nameStr = raw[0];
  if (!nameStr.includes(',')) {
    const name = nameStr.trim();
    if (name === 'none' || !name) return [name];
    const durRaw = raw[1], easeRaw = raw[2], delRaw = raw[3], cntRaw = raw[4], dirRaw = raw[5], fillRaw = raw[6], playRaw = raw[7];
    const dur = durRaw === 'auto' ? 'auto' : durRaw === '0s' ? 0 : SIMPLE_POS_TIME.test(durRaw) ? millis(durRaw) : millis(motionList(COMPUTED.motionProp(n, 'animation-duration', durRaw))[0]);
    const ease = !easeRaw.includes(',') ? easeRaw.trim() : motionList(easeRaw)[0];
    const del = delRaw === '0s' ? 0 : SIMPLE_TIME.test(delRaw) ? millis(delRaw) : millis(motionList(COMPUTED.motionProp(n, 'animation-delay', delRaw))[0]);
    let iters;
    if (cntRaw === '1') iters = 1;
    else if (cntRaw === 'infinite') iters = Infinity;
    else if (SIMPLE_POS_NUM.test(cntRaw)) iters = +cntRaw;
    else { const c = motionList(COMPUTED.motionProp(n, 'animation-iteration-count', cntRaw))[0]; iters = c === 'infinite' ? Infinity : parseFloat(c); }
    const dir = (dirRaw === 'normal' || dirRaw === 'reverse' || dirRaw === 'alternate' || dirRaw === 'alternate-reverse') ? dirRaw : motionList(COMPUTED.motionProp(n, 'animation-direction', dirRaw))[0];
    const fill = (fillRaw === 'none' || fillRaw === 'forwards' || fillRaw === 'backwards' || fillRaw === 'both') ? fillRaw : motionList(COMPUTED.motionProp(n, 'animation-fill-mode', fillRaw))[0];
    const paused = playRaw === 'paused' ? true : playRaw === 'running' ? false : motionList(COMPUTED.motionProp(n, 'animation-play-state', playRaw))[0] === 'paused';
    startCssOne(box, cssAnims.get(box), name, dur, ease, del, iters, dir, fill, paused);
    return [name];
  }
  const names = motionList(nameStr), keys = animationKeys(names);
  let by = cssAnims.get(box);
  const durations = motionList(COMPUTED.motionProp(n, 'animation-duration', raw[1]));
  const eases = motionList(raw[2]);
  const delays = motionList(COMPUTED.motionProp(n, 'animation-delay', raw[3]));
  const counts = motionList(COMPUTED.motionProp(n, 'animation-iteration-count', raw[4]));
  const directions = motionList(COMPUTED.motionProp(n, 'animation-direction', raw[5]));
  const fills = motionList(COMPUTED.motionProp(n, 'animation-fill-mode', raw[6]));
  const plays = motionList(COMPUTED.motionProp(n, 'animation-play-state', raw[7]));
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (name === 'none') continue;
    const count = cyclic(counts, i);
    const duration = cyclic(durations, i);
    by = startCssOne(box, by, name, duration === 'auto' ? 'auto' : millis(duration), cyclic(eases, i), millis(cyclic(delays, i)), count === 'infinite' ? Infinity : parseFloat(count), cyclic(directions, i), cyclic(fills, i), cyclic(plays, i) === 'paused',keys[i],i);
  }
  return keys;
};
const stopCss = a => {
  becomeReady(a, true);
  const st = a[MOTION], was = st.phase;
  st.gone = true;
  st.paused = false;
  const at = animNow(st), timing = st.effect && st.effect[MOTION].timing;
  st.start = st.hold = null;
  if (st.finished && !st.told) st.finished.reject(new DOMException('The animation was cancelled.', 'AbortError'));
  st.finished = null;
  st.told = false;
  if (was !== 'idle' && was !== 'after' && st.target.isConnected) {
    queueMotion(a, 'animationcancel', Math.max(0, (at || 0) - (timing?.delay || 0)));
  }
  deactivate(a);
};
// The cascade reports changed physical longhands. Resolve the names in
// transition-property in the same writing mode when starting or stopping.
const NO_TRANSITION = new Set(['will-change', 'direction', 'unicode-bidi', 'writing-mode', 'text-orientation', 'contain', 'container-type', 'container-name']);
const nonTransitionable = p => p.startsWith('animation-') || p.startsWith('transition-') || NO_TRANSITION.has(p);
const transitionProps = box => {
  const n = boxNode(box), pe = boxPseudo(box) || '';
  const raw = $.style(n, 'transition-property', pe);
  if (!raw.includes(',')) {
    const p = raw.trim();
    return [p === 'all' || p === 'none' || p.startsWith('--') ? p : COMPUTED.physical(CSSP.resolveName(p), n, pe)];
  }
  const list = motionList(raw);
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (p !== 'all' && p !== 'none' && !p.startsWith('--')) list[i] = COMPUTED.physical(CSSP.resolveName(p), n, pe);
  }
  return list;
};
// An effect sampled on both sides of a style change masks a change
// to the underlying property. Check just the affected elements and
// reuse their sets across all longhands in the same style update.
const controlledProperties = (n, changed) => {
  if (!changed.effects) {
    const effects = changed.effects = new Map();
    for (const a of live) {
      const st = a[MOTION];
      if (!st.effect || (st.kind === 'transition' && !st.gone)) continue;
      const s = st.effect[MOTION];
      const box = effectBox(s);
      if (!box) continue;
      let list = effects.get(box);
      if (!list) effects.set(box, list = []);
      list.push(s);
    }
  }
  const effects = changed.effects.get(n);
  if (!effects || effects instanceof Set) return effects;
  const props = new Set();
  for (const s of effects) {
    if (effectNow(s).progress === null) continue;
    for (const [k] of tracksOf(s)) props.add(k);
  }
  changed.effects.set(n, props);
  return props;
};
const matchesTransitionProp = (p, prop) => {
  if (p === 'all' || p === prop || prop.startsWith(p + '-')) return true;
  const sh = CSSP.SHORTS.get(p);
  return !!(sh && sh.longs.includes(prop));
};
const startTransition = (box, prop, was, now, cachedProps, changed) => {
  const n = boxNode(box), pseudo = boxPseudo(box);
  if (nonTransitionable(prop)) return;
  const props = cachedProps || transitionProps(box);
  let i = -1;
  for (let k = 0; k < props.length; k++) {
    if (matchesTransitionProp(props[k], prop)) i = k;
  }
  let by = transitions.get(box);
  const running = by && by.get(prop);
  if (!running && i >= 0 && live.size && controlledProperties(box, changed)?.has(prop)) return;
  if (running && running[MOTION].to === now && animPlayState(running[MOTION]) === 'running') return;
  let from = was;
  if (running) { const out = new Map(); sampleInto(running, out); if (out.has(prop)) from = out.get(prop); by.delete(prop); endTransition(running); }
  if (i < 0 || from === now || prop === 'interpolate-size') return;
  const durRaw = $.style(n, 'transition-duration', pseudo || '');
  const duration = durRaw === '0s' ? 0 : SIMPLE_POS_TIME.test(durRaw) ? millis(durRaw) : millis(cyclic(motionList(COMPUTED.motionProp(n, 'transition-duration', durRaw)), i));
  const delRaw = $.style(n, 'transition-delay', pseudo || '');
  const delay = delRaw === '0s' ? 0 : SIMPLE_TIME.test(delRaw) ? millis(delRaw) : millis(cyclic(motionList(COMPUTED.motionProp(n, 'transition-delay', delRaw)), i));
  if (Math.max(0, duration) + delay <= 0) return;
  if (shapeProperty(prop)) {
    from = shapeEndpoint(n, prop, from);
    now = shapeEndpoint(n, prop, now);
  }
  if (prop.startsWith('--')) {
    from = registeredFrame(n, prop, from);
    now = registeredFrame(n, prop, now);
    if (from === now) return;
  } else {
    from = computedPaint(n, pseudo || '', prop, from);
    now = computedPaint(n, pseudo || '', prop, now);
    if (from === now) return;
  }
  const size = sizingProperty.test(prop) && (sizeEndpoint(from) || sizeEndpoint(now));
  let plan = size ? sizePlan(n, from, now) : undefined;
  let interpolable;
  if (size) {
    interpolable = !!plan;
    plan = plan || (p => p < 0.5 ? from : now);
  } else {
    const geo = geometryPlan(prop, from, now);
    if (geo !== undefined) {
      interpolable = geo !== null;
      plan = geo === null ? (p => p < 0.5 ? from : now) : geo;
    } else if (individual(prop)) {
      plan = individualPlan(prop, from, now);
      interpolable = !!plan;
    } else if (prop === 'text-decoration-inset') {
      plan = insetPlan(n, pseudo || '', from, now);
      interpolable = !!plan;
    } else if (shadowProperty(prop)) {
      plan = shadowPlan(prop, from, now);
      interpolable = plan !== null;
    } else if (prop === 'transform') {
      const tp = transformPlan(from, now, n);
      plan = tp;
      interpolable = tp !== null || mix(prop, from, now, 0.5) !== null;
    } else {
      interpolable = mix(prop, from, now, 0.5) !== null;
    }
  }
  if (!interpolable) {
    const behRaw = $.style(n, 'transition-behavior', pseudo || '');
    const beh = !behRaw.includes(',') ? behRaw.trim() : cyclic(motionList(behRaw), i);
    if (beh !== 'allow-discrete') return;
  }
  const easeRaw = $.style(n, 'transition-timing-function', pseudo || '');
  const ease = !easeRaw.includes(',') ? easeRaw.trim() : cyclic(motionList(easeRaw), i);
  const easeStr = easing(ease) ? ease : 'ease';
  const frames = [
    { offset: null, at: 0, easing: 'linear', composite: 'auto', props: { [prop]: from } },
    { offset: null, at: 1, easing: 'linear', composite: 'auto', props: { [prop]: now } },
  ];
  const e = makeEffect(n, frames, { delay, endDelay: 0, fill: 'backwards', iterationStart: 0, iterations: 1, duration: duration >= 0 ? duration : 0, direction: 'normal', easing: easeStr }, 'replace', pseudo);
  const track = [[prop, [{ at: 0, value: from, ease: straight }, { at: 1, value: now, ease: straight }]]];
  track.stable = true;
  if (plan !== undefined) track[0][1][0].plan = plan;
  e[MOTION].tracks = track;
  const a = new CSSTransition(e), st = a[MOTION];
  Object.assign(st, { kind: 'transition', name: prop, to: now, target: n, box, duration, generation: transitionGeneration });
  if (!by) transitions.set(box, (by = new Map()));
  by.set(prop, a);
  a.play();
  if (prop.startsWith('--')) watchRegistered(a);
  if (prop === 'text-decoration-inset' && (from === 'auto' || now === 'auto')) watchContext(a, n);
  queueMotion(a, 'transitionrun', Math.max(0, Math.min(-delay, duration)));
};
const endTransition = a => {
  becomeReady(a, true);
  const st = a[MOTION];
  if (st.phase !== 'after' && st.phase !== 'idle') {
    const delay = st.effect?.[MOTION].delay ?? 0;
    queueMotion(a, 'transitioncancel', Math.max(0, Math.min(st.duration, (animNow(st) || 0) - delay)));
  }
  st.gone = true;
  st.start = st.hold = null;
  deactivate(a);
};
// Logical open state changes synchronously. The sampled overlay controls
// when the box (and its backdrop) joins or leaves the painted top layer.
const overlayState = K.overlayState = new Map();
const syncOverlay = n => {
  const by = transitions.get(n);
  const a = by?.get('overlay');
  let shown = popShows(n) || isModal(n);
  if (a && a[MOTION].effect) {
    const sample = new Map();
    sampleInto(a, sample);
    if (sample.has('overlay')) shown = sample.get('overlay') === 'auto';
  }
  if (shown !== overlayState.get(n)) $.top(n, shown, shown && popShows(n) ? popOf(n).source : null);
  if (a) overlayState.set(n, shown);
  else {
    overlayState.delete(n);
    if (by && !by.size) transitions.delete(n);
  }
};
K.changeOverlay = (n, show) => {
  // With no before-change box there is no entry transition.
  const old = overlayState.get(n) ?? !show;
  if (overlayState.has(n) || ($.top(n) && $.style(n, 'transition-behavior').includes('allow-discrete'))) {
    transitionGeneration++;
    startTransition(n, 'overlay', show ? 'none' : 'auto', show ? 'auto' : 'none', null, {});
    overlayState.set(n, old);
    syncOverlay(n);
  } else $.top(n, show, show && popShows(n) ? popOf(n).source : null);
};
K.dropOverlay = n => {
  overlayState.delete(n);
  const by = transitions.get(n);
  const a = by?.get('overlay');
  if (a) {
    by.delete('overlay');
    if (!by.size) transitions.delete(n);
    endTransition(a);
  }
  $.top(n, false);
};
// What changed in an animation since last time: events to fire.
const passPhase = (a, n) => {
  const st = a[MOTION];
  if (st.kind === 'script' || st.gone) return;
  const was = st.phase;
  const effect = st.effect && st.effect[MOTION];
  const t = effect ? effect.timing : {duration:0, delay:0, iterationStart:0};
  const d = t.duration === 'auto' ? 0 : t.duration;
  if (!effect) n = { phase: animNow(st) === null ? 'idle' : 'after' };
  if ((n.phase !== was || n.iteration !== st.iteration) && (st.unseen = unseenMotion(st))) return;
  st.phase = n.phase;
  const delay = effect?.delay ?? 0;
  if (st.kind === 'css') {
    const say = (type, elapsed) => queueMotion(a, type, elapsed, delay);
    const active = effect ? effect.active : 0;
    const start = Math.max(0, Math.min(-delay, active));
    const end = effect ? Math.max(0, Math.min(effect.end - delay, active)) : 0;
    const early = was === 'idle' || was === 'before';
    if (early && (n.phase === 'active' || n.phase === 'after')) say('animationstart', start);
    if (was === 'after' && (n.phase === 'active' || n.phase === 'before')) say('animationstart', end);
    if (n.phase === 'active' && was === 'active' && n.iteration !== st.iteration) {
      const boundary = n.iteration + (n.iteration < st.iteration ? 1 : 0);
      say('animationiteration', (boundary - t.iterationStart) * d);
    }
    if (n.phase === 'active') st.iteration = n.iteration;
    if (n.phase === 'after' && was !== 'after') say('animationend', end);
    if (n.phase === 'before' && !early) say('animationend', start);
    if (n.phase === 'idle' && was !== 'idle' && was !== 'after') {
      say('animationcancel', Math.max(0, Math.min(active, (st.cancelTime || 0) - delay)));
    }
  } else {
    const say = (type, elapsed) => queueMotion(a, type, elapsed, t.delay);
    if ((was === 'idle' || was === 'before') && (n.phase === 'active' || n.phase === 'after')) say('transitionstart', Math.max(0, -t.delay));
    if (n.phase === 'after' && was !== 'after') say('transitionend', st.duration);
  }
};
let moving = false;
// At the same instant only targets with a changed effect can look different.
// All effects on such a target are composed again, in their order.
const changedEffects = targets => {
  const list = [];
  for (const a of dirtyEffects) {
    if (!pendingEffects.has(a)) continue;
    const st = a[MOTION], t = st.replaceState !== 'removed' && st.effect && effectBox(st.effect[MOTION]);
    if (t) dirtyTargets.add(t); else list.push(a);
  }
  for (const t of dirtyTargets) {
    const on = targets.get(t);
    if (on) for (const a of on) list.push(a);
  }
  return list;
};
// Bring animations up to now.
K.motionNow = () => {
  const clock = motionNow();
  const comp = compose();
  const { sorted, shared, targets } = comp, count = sorted.length, settled = [];
  sampling = true;
  if (shared.size === 0) {
    const incremental = clock === lastNowClock;
    const list = incremental ? changedEffects(targets) : sorted;
    dirtyEffects.clear();
    dirtyTargets.clear();
    let allClean = true;
    for (let i = 0, end = incremental ? list.length : count; i < end; i++) {
      const a = list[i];
      if (incremental && !pendingEffects.has(a)) continue;
      const st = a[MOTION], effect = st.effect, s = effect && effect[MOTION], t = st.replaceState !== 'removed' && s && effectBox(s);
      // Seek-driven effects change every frame. Wait for one unchanged
      // sample before taking an effect out of the sorted list.
      if (t && st.applied) {
        st.heldTarget = t;
        st.declaration = painted.get(t);
        painted.delete(t);
        held.set(t, a);
        pendingEffects.delete(a);
        settled.push(a);
        continue;
      }
      if (!st.dirty && t && s && s.tracks && s.tracks.stable && st.lastText !== undefined &&
          ((st.timeline === timeline && st.lastClock === clock) ||
           (st.paused && st.hold !== null && st.lastLocal === st.hold))) {
        const text = st.lastText;
        if ((painted.get(t) || '') !== text) {
          if (text) { painted.set(t, text); applyMotion(t, text); } else { painted.delete(t); applyMotion(t, null); }
        }
        if (st.timeline !== timeline) allClean = false;
        continue;
      }
      animSettle(a, st);
      const sample = s && effectNow(s);
      passPhase(a, sample);
      if (t) {
        const text = sampleInto(a, null, sample);
        if ((painted.get(t) || '') !== text) {
          if (text) { painted.set(t, text); applyMotion(t, text); } else { painted.delete(t); applyMotion(t, null); }
        }
        st.applied = st.paused && (st.kind === 'script' || st.kind === 'css') && s.tracks && s.tracks.stable;
        if (st.applied) dirtyEffects.add(a);
        if (s.tracks && s.tracks.stable) {
          st.lastText = text;
          st.lastClock = st.timeline === timeline ? clock : NaN;
          st.lastLocal = sample.local;
          st.dirty = false;
          if (st.timeline !== timeline) allClean = false;
        } else {
          st.lastClock = NaN;
          st.dirty = true;
          allClean = false;
        }
      } else {
        allClean = false;
      }
      if (st.replaceState === 'removed' ? animPlayState(st) !== 'running' : !st.unseen && !relevant(a, sample) && animPlayState(st) !== 'paused') {
        deactivate(a);
        if (st.kind === 'transition') { const by = transitions.get(st.box); if (by && by.get(st.name) === a) by.delete(st.name); }
      }
    }
    if (needSweep && painted.size) {
      for (const n of painted.keys()) if (!targets.has(n)) { painted.delete(n); applyMotion(n, null); }
    }
    needSweep = false;
    lastNowClock = allClean ? clock : NaN;
  } else {
    const incremental = clock === lastNowClock;
    const list = incremental ? changedEffects(targets) : sorted, end = incremental ? list.length : count;
    let allClean = true;
    dirtyEffects.clear();
    dirtyTargets.clear();
    const over = new Map();
    for (let i = 0; i < end; i++) {
      const a = list[i];
      const st = a[MOTION], effect = st.effect, s = effect && effect[MOTION], t = st.replaceState !== 'removed' && s && effectBox(s);
      const single = t && !shared.has(t);
      if (single && st.applied) {
        st.heldTarget = t;
        st.declaration = painted.get(t);
        painted.delete(t);
        held.set(t, a);
        pendingEffects.delete(a);
        settled.push(a);
        continue;
      }
      if (!st.dirty && single && s && s.tracks && s.tracks.stable && st.lastText !== undefined &&
          ((st.timeline === timeline && st.lastClock === clock) ||
           (st.paused && st.hold !== null && st.lastLocal === st.hold))) {
        over.set(t, st.lastText);
        if (st.timeline !== timeline) allClean = false;
        continue;
      }
      animSettle(a, st);
      const sample = s && effectNow(s);
      passPhase(a, sample);
      if (single) {
        const text = sampleInto(a, null, sample);
        over.set(t, text);
        st.applied = st.paused && (st.kind === 'script' || st.kind === 'css') && s.tracks && s.tracks.stable;
        if (st.applied) dirtyEffects.add(a);
        if (s.tracks && s.tracks.stable) {
          st.lastText = text;
          st.lastClock = st.timeline === timeline ? clock : NaN;
          st.lastLocal = sample.local;
          st.dirty = false;
          if (st.timeline !== timeline) allClean = false;
        } else {
          st.lastClock = NaN;
          st.dirty = true;
          allClean = false;
        }
      } else if (t) {
        st.applied = false;
        st.lastClock = NaN;
        st.dirty = true;
        let m = over.get(t);
        if (!m) over.set(t, (m = new Map()));
        sampleInto(a, m, sample);
        if (st.timeline !== timeline || !s.tracks || !s.tracks.stable) allClean = false;
      } else allClean = false;
      if (st.replaceState === 'removed' ? animPlayState(st) !== 'running' : !st.unseen && !relevant(a, sample) && animPlayState(st) !== 'paused') {
        deactivate(a);
        if (st.kind === 'transition') { const by = transitions.get(st.box); if (by && by.get(st.name) === a) by.delete(st.name); }
      }
    }
    for (const [n, m] of over) {
      let text = '';
      if (typeof m === 'string') text = m;
      else for (const [k, v] of m) text += (text ? ';' : '') + k + ':' + v +
        (transitionInset(k) && transitions.get(n)?.has(k) ? ' !important' : '');
      if ((painted.get(n) || '') === text) continue;
      if (text) { painted.set(n, text); applyMotion(n, text); } else { painted.delete(n); applyMotion(n, null); }
    }
    if (!incremental) { for (const n of painted.keys()) if (!over.has(n)) { painted.delete(n); applyMotion(n, null); } }
    else if (needSweep) for (const n of painted.keys()) if (!targets.has(n)) { painted.delete(n); applyMotion(n, null); }
    needSweep = false;
    lastNowClock = allClean ? clock : NaN;
  }
  sampling = false;
  if (settled.length > 8) composition = null;
  else for (const a of settled) leaveComposition(a);
  if (overlayState.size) for (const n of overlayState.keys()) syncOverlay(n);
  if (fireSoon.length && !eventTask) { eventTask = true; setTimeout(dispatchMotion, 0); }
  K.motionSoon();
};
// Wake up when the next animation starts, turns over or ends.
let motionTimer = 0, motionDue = Infinity, clockDriven = false, soonDirty = true, soonClock = NaN, soonDue = Infinity;
// Effects started since the last look. While the clock stands still only
// these can bring the next wake forward. A change to an effect that already
// waits for a time (timed) looks at all of them again.
const soonEffects = new Set();
K.motionSoon = () => {
  const now = motionNow(), all = soonDirty || soonClock !== now;
  if (!all && !soonEffects.size) return;
  soonDirty = false;
  soonClock = now;
  let due = all ? Infinity : soonDue;
  if (all) clockDriven = false;
  for (const a of all ? pendingEffects : soonEffects) {
    if (!all && !pendingEffects.has(a)) continue;
    const st = a[MOTION];
    st.timed = false;
    if (st.start === null || st.hold !== null || !st.effect || !st.rate) continue;
    if (st.driven) continue;
    clockDriven = st.timed = true;
    // This loop already has the document timeline timestamp and excludes
    // held effects. Sample that clock once for all document effects.
    const local = st.timeline === timeline ? (now - st.start) * st.rate : animNow(st);
    const t = st.effect[MOTION].timing, d = t.duration === 'auto' ? 0 : t.duration, end = animEnd(st);
    let next = st.rate > 0 ? (local < t.delay ? t.delay : st.kind === 'css' && d >= 16 ? Math.min(end, t.delay + (Math.floor((local - t.delay) / d + 1e-9) + 1) * d) : end) : 0;
    due = Math.min(due, Math.max(0, (next - local) / st.rate));
  }
  soonEffects.clear();
  soonDue = due;
  const at = now + due;
  if (Math.abs(at - motionDue) < 0.5 || (at === Infinity && motionDue === Infinity)) return;
  clearTimeout(motionTimer);
  motionDue = at;
  if (due < 2 ** 31) motionTimer = setTimeout(() => { motionDue = Infinity; K.motion(); }, Math.max(0, Math.ceil(due)));
};
// Retire an old filling animation only once higher finished effects
// cover every one of its longhands. A script can still keep the Animation
// object, commit its value or put it back in the stack with persist().
const removeCovered = () => {
  if (pendingEffects.size < 2) return;
  const { shared } = compose();
  if (!shared.size) return;
  const sorted = composition.sorted.slice();
  const covered = new Map(), removed = [];
  for (let i=sorted.length-1; i>=0; i--) {
    const a = sorted[i], st = a[MOTION], s = st.effect && st.effect[MOTION];
    if (!s || !shared.has(effectBox(s)) || !s.tracks || s.tracks.detached || (st.kind !== 'script' && !st.gone) ||
        !(st.timeline instanceof DocumentTimeline) || animPlayState(st) !== 'finished' ||
        effectNow(s).progress === null) continue;
    const box = effectBox(s);
    let props = covered.get(box);
    if (props && st.replaceState === 'active' && s.tracks.every(track => props.has(track[0]))) {
      st.replaceState = 'removed';
      removed.push([a, animNow(st), animClock(st)]);
      deactivate(a);
    } else {
      if (!props) covered.set(box, props = new Set());
      for (const [k] of s.tracks) props.add(k);
    }
  }
  if (!removed.length) return;
  // Removing a lower additive effect can change the surviving sample.
  for (const a of sorted) {
    const e = a[MOTION].effect;
    if (e && covered.has(effectBox(e[MOTION])) && live.has(a)) activate(a);
  }
  K.motionNow();
  queueMicrotask(() => setTimeout(() => {
    for (let i=removed.length-1; i>=0; i--) {
      const [a,currentTime,timelineTime] = removed[i];
      fire(a, new AnimationPlaybackEvent('remove', {currentTime,timelineTime}));
    }
  }, 0));
};
// Start what the styles have come to say since last time.
let checked = -1, sampledVersion = -1;
K.motionCheck = () => {
  if (moving || $.renderVersion(true) === checked) return;
  K.motion(true);
  checked = $.renderVersion(true);
};
// Take up what the style sheets now say, then bring everything up to now.
let lastTreeVer = -1, lastMotionDoc = null;
K.motion = fresh => {
  if (moving || !G.document) return;
  moving = true;
  try {
    svgSample();
    if (waitingPlayback.size && !playbackQueued && !fresh) completePlayback();
    // Script effects also use the CSS override layer. Its presence alone
    // does not imply a CSS animation or transition needs reconciliation.
    let found = $.motion(fresh);
    if (customEffects.size) checkRegistrations();
    if (found && found[4] && $.renderVersion(true) !== resolvedAt) {
      for (const n of found[4]) {
        const set = contextEffects.get(n);
        if (!set) continue;
        for (const a of set) {
          const e = a[MOTION].effect;
          if (!e || e[MOTION].target !== n) continue;
          e[MOTION].tracks = null;
          activate(a);
        }
      }
    }
    if (found && !cssAnims.size && !transitions.size &&
        !found[0].length && !found[1].length && !found[2].length && !found[3].length) found = null;
    if (found) {
      const f0 = found[0], f1 = found[1], f2 = found[2], f3 = found[3];
      if (f0.length) resolveBoxes(f0, 1);
      if (f1.length) resolveBoxes(f1, 4);
      if (f2.length) resolveBoxes(f2, 2);
      if (f3.length) resolveBoxes(f3, 1);
      const treeVer = $.version(true);
      const treeChanged = treeVer !== lastTreeVer || G.document !== lastMotionDoc;
      lastTreeVer = treeVer;
      lastMotionDoc = G.document;
      // A source or scope can change independently of the animation's
      // own element, including a change to a sibling's class.
      let changedBoxes;
      for (const [box, by] of cssAnims) {
        // Changed animations will bind their new timeline in startCss.
        // Rebinding the old name first would discard their current time.
        if (!by.named || f3.length && (changedBoxes ??= new Set(f3)).has(box)) continue;
        for (const a of by.values()) {
          const st = a[MOTION];
          if (st.scriptTimeline || !st.timelineMode?.startsWith('--')) continue;
          const line = namedTimeline(boxNode(box), st.timelineMode, st.timeline, boxPseudo(box));
          if (line !== st.timeline) a.timeline = line;
        }
      }
      let skipCssAnims = false;
      if (!f3.length && !treeChanged && f0.length === cssAnims.size) {
        skipCssAnims = true;
        for (let i = 0; i < f0.length; i++) if (!cssAnims.has(f0[i])) { skipCssAnims = false; break; }
      }
      if (!skipCssAnims) {
        const on = f0.length ? new Set(f0) : null;
        const other = f3.length ? changedBoxes || new Set(f3) : null;
        let checkedNames = null, allInAnims = true;
        if (on) {
          for (const n of on) {
            if ((other && other.has(n)) || !cssAnims.has(n)) {
              const names = startCss(n);
              if (other && other.has(n)) (checkedNames || (checkedNames = new Map())).set(n, names);
              if (!cssAnims.has(n)) allInAnims = false;
            }
          }
        }
        if (cssAnims.size && (!on || other || treeChanged || !allInAnims || on.size !== cssAnims.size)) {
          for (const [n, by] of cssAnims) {
            const conn = !treeChanged || $.connected(boxNode(n));
            if (on && on.has(n) && !(other && other.has(n)) && conn) continue;
            const names = on && on.has(n) && conn ? (checkedNames && checkedNames.has(n) ? checkedNames.get(n) : animationKeys(motionList($.style(boxNode(n), 'animation-name', boxPseudo(n) || '')))) : null;
            for (const [name, a] of [...by].sort((x, y) => sequenceOrder(x[1], y[1]))) if (!names || !names.includes(name)) { by.delete(name); stopCss(a); }
            if (!by.size) cssAnims.delete(n);
          }
        }
      }
      if (transitions.size) {
        let anew = null;
        for (let i = 0; i < f1.length; i += 4) {
          if (f1[i + 1] !== 'transition-property') continue;
          const box = f1[i];
          if (f1[i + 2] === '' && f1[i + 3] === '') {
            // No before-change style remains for this box.
            const by = transitions.get(box);
            if (by) { for (const a of by.values()) endTransition(a); transitions.delete(box); }
          } else (anew || (anew = new Set())).add(box);
        }
        if (anew) {
          for (const n of anew) {
            const by = transitions.get(n);
            if (!by || (treeChanged && !$.connected(boxNode(n)))) continue;
            const props = transitionProps(n);
            for (const [prop, a] of [...by]) if (!props.some(p => matchesTransitionProp(p, prop))) { by.delete(prop); endTransition(a); }
          }
        }
        for (const [box, by] of transitions) {
          if ((treeChanged && !$.connected(boxNode(box))) || (Array.isArray(box) && !$.animStyles(box[0],box[1]))) {
            for (const a of by.values()) endTransition(a);
            transitions.delete(box);
          }
        }
      }
      for (let i = 0; i < f2.length; i += 2) {
        const box = f2[i];
        COMPUTED.turned(box, f2[i + 1], transitionPropFilter($.style(boxNode(box), 'transition-property', boxPseudo(box) || '')), f1);
      }
      const changed = f1.length ? {} : null;
      if (changed) transitionGeneration++;
      let lastNode = null, lastProps = null;
      for (let i = 0; i < f1.length; i += 4) {
        const el = f1[i], prop = f1[i + 1];
        if (nonTransitionable(prop)) continue;
        if (el !== lastNode) { lastNode = el; lastProps = transitionProps(el); }
        startTransition(el, prop, f1[i + 2], f1[i + 3], lastProps, changed);
      }
    }
    // A style change can attach an animation during this very frame.
    // Sample its clock before rAF even if the playback timer has yet to run.
    if (samplingScroll && waitingPlayback.size) completePlayback(true);
    // Wake, rAF, synchronous layout and settlement can all observe the same
    // instant. A seek invalidates checked even without a DOM mutation.
    if (pendingEffects.size || painted.size || fireSoon.length) {
      if (found || fireSoon.length || sampledVersion !== $.renderVersion(true)) {
        K.motionNow();
        sampledVersion = $.renderVersion(true);
        if (fresh || found) checked = sampledVersion;
      }
    }
    if (!fresh) removeCovered();
    if (contextEffects.size) resolvedAt = $.renderVersion(true);
  } finally { scopeMatches = null; moving = false; }
};
// Held effects keep the last sample until the DOM or an effect changes.
// An infinite animation can advance even when it has no timer deadline.
K.scrollTimelineChanged = () => {
  if (pendingEffects.size && compose().driven) scheduleFrame();
};
K.motionFrame = () => {
  if (pendingEffects.size && compose().driven) {
    checked = sampledVersion = -1;
    lastNowClock = NaN;
  }
  samplingScroll = true;
  const refresh = resampleNames;
  resampleNames = false;
  try { K.motion(refresh || undefined); } finally { samplingScroll = false; }
  if (composition?.driven) $.checkpoint();
};
const resetTimeline = () => { if (K.renderHeld) return; motionAt = null; soonDirty = true; lastNowClock = NaN; if (clockDriven) sampledVersion = -1; };
K.wake = () => { resetTimeline(); if (pendingEffects.size || painted.size || svgTracks.size || svgSamples.size) K.motion(); };
if (K._prejit) K._prejit.push(bezier(0.25, 0.1, 0.25, 1));
