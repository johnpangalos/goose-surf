// ICU 78 maps these legacy zone identifiers to geographic zones.
// Older ICU loses the distinction between EST and a fixed UTC-05:00
// offset during parsing, so normalize only the Unicode tz keyword here.
const zoneAliases = {est:'papty', mst:'usphx', hst:'ushnl', cet:'bebru',
  met:'bebru', wet:'ptlis', eet:'grath'};

// Unicode locale identifiers are stricter than arbitrary BCP 47 tags.
// Validate the language and any transformed language before ICU rewrites
// aliases. Reject duplicate variants and extension singletons.
function canonicalTag(input, call) {
  const lower = input.toLowerCase(), t = lower.split('-');
  let i = 0;
  const fail = () => { throw new RangeError('Invalid language tag'); };
  if (!/^[a-zA-Z0-9-]+$/.test(input) || t.some(k => !k || k.length > 8)) fail();
  const language = () => {
    if (!/^(?:[a-z]{2,3}|[a-z]{5,8})$/.test(t[i] || '')) fail();
    i++;
    if (/^[a-z]{4}$/.test(t[i] || '')) i++;
    if (/^(?:[a-z]{2}|[0-9]{3})$/.test(t[i] || '')) i++;
    const seen = new Set();
    while (/^(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3})$/.test(t[i] || '')) {
      if (seen.has(t[i])) fail();
      seen.add(t[i++]);
    }
  };
  language();
  const extensions = new Set(), literalYes = new Set();
  while (i < t.length) {
    const id = t[i++];
    if (id.length !== 1 || extensions.has(id) || i === t.length) fail();
    if (id === 'x') break;
    extensions.add(id);
    if (t[i].length === 1) fail();
    if (id === 'u') {
      while (i < t.length && t[i].length > 2) i++;
      const seen = new Set();
      while (i < t.length && t[i].length > 1) {
        const key = t[i++];
        if (!/^[a-z0-9][a-z]$/.test(key)) fail();
        const start = i;
        while (i < t.length && t[i].length > 2) i++;
        if (key === 'tz' && i === start + 1 && Object.hasOwn(zoneAliases, t[start])) {
          t[start] = zoneAliases[t[start]];
          input = t.join('-');
        }
        if (!seen.has(key) && i === start + 1 && t[start] === 'yes' && !/^k[bchkn]$/.test(key)) literalYes.add(key);
        seen.add(key);
      }
    } else if (id === 't') {
      if (!/^[a-z][0-9]$/.test(t[i])) language();
      while (i < t.length && t[i].length > 1) {
        if (!/^[a-z][0-9]$/.test(t[i++]) || !(t[i]?.length > 2)) fail();
        while (i < t.length && t[i].length > 2) i++;
      }
    } else {
      while (i < t.length && t[i].length > 1) i++;
    }
  }
  const normalized = call('canonical', input);
  if (!literalYes.size) return normalized;
  // ICU also treats 'yes' as boolean true for non-boolean extension keys.
  const parts = normalized.split('-');
  const start = parts.indexOf('u') + 1;
  for (let j = start; start && j < parts.length && parts[j].length > 1; ++j) {
    if (literalYes.has(parts[j]) && !(parts[j+1]?.length > 2)) parts.splice(++j,0,'yes');
  }
  return parts.join('-');
}
const knownTags = new Map();
export function canonicalLocale(input, call) {
  if (knownTags.has(input)) return knownTags.get(input);
  const tag = canonicalTag(input, call);
  if (knownTags.size >= 128) knownTags.clear();
  knownTags.set(input,tag);
  return tag;
}

// Canonical tags come from ICU. Separate their language ID, Unicode
// keywords, other extensions and private use before applying replacements.
export function localeData(tag, method, options, call) {
  const keys = {ca:'calendar', co:'collation', fw:'firstDayOfWeek', hc:'hourCycle',
    kf:'caseFirst', kn:'numeric', nu:'numberingSystem'};
  const parts = tag => {
    const t = tag.split('-');
    const language = t.shift();
    const script = t[0]?.length === 4 && /^[A-Z]/.test(t[0]) ? t.shift() : undefined;
    const region = t[0]?.length === 2 || /^[0-9]{3}$/.test(t[0]) ? t.shift() : undefined;
    const variants = [], other = [], attributes = [], u = {};
    let privateUse = '';
    while (t.length && t[0].length > 1) variants.push(t.shift());
    while (t.length) {
      const id = t.shift();
      if (id === 'x') { privateUse = 'x-' + t.join('-'); break; }
      if (id !== 'u') {
        other.push(id);
        while (t.length && t[0].length > 1) other.push(t.shift());
        continue;
      }
      while (t.length && t[0].length > 2) attributes.push(t.shift());
      while (t[0]?.length === 2) {
        const key = t.shift(), value = [];
        while (t.length && t[0].length > 2) value.push(t.shift());
        u[key] = value.join('-');
      }
    }
    return {language,script,region,variants,u,attributes,other,privateUse};
  };
  const p = parts(tag);
  const base = (p, o) => [o.language || p.language, o.script || p.script, o.region || p.region,
    o.variants || p.variants.join('-')].filter(Boolean).join('-');
  if (method) {
    const preferred = {getCalendars:'ca',getCollations:'co',getHourCycles:'hc',getNumberingSystems:'nu'}[method];
    if (preferred && p.u[preferred] !== undefined) return [p.u[preferred]];
    if (method === 'getTimeZones' && !p.region) return null;
    const sd = p.u.sd?.match(/^(?:[a-z]{2}|[0-9]{3})/);
    if (sd && !p.region && !p.u.rg && (method === 'getHourCycles' || method === 'getWeekInfo'))
      tag = base(p, {region:sd[0]});
    const result = call(method, tag);
    if (method === 'getCollations') result.sort();
    if (method === 'getWeekInfo') {
      const first = ['mon','tue','wed','thu','fri','sat','sun'].indexOf(p.u.fw);
      if (first >= 0) result.firstDay = first + 1;
    }
    return result;
  }
  if (Object.keys(options).length) {
    if (options.variants !== undefined && p.u.va === 'posix') delete p.u.va;
    for (const [k,name] of Object.entries(keys)) {
      if (options[name] !== undefined) p.u[k] = String(options[name]);
    }
    const ext = [...p.attributes];
    for (const [k,v] of Object.entries(p.u)) {
      ext.push(k);
      if (v && v !== 'true') ext.push(v);
    }
    tag = canonicalLocale([base(p,options), ...p.other, ext.length ? 'u-' + ext.join('-') : '', p.privateUse].filter(Boolean).join('-'), call);
  }
  const r = parts(tag), info = call('localeInfo', tag);
  const result = {tag, ...info, language:r.language, region:r.region, script:r.script,
    variants:r.variants.join('-') || (r.u.va === 'posix' ? 'posix' : undefined), lists:{}};
  for (const [k,name] of Object.entries(keys)) result[name] = k === 'kn' ? r.u.kn === '' : r.u[k];
  return result;
}
