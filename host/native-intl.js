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
let zoneNames;
function namedZone(tz, call) {
  if (/^[+-]\d\d:\d\d$/.test(tz)) return tz;
  if (/^utc$/i.test(tz)) return 'UTC';
  if (!zoneNames) zoneNames = new Map(call('zoneNames','und').map(id => [id.toLowerCase(), id]));
  const name = zoneNames.get(tz.toLowerCase());
  if (!name) throw new RangeError('Invalid time zone');
  return name;
}

// Unicode date fields are order-independent in a skeleton. The resolved
// widths are the ones actually chosen for the locale, including stand-alone
// month forms and a possible two-digit hour or minute.
const dateWidths = {numeric:1,'2-digit':2,short:3,long:4,narrow:5};
const dateZones = {short:'z',long:'zzzz',shortOffset:'O',longOffset:'OOOO',shortGeneric:'v',longGeneric:'vvvv'};
const hourCodes = {h11:'K', h12:'h', h23:'H', h24:'k'};
const datePatterns = new Map();
function datePlan(tag, options, call) {
  const key = JSON.stringify([tag, options]);
  if (datePatterns.has(key)) return datePatterns.get(key);
  const base = numericLocale(tag, false, call) || 'en-US';
  const ask = nativeLocale(tag, null, {}, call);
  const localeKeys = [], formatKeys = [], styleKeys = [];
  const option = (k, name, test) => {
    const given = ask[name];
    const value = test(options[name]) ? options[name] : test(given) ? given : undefined;
    if (value) {
      formatKeys.push(k, value);
      if (k !== 'hc') styleKeys.push(k, value);
      if (value === given) localeKeys.push(k, value);
    }
    return value;
  };
  if (options.calendar === 'islamicc') options = {...options, calendar:'islamic-civil'};
  if (options.calendar === 'ethiopic-amete-alem') options = {...options, calendar:'ethioaa'};
  const calendar = option('ca','calendar', k => k && availableValues('calendar', call).includes(k));
  const cycles = Object.keys(hourCodes);
  let cycle = option('hc','hourCycle', k => options.hour12 === undefined && cycles.includes(k));
  if (options.hour12 !== undefined || !cycle && (options.hour || options.timeStyle)) {
    const preferred = call('getHourCycles', base)[0];
    const alt = options.hour12 ? (ask.language === 'ja' ? 'h11' : 'h12') : 'h23';
    cycle = options.hour12 === undefined || options.hour12 === preferred.startsWith('h1') ? preferred : alt;
    if (options.hour12 !== undefined) formatKeys.push('hc', cycle);
  }
  const system = option('nu','numberingSystem', k => k && availableValues('numberingSystem', call).includes(k));
  const extend = list => base + (list.length ? '-u-' + list.join('-') : '');
  const locale = extend(formatKeys);
  const defaultCal = call('calendar', locale);
  const resolved = {
    locale:extend(localeKeys), calendar:calendar || (defaultCal === 'islamic' || defaultCal === 'islamic-rgsa' ? 'islamic-tbla' : defaultCal),
    numberingSystem:system || call('digits', locale), timeZone:namedZone(options.timeZone || 'UTC', call)
  };
  const timeZone = /^[+-]/.test(resolved.timeZone) ? 'GMT' + resolved.timeZone : resolved.timeZone;
  const {dateStyle, timeStyle, _temporal} = options;
  const fields = {weekday:'E', era:'G', year:'y', month:'M', day:'d', dayPeriod:'B',
    hour:hourCodes[cycle] || 'j', minute:'m', second:'s'};
  let skeleton = '';
  for (const [k,ch] of Object.entries(fields))
    if (options[k] !== undefined) skeleton += ch.repeat(dateWidths[options[k]]);
  if (options.fractionalSecondDigits) skeleton += 'S'.repeat(options.fractionalSecondDigits);
  if (options.timeZoneName) skeleton += dateZones[options.timeZoneName];
  let chosen = call('datePattern', locale, {skeleton,dateStyle,timeStyle});
  if (_temporal && (dateStyle || timeStyle)) {
    let fskel = chosen.skeleton;
    if (_temporal === 'PlainYearMonth') fskel = fskel.replace(/[^GyYuUrML]/g, '');
    else if (_temporal === 'PlainMonthDay') fskel = fskel.replace(/[^MLd]/g, '');
    else if (_temporal === 'PlainTime' || _temporal === 'PlainDateTime') fskel = fskel.replace(/[zZvVOxX]/g, '');
    if (fskel && fskel !== chosen.skeleton) chosen = call('datePattern', locale, {skeleton:fskel});
  }
  let pattern = chosen.pattern;
  skeleton = chosen.skeleton;
  if (timeStyle && formatKeys.includes('hc')) {
    // When only the cycle changes within a 12/24 hour family, keep
    // localized punctuation and field widths from the original style.
    const original = call('datePattern', extend(styleKeys), {dateStyle, timeStyle});
    const oldHour = original.skeleton.match(/[hHkK]+/)?.[0];
    if (oldHour) {
      if (hourCodes[cycle] === oldHour[0]) {
        pattern = original.pattern;
        skeleton = original.skeleton;
      } else if (/[hK]/.test(oldHour) === cycle.startsWith('h1')) pattern = original.pattern;
      else {
        const requested = original.skeleton.replace(/[aBb]+/g, '').replace(/[hHkK]/g, hourCodes[cycle]);
        pattern = call('datePattern', locale, {skeleton:requested}).pattern;
      }
    }
  }
  const hour = skeleton.match(/[hHkK]/);
  if (hour) {
    cycle ||= cycles.find(k => hourCodes[k] === hour[0]);
    resolved.hourCycle = cycle;
    resolved.hour12 = cycle.startsWith('h1');
    // ICU sometimes normalizes the cycle within the 12/24 hour family.
    const ch = hourCodes[cycle];
    pattern = pattern.replace(/'[^']*'|[hHkK]/g, m => m[0] === "'" ? m : ch);
    skeleton = skeleton.replace(/[hHkK]/g, ch);
  }
  if (dateStyle || timeStyle) {
    if (dateStyle) resolved.dateStyle = dateStyle;
    if (timeStyle) resolved.timeStyle = timeStyle;
  } else {
    const numericWidth = n => n === 2 ? '2-digit' : 'numeric';
    const nameWidth = n => n >= 5 ? 'narrow' : n === 4 ? 'long' : 'short';
    const map = {weekday:/[Eec]+/,era:/G+/,year:/y+/,month:/[ML]+/,day:/d+/,
      dayPeriod:/[Bb]+/,hour:/[hHkK]+/,minute:/m+/,second:/s+/};
    for (const [k,re] of Object.entries(map)) {
      const n = skeleton.match(re)?.[0].length;
      if (!n || k === 'era' && n < 3 && !options.era) continue;
      resolved[k] = k === 'month' && n >= 3 || ['weekday','era','dayPeriod'].includes(k)
        ? nameWidth(n) : numericWidth(n);
    }
    if (options.fractionalSecondDigits) resolved.fractionalSecondDigits = options.fractionalSecondDigits;
    if (options.timeZoneName) resolved.timeZoneName = options.timeZoneName;
  }
  const plan = {resolved,locale,timeZone,pattern,skeleton};
  if (datePatterns.size >= 128) datePatterns.clear();
  datePatterns.set(key,plan);
  return plan;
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
    if (cls === 'Temporal') return {value:call(method, 'en', options)};
    const tags = [...new Set(locales.map(l => canonicalLocale(l, call)))];
    if (method === 'supportedValuesOf') return {value:availableValues(args[0],call)};
    if (method === 'getCanonicalLocales') return {value:tags};
    if (method === 'lower' || method === 'upper') return {value:call(method,tags[0],{},args[0])};
    if (method === 'validateTimeZone') return {value:namedZone(args[0],call)};
    if (cls === 'Locale') return {value:nativeLocale(tags[0], method, options, call)};
    const numeric = cls === 'NumberFormat' || cls === 'PluralRules' ||
      cls === 'DurationFormat' || cls === 'RelativeTimeFormat';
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
      const preferred = !plural && valid(nu) ? nu : '';
      const digits = valid(options.numberingSystem) ? options.numberingSystem : preferred;
      o.locale = base + (preferred && preferred === digits ? '-u-nu-' + preferred : '');
      locale = base + (digits ? '-u-nu-' + digits : '');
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
    if (cls === 'DurationFormat') {
      if (resolved) {
        o.numberingSystem = call('digits', locale);
        o.style = options.style;
        for (const name of durationUnits) {
          o[name + 's'] = options[name + 's'];
          o[name + 'sDisplay'] = options[name + 'sDisplay'];
        }
        if (options.fractionalDigits !== undefined) o.fractionalDigits = options.fractionalDigits;
        return {value:o};
      }
      return {value:durationText(options, arg, o.parts, {
        number(settings, decimal) {
          const plan = {};
          numberPlan(plan, settings, call, locale, false, false);
          const request = {skeleton:numberSkeleton(plan), parts:true};
          const result = call('number', locale, request, decimal);
          return result === false ? call('number', locale, {...plan, ...request}, decimal) : result;
        },
        separator() {
          const pattern = call('datePattern', locale, {skeleton:'HHmmss'}).pattern;
          return /[HhKk]\.m/.test(pattern) ? '.' : ':';
        },
        list: (opts, texts) => call('list', locale, opts, texts),
      })};
    }
    if (cls === 'DisplayNames') {
      if (options.type === undefined) throw new TypeError('Missing type');
      o.style = choice('style',['long','short','narrow'],'long');
      o.type = choice('type',['language','region','script','currency','calendar','dateTimeField']);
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
    } else if (dateFormat) {
      const plan = datePlan(locale, options, call);
      if (resolved) return {value:plan.resolved};
      locale = plan.locale;
      o.timeZone = plan.timeZone;
      o.skeleton = plan.skeleton;
      o.pattern = plan.pattern;
      if (range || method === 'format' || o.parts || cls === 'Date') {
        const r = range ? interval('dateRange') : run('date');
        // Normalize CLDR's thin spaces around range separators and
        // narrow no-break spaces before day periods, also in literals.
        const spaces = s => s.replace(/[\u2009\u202f]/g, ' ');
        if (!o.parts) r.value = spaces(r.value);
        else for (const part of r.value) part.value = spaces(part.value);
        return r;
      }
    } else if (cls === 'ListFormat') {
      o.type = choice('type', ['conjunction','disjunction','unit'], 'conjunction');
      o.style = choice('style', ['long','short','narrow'], 'long');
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
      if (method === 'segment' || method === 'segmentAt') return run(method);
    } else return unsupported;
    return resolved ? {value:o} : unsupported;
  } catch (e) {
    return {name:e.name, error:e.message};
  }
}
