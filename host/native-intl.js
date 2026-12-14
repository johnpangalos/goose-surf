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

// One precision plan drives both resolvedOptions and ICU. Combining
// significant and fraction precision is different from rounding twice.
function numberPlan(o, options, call, locale, plural, resolved) {
  const notation = options.notation ?? 'standard', compact = notation === 'compact';
  const display = options.compactDisplay ?? 'short';
  const requested = options.roundingPriority ?? 'auto';
  const increment = options.roundingIncrement ?? 1;
  let min = 0, max = 3;
  if (plural) {
    o.type = options.type ?? 'cardinal';
    o.notation = notation;
    if (compact) o.compactDisplay = display;
  } else {
    if (resolved) o.numberingSystem = call('digits', locale);
    o.style = options.style ?? 'decimal';
    if (o.style === 'currency') {
      o.currency = options.currency;
      o.currencyDisplay = options.currencyDisplay ?? 'symbol';
      o.currencySign = options.currencySign ?? 'standard';
      if (notation === 'standard') min = max = call('currencyDigits', locale, o, o.currency);
    } else if (o.style === 'unit') {
      o.unit = options.unit;
      o.unitDisplay = options.unitDisplay ?? 'short';
    } else if (o.style === 'percent') max = 0;
  }
  if (increment !== 1) max = min;
  const fraction = options.minimumFractionDigits !== undefined || options.maximumFractionDigits !== undefined;
  const significant = options.minimumSignificantDigits !== undefined || options.maximumSignificantDigits !== undefined;
  const implicit = compact && requested === 'auto' && !fraction && !significant;
  const priority = implicit ? 'morePrecision' : requested;
  o.minimumIntegerDigits = options.minimumIntegerDigits ?? 1;
  if (implicit) {
    if (!plural) { o.minimumFractionDigits = 0; o.maximumFractionDigits = 0; }
    o.minimumSignificantDigits = 1;
    o.maximumSignificantDigits = 2;
  } else {
    if (priority !== 'auto' || !significant) {
      min = options.minimumFractionDigits ?? Math.min(min, options.maximumFractionDigits ?? min);
      max = options.maximumFractionDigits ?? Math.max(max, min);
      if (min > max || (increment !== 1 && min !== max)) throw new RangeError('Invalid fraction digits');
      o.minimumFractionDigits = min;
      o.maximumFractionDigits = max;
    }
    if (priority !== 'auto' || significant) {
      o.minimumSignificantDigits = options.minimumSignificantDigits ?? 1;
      o.maximumSignificantDigits = options.maximumSignificantDigits ?? 21;
    }
  }
  if (plural) {
    if (resolved) {
      const categories = call('pluralCategories', locale, o);
      o.pluralCategories = ['zero','one','two','few','many','other'].filter(s => categories.includes(s));
    }
  } else {
    o.useGrouping = options.useGrouping ?? (compact ? 'min2' : 'auto');
    o.notation = notation;
    if (compact) o.compactDisplay = display;
    o.signDisplay = options.signDisplay ?? 'auto';
  }
  o.roundingIncrement = increment;
  o.roundingMode = options.roundingMode ?? 'halfExpand';
  o.roundingPriority = priority;
  o.trailingZeroDisplay = options.trailingZeroDisplay ?? 'auto';
}

function numberSkeleton(o) {
  const stems = [];
  if (o.notation === 'compact') stems.push('compact-' + o.compactDisplay);
  else if (o.notation !== 'standard') stems.push(o.notation);
  if (o.unit) {
    stems.push('unit/' + o.unit, 'unit-width-' + (o.unitDisplay === 'long' ? 'full-name' : o.unitDisplay));
  } else if (o.currency) {
    const width = {symbol:'short', narrowSymbol:'narrow', code:'iso-code', name:'full-name'};
    stems.push('currency/' + o.currency, 'unit-width-' + width[o.currencyDisplay]);
  } else if (o.style === 'percent') stems.push('percent', 'scale/100');
  if (o.useGrouping === false) stems.push('group-off');
  if (o.useGrouping === 'always') stems.push('group-on-aligned');
  if (o.useGrouping === 'min2') stems.push('group-min2');
  if (o.signDisplay) {
    const sign = {auto:'',never:'never',always:'always',exceptZero:'except-zero',negative:'negative'}[o.signDisplay];
    const accounting = o.currencySign === 'accounting' && sign !== 'never';
    if (accounting || sign) stems.push(['sign',accounting ? 'accounting' : '',sign].filter(Boolean).join('-'));
  }
  if (o.minimumIntegerDigits > 1) stems.push('integer-width/+' + '0'.repeat(o.minimumIntegerDigits));
  const mode = {ceil:'ceiling', floor:'floor', expand:'up', trunc:'down', halfCeil:'half-ceiling',
    halfFloor:'half-floor', halfExpand:'half-up', halfTrunc:'half-down', halfEven:'half-even'};
  stems.push('rounding-mode-' + mode[o.roundingMode]);
  const min = o.minimumFractionDigits ?? 0, max = o.maximumFractionDigits ?? 0;
  let precision;
  if (o.roundingIncrement !== 1) {
    const digits = String(o.roundingIncrement).padStart(min + 1, '0');
    precision = 'precision-increment/' + (min ? digits.slice(0,-min) + '.' + digits.slice(-min) : digits);
  } else {
    precision = max ? '.' + '0'.repeat(min) + '#'.repeat(max-min) : 'precision-integer';
    if (o.maximumSignificantDigits !== undefined) {
      const sig = '@'.repeat(o.minimumSignificantDigits) + '#'.repeat(o.maximumSignificantDigits-o.minimumSignificantDigits);
      precision = o.roundingPriority === 'auto' ? sig : precision + '/' + sig + (o.roundingPriority === 'morePrecision' ? 'r' : 's');
    }
  }
  if (o.trailingZeroDisplay === 'stripIfInteger') precision += '/w';
  stems.push(precision);
  return stems.join(' ');
}

// Keep a decimal argument exact, including integers wider than 53 bits.
// Numeric strings follow JavaScript syntax, which also allows hex, binary,
// octal, whitespace and an empty string.
function decimalArgument(arg) {
  if (typeof arg !== 'string') return arg.n ?? arg.b;
  const text = arg.trim();
  if (/^0(?:x[0-9a-f]+|b[01]+|o[0-7]+)$/i.test(text)) return String(BigInt(text));
  const n = Number(text);
  if (!Number.isFinite(n)) return String(n);
  if (n === 0) return Object.is(n, -0) ? '-0' : '0';
  return text;
}

const numberLocales = new Map();
function numericLocale(tag, plural, call) {
  const base = tag.split(/-[a-z0-9]-/i)[0], key = (plural ? 'p' : 'n') + base;
  if (!numberLocales.has(key)) {
    if (numberLocales.size >= 128) numberLocales.clear();
    numberLocales.set(key,call(plural ? 'pluralLocale' : 'numberLocale', base));
  }
  return numberLocales.get(key);
}
let lastNumberPlan;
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
    const numeric = cls === 'NumberFormat' || cls === 'PluralRules';
    const accepts = tag => numeric ? !!numericLocale(tag, cls === 'PluralRules', call)
      : call(cls === 'Collator' ? 'collatorLocale' : 'supportedLocale', tag);
    if (method === 'supportedLocalesOf') {
      if (options.localeMatcher !== undefined && !['lookup','best fit'].includes(options.localeMatcher))
        throw new RangeError('Invalid localeMatcher');
      return {value:tags.filter(accepts)};
    }
    let locale = (tags.length > 1 ? tags.find(accepts) : tags[0]) || 'en-US';
    const o = {locale};
    const dateFormat = cls === 'DateTimeFormat' || cls === 'Date';
    if (numeric) {
      // Only a supported nu keyword participates in number formatting.
      // An option can override the digits without changing the locale tag.
      const plural = cls === 'PluralRules';
      const base = numericLocale(locale, plural, call) || numericLocale('en-US', plural, call) || 'en-US';
      const nu = locale.split('-x-')[0].match(/-u-(?:[a-z0-9]{2,8}-)*?nu-([a-z0-9]{3,8})(?=-|$)/i)?.[1];
      const valid = value => value && availableValues('numberingSystem', call).includes(value);
      const preferred = cls === 'NumberFormat' && valid(nu) ? nu : '';
      const digits = valid(options.numberingSystem) ? options.numberingSystem : preferred;
      o.locale = base + (preferred && preferred === digits ? '-u-nu-' + preferred : '');
      locale = base + (digits ? '-u-nu-' + digits : '');
    } else if (dateFormat || cls === 'RelativeTimeFormat') {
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
    } else if (cls === 'NumberFormat' || cls === 'PluralRules') {
      const plural = cls === 'PluralRules';
      if (resolved) {
        numberPlan(o, options, call, locale, plural, true);
        return {value:o};
      }
      const key = JSON.stringify([cls,locale,options]);
      if (key !== lastNumberPlan?.key) {
        const settings = {};
        numberPlan(settings, options, call, locale, plural, false);
        lastNumberPlan = {key, skeleton:numberSkeleton(settings), settings};
      }
      const {skeleton, settings} = lastNumberPlan;
      o.skeleton = skeleton;
      if (plural) o.type = settings.type;
      if (!plural && method === 'formatMany') return {value:call('numbers', locale, o, args[0])};
      const a = decimalArgument(args[0]);
      const pair = range || method === 'selectRange';
      const b = pair ? decimalArgument(args[1]) : undefined;
      if (pair && (a === 'NaN' || b === 'NaN')) throw new RangeError('Invalid range');
      const name = plural ? (pair ? 'pluralRange' : 'select') : (pair ? 'numberRange' : 'number');
      let result = call(name, locale, o, a, b);
      if (result === false && name === 'number') {
        result = call(name, locale, {...settings, ...o}, a);
      }
      if (o.parts) {
        for (const part of result) {
          if (settings.unit === 'percent' && part.type === 'percentSign') part.type = 'unit';
          if (part.type !== 'integer') continue;
          const input = part.source === 'endRange' ? b : a;
          if (input === 'NaN') part.type = 'nan';
          if (input === 'Infinity' || input === '-Infinity') part.type = 'infinity';
        }
      }
      return {value:result};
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
