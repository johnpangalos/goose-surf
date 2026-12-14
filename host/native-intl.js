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
function canonicalLocale(input, call) {
  if (knownTags.has(input)) return knownTags.get(input);
  const tag = canonicalTag(input, call);
  if (knownTags.size >= 128) knownTags.clear();
  knownTags.set(input,tag);
  return tag;
}

// Canonical tags come from ICU. Separate their language ID, Unicode
// keywords, other extensions and private use before applying replacements.
function nativeLocale(tag, method, options, call) {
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

// The page owns Intl objects. Normalize common options here and send only
// the primitive operation to ICU. Report unsupported operations explicitly.
const units = 'acre bit byte celsius centimeter day degree fahrenheit fluid-ounce foot gallon gigabit gigabyte gram hectare hour inch kilobit kilobyte kilogram kilometer liter megabit megabyte meter microsecond mile mile-scandinavian milliliter millimeter millisecond minute month nanosecond ounce percent petabyte pound second stone terabit terabyte week yard year'.split(' ');
const valueLists = new Map();
function availableValues(name, call) {
  if (name === 'unit') return units;
  if (!valueLists.has(name)) {
    if (!['calendar','collation','currency','numberingSystem','timeZone'].includes(name)) throw new RangeError('Invalid key');
    const entries = call('supportedValues', 'und', {}, name);
    valueLists.set(name,[...new Set(entries)].sort());
  }
  return valueLists.get(name);
}

function nativeIntl({cls, method, locales = [], options = {}, args = []}) {
  const call = (method, locale, options, a, b) => {
    const json = bridge(25, 0, JSON.stringify({method, locale, options, a, b}));
    if (!json) throw new RangeError('Invalid locale or unsupported Intl operation');
    return JSON.parse(json);
  };
  const unsupported = {error:'Unsupported native Intl operation', name:'TypeError'};
  try {
    const tags = [...new Set(locales.map(l => canonicalLocale(l, call)))];
    if (method === 'supportedValuesOf') return {value:availableValues(args[0],call)};
    if (method === 'getCanonicalLocales') return {value:tags};
    if (cls === 'Locale') return {value:nativeLocale(tags[0], method, options, call)};
    const accepts = tag => call(cls === 'Collator' ? 'collatorLocale' : 'supportedLocale', tag);
    if (method === 'supportedLocalesOf') {
      if (options.localeMatcher !== undefined && !['lookup','best fit'].includes(options.localeMatcher))
        throw new RangeError('Invalid localeMatcher');
      return {value:tags.filter(accepts)};
    }
    let locale = (tags.length > 1 ? tags.find(accepts) : tags[0]) || 'en-US';
    const o = {locale};
    const dateFormat = cls === 'DateTimeFormat' || cls === 'Date';
    if (dateFormat || cls === 'NumberFormat' || cls === 'RelativeTimeFormat') {
      const ext = {};
      for (const key of dateFormat ? ['calendar','numberingSystem'] : ['numberingSystem']) {
        if (options[key] === undefined) continue;
        const text = String(options[key]);
        if (!/^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/i.test(text)) throw new RangeError('Invalid option ' + key);
        if (availableValues(key, call).includes(text)) ext[key] = text;
      }
      if (ext.calendar || ext.numberingSystem) locale = nativeLocale(locale, null, ext, call).tag;
    }
    const resolved = method === 'resolvedOptions';
    const arg = args[0];
    const value = arg && typeof arg === 'object' ? arg.n ?? arg.b : arg;
    const range = method === 'formatRange' || method === 'formatRangeToParts';
    if (method === 'formatToParts' || method === 'formatRangeToParts') o.parts = true;
    const interval = name => {
      const end = args[1]?.n ?? args[1]?.b ?? args[1];
      if (Number.isNaN(Number(value)) || Number.isNaN(Number(end))) throw new RangeError('Invalid range');
      return {value:call(name, locale, o, String(value), String(end))};
    };
    const run = name => ({value:call(name, locale, o, String(value), args[1])});
    const choice = (key, values, fallback) => {
      const v = options[key] ?? fallback;
      if (!values.includes(v)) throw new RangeError('Invalid option ' + key);
      return v;
    };
    if (cls === 'DisplayNames') {
      if (options.type === undefined) throw new TypeError('Missing type');
      o.type = choice('type',['language','region','script','currency','calendar','dateTimeField']);
      o.style = choice('style',['long','short','narrow'],'long');
      o.fallback = choice('fallback',['code','none'],'code');
      const display = choice('languageDisplay',['dialect','standard'],'dialect');
      if (o.type === 'language') o.languageDisplay = display;
      if (method === 'of') {
        const original = String(value);
        let code = original;
        const invalid = () => { throw new RangeError('Invalid display name code'); };
        if (o.type === 'language') {
          if (!/^(?:[a-z]{2,3}|[a-z]{5,8})(?:-[a-z]{4})?(?:-[a-z]{2}|-\d{3})?(?:-[\da-z]{5,8}|-\d[\da-z]{3})*$/i.test(code)) invalid();
          code = call('canonical',code);
        } else if (o.type === 'region' || o.type === 'currency') {
          if (!(o.type === 'region' ? /^([a-z]{2}|\d{3})$/i : /^[a-z]{3}$/i).test(code)) invalid();
          if (o.type === 'currency') {
            code = code.toUpperCase();
            // The display-name repertoire is the same one exposed through
            // supportedValuesOf. ICU can also name withdrawn currency codes.
            if (!availableValues('currency',call).includes(code)) return {value:o.fallback === 'code' ? code : null};
          }
        } else if (o.type === 'script') {
          if (!/^[a-z]{4}$/i.test(code)) invalid();
        } else if (o.type === 'calendar') {
          if (!/^[a-z\d]{3,8}(-[a-z\d]{3,8})*$/i.test(code)) invalid();
          if (code !== code.toLowerCase()) return {value:o.fallback === 'code' ? original : null};
        }
        const label = call('displayName',locale,o,code);
        return {value:label || (o.fallback === 'code' ? original : null)};
      }
    } else if (cls === 'NumberFormat') {
      o.style = choice('style', ['decimal','percent','currency','unit'], 'decimal');
      if (resolved) o.numberingSystem = call('digits', locale);
      if (o.style === 'unit') {
        if (options.unit === undefined) throw new TypeError('Unit is required');
        const parts = String(options.unit).split('-per-');
        if (parts.length > 2 || parts.some(p => !units.includes(p))) throw new RangeError('Invalid unit');
        o.unit = options.unit;
        o.unitDisplay = choice('unitDisplay', ['long','short','narrow'], 'short');
      }
      if (o.style === 'currency') {
        if (options.currency === undefined) throw new TypeError('Currency code is required');
        o.currency = String(options.currency).toUpperCase();
        if (!/^[A-Z]{3}$/.test(o.currency)) throw new RangeError('Invalid currency');
      }
      const digits = (key, min, max, fallback) => {
        if (options[key] === undefined) return fallback;
        const x = Math.floor(Number(options[key]));
        if (!(x >= min && x <= max)) throw new RangeError('Invalid option ' + key);
        return x;
      };
      const fraction = o.currency ? call('currencyDigits', locale, o, o.currency) : 0;
      o.minimumIntegerDigits = digits('minimumIntegerDigits',1,21,1);
      o.minimumFractionDigits = digits('minimumFractionDigits',0,100,Math.min(fraction, options.maximumFractionDigits ?? fraction));
      o.maximumFractionDigits = digits('maximumFractionDigits',o.minimumFractionDigits,100,
        Math.max(o.minimumFractionDigits, o.style === 'decimal' || o.style === 'unit' ? 3 : fraction));
      o.useGrouping = options.useGrouping ?? 'auto';
      if (range || (o.unit && !resolved)) {
        const min = o.minimumFractionDigits, max = o.maximumFractionDigits;
        o.skeleton = ['rounding-mode-half-up', max ? '.'+'0'.repeat(min)+'#'.repeat(max-min) : 'precision-integer',
          'integer-width/+'+'0'.repeat(o.minimumIntegerDigits), o.useGrouping ? '' : 'group-off',
          o.unit ? 'unit/'+o.unit+' unit-width-'+(o.unitDisplay === 'long' ? 'full-name' : o.unitDisplay) :
          o.currency ? 'currency/'+o.currency : o.style === 'percent' ? 'percent scale/100' : ''
        ].filter(Boolean).join(' ');
        const result = range ? interval('numberRange') : run('unitNumber');
        // ICU marks a short percent unit as a percent sign. ECMA-402
        // distinguishes unit formatting from scaling a decimal by 100.
        if (o.unit === 'percent' && o.parts)
          for (const part of result.value) if (part.type === 'percentSign') part.type = 'unit';
        return result;
      }
      if (method === 'format' || o.parts) return run('number');
    } else if (cls === 'DateTimeFormat' || cls === 'Date') {
      o.timeZone = options.timeZone ?? 'UTC';
      if (resolved) {
        o.calendar = call('calendar', locale);
        o.numberingSystem = call('digits', locale);
      }
      const fields = {weekday:'E',year:'y',month:'M',day:'d',hour:options.hour12 === false ? 'H' : options.hour12 ? 'h' : 'j',minute:'m',second:'s'};
      for (const k of Object.keys(fields)) if (options[k] !== undefined) o[k] = options[k];
      if (!Object.keys(fields).some(k => k in o)) {
        if (method !== 'toLocaleTimeString') o.year = o.month = o.day = 'numeric';
        if (cls === 'Date' && method !== 'toLocaleDateString') o.hour = o.minute = o.second = 'numeric';
      }
      if (!resolved) {
        const widths = {'numeric':1,'2-digit':2,short:3,long:4,narrow:5};
        o.skeleton = Object.keys(fields).map(k => !(k in o) ? '' : fields[k].repeat(widths[o[k]] ?? 1)).join('');
        if (range) return interval('dateRange');
        if (method === 'format' || o.parts || cls === 'Date') return run('date');
      }
    } else if (cls === 'ListFormat') {
      o.style = choice('style', ['long','short','narrow'], 'long');
      o.type = choice('type', ['conjunction','disjunction','unit'], 'conjunction');
      if (method === 'format' || o.parts) {
        const parts = arg.length ? call('list', locale, o, arg) : [];
        return {value:o.parts ? parts : parts.map(p => p.value).join('')};
      }
    } else if (cls === 'PluralRules') {
      o.type = choice('type', ['cardinal','ordinal'], 'cardinal');
      if (method === 'select') return run('select');
      if (method === 'selectRange') {
        o.skeleton = 'rounding-mode-half-up .###';
        return interval('pluralRange');
      }
    } else if (cls === 'RelativeTimeFormat') {
      o.style = choice('style', ['long','short','narrow'], 'long');
      o.numeric = choice('numeric', ['always','auto'], 'always');
      if (resolved) o.numberingSystem = call('digits', locale);
      else {
        if (!Number.isFinite(Number(value))) throw new RangeError('Invalid relative time');
        const unit = args[1].replace(/s$/, '');
        return {value:call('relative', locale, o, String(value), unit)};
      }
    } else if (cls === 'Collator') {
      choice('localeMatcher', ['lookup','best fit'], 'best fit');
      o.usage = choice('usage', ['sort','search'], 'sort');
      if (options.collation !== undefined) {
        const co = String(options.collation);
        if (!/^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/i.test(co)) throw new RangeError('Invalid collation');
        o.collation = co;
      }
      if (options.numeric !== undefined) o.numeric = !!options.numeric;
      if (options.caseFirst !== undefined)
        o.caseFirst = choice('caseFirst', ['upper','lower','false']);
      o.sensitivity = choice('sensitivity', ['base','accent','case','variant'], 'variant');
      if (options.ignorePunctuation !== undefined) o.ignorePunctuation = !!options.ignorePunctuation;
      if (resolved) return {value:call('collatorOptions', locale, o)};
      if (method === 'order') return {value:call('order', locale, o, arg)};
      if (method === 'compare') return run('compare');
    } else if (cls === 'Segmenter') {
      o.granularity = choice('granularity',['grapheme','word','sentence'],'grapheme');
      if (method === 'segment') return run('segment');
    } else return unsupported;
    return resolved ? {value:o} : unsupported;
  } catch (e) {
    return {name:e.name, error:e.message};
  }
}
