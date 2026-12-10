// ------------------------------------------- values between processes
// A structured clone as JSON text: every object is an entry of one list, so
// that cycles and shared references survive.
const packValue = value => {
  const list = [], seen = new Map();
  const ref = v => {
    if (v === undefined) return ['u'];
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : ['n', Object.is(v, -0) ? '-0' : String(v)];
    if (typeof v === 'bigint') return ['b', String(v)];
    if (seen.has(v)) return ['o', seen.get(v)];
    const at = list.length;
    seen.set(v, at);
    list.push(null);
    list[at] = body(v);
    return ['o', at];
  };
  const fields = v => Object.keys(v).map(k => [k, ref(v[k])]);
  const body = v => {
    if (Array.isArray(v)) return ['A', v.length, fields(v)];
    if (v instanceof Date) return ['D', v.getTime()];
    if (v instanceof RegExp) return ['R', v.source, v.flags];
    if (v instanceof Map) return ['M', [...v].map(([a, b]) => [ref(a), ref(b)])];
    if (v instanceof Set) return ['S', [...v].map(ref)];
    if (v instanceof Error) return ['E', v.name, str(v.message), str(v.stack)];
    if (v instanceof File) return ['F', btoa(v._d), v.name, v.type, v.lastModified];
    if (v instanceof Blob) return ['B', btoa(v._d), v.type];
    if (v instanceof ArrayBuffer) return ['Y', btoa(pack(v))];
    if (ArrayBuffer.isView(v)) return ['T', v[Symbol.toStringTag] || 'DataView', ref(v.buffer), v.byteOffset, v.length === undefined ? v.byteLength : v.length];
    return ['O', fields(v)];
  };
  const root = ref(structuredClone(value));
  return JSON.stringify([root, list]);
};
const unpackValue = text => {
  const [root, list] = JSON.parse(text), made = [];
  const val = r => {
    if (!Array.isArray(r)) return r;
    switch (r[0]) { case 'u': return undefined; case 'n': return r[1] === '-0' ? -0 : Number(r[1]); case 'b': return BigInt(r[1]); }
    const at = r[1];
    if (made[at] !== undefined) return made[at];
    const e = list[at];
    let o;
    switch (e[0]) {
      case 'A': o = made[at] = []; o.length = e[1]; for (const [k, v] of e[2]) o[k] = val(v); return o;
      case 'O': o = made[at] = {}; for (const [k, v] of e[1]) Object.defineProperty(o, k, { value: val(v), writable: true, enumerable: true, configurable: true }); return o;
      case 'D': return made[at] = new Date(e[1]);
      case 'R': return made[at] = new RegExp(e[1], e[2]);
      case 'M': o = made[at] = new Map(); for (const [a, b] of e[1]) o.set(val(a), val(b)); return o;
      case 'S': o = made[at] = new Set(); for (const a of e[1]) o.add(val(a)); return o;
      case 'E': { const C = /^(Eval|Range|Reference|Syntax|Type|URI)Error$/.test(e[1]) ? G[e[1]] : Error; o = made[at] = new C(e[2]); hide(o, 'stack', e[3]); return o; }
      case 'F': case 'B': o = made[at] = e[0] === 'F' ? new File([], e[2], { type: e[3], lastModified: e[4] }) : new Blob([], { type: e[2] }); hide(o, '_d', atob(e[1])); return o;
      case 'Y': return made[at] = unpack(atob(e[1])).buffer;
      case 'T': { const b = val(e[2]), C = e[1] === 'DataView' ? DataView : G[e[1]]; return made[at] = new C(b, e[3], e[4]); }
    }
  };
  return val(root);
};
