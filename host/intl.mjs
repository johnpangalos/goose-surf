import { durationText } from './duration.mjs';

// Intl for pages: the engine has no locale data of its own, so formats are
// made here and their results sent over.
const CLASSES = new Set(['NumberFormat', 'DateTimeFormat', 'PluralRules', 'RelativeTimeFormat', 'ListFormat', 'Collator', 'DisplayNames', 'Segmenter', 'DurationFormat'].filter(c => Intl[c]));
const METHODS = new Set(['format', 'formatToParts', 'formatRange', 'formatRangeToParts', 'select', 'selectRange', 'compare', 'of', 'resolvedOptions']);
const DATES = new Set(['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']);
const MOST = 400;

const made = new Map();
const formatter = (cls, locales, options) => {
  const key = JSON.stringify([cls, locales, options]);
  let f = made.get(key);
  if (!f) {
    f = new Intl[cls](locales, options);
    if (made.size >= MOST) made.clear();
    made.set(key, f);
  }
  return f;
};

// Numbers JSON cannot carry come as {n} and {b}.
const value = a => (a === null || typeof a !== 'object' || Array.isArray(a) ? a : 'n' in a ? Number(a.n) : 'b' in a ? BigInt(a.b) : a);

const PARTS = ['baseName', 'calendar', 'caseFirst', 'collation', 'firstDayOfWeek', 'hourCycle', 'language', 'numberingSystem', 'numeric', 'region', 'script', 'variants'];
const LISTS = ['getCalendars', 'getCollations', 'getHourCycles', 'getNumberingSystems', 'getTimeZones', 'getTextInfo', 'getWeekInfo'];
const locale = (tag, options) => {
  const l = new Intl.Locale(tag, options), o = { tag: l.toString(), max: l.maximize().toString(), min: l.minimize().toString(), lists: {} };
  for (const k of PARTS) o[k] = l[k];
  for (const k of LISTS) o.lists[k] = l[k]?.() ?? null;
  return o;
};

const run = ({ cls, method, locales, options, args }) => {
  if (cls === 'Locale') return locale(locales[0], options);
  if (cls === 'Intl') {
    if (method === 'getCanonicalLocales') return Intl.getCanonicalLocales(locales);
    if (method === 'lower') return args[0].toLocaleLowerCase(locales);
    if (method === 'upper') return args[0].toLocaleUpperCase(locales);
    if (method === 'validateTimeZone') return new Intl.DateTimeFormat('en', {timeZone:args[0]}).resolvedOptions().timeZone;
    if (method === 'supportedValuesOf') {
      const list = Intl.supportedValuesOf(args[0]);
      return args[0] === 'calendar' ? list.filter(c => c !== 'islamic' && c !== 'islamic-rgsa') : list;
    }
  }
  if (cls === 'Date' && DATES.has(method)) return new Date(args[0])[method](locales, options);
  if (!CLASSES.has(cls)) throw new TypeError('not a constructor');
  if (method === 'supportedLocalesOf') return Intl[cls].supportedLocalesOf(locales, options);
  // An unsupported option does not supersede a usable Unicode locale keyword.
  if (options?.numberingSystem && !Intl.supportedValuesOf('numberingSystem').includes(options.numberingSystem))
    options = {...options, numberingSystem:undefined};
  if (cls === 'DateTimeFormat') {
    const depCal = c => c === 'islamic' || c === 'islamic-rgsa';
    if (depCal(options?.calendar)) options = { ...options, calendar: 'islamic-tbla' };
    if (Array.isArray(locales) && locales.some(l => typeof l === 'string' && /-u-(?:.*-)?ca-(?:islamic(?:-rgsa)?)(?=-|$)/i.test(l))) {
      locales = locales.map(l => typeof l === 'string' ? l.replace(/(-u-(?:.*-)?ca-)(islamic(?:-rgsa)?)(?=-|$)/i, '$1islamic-tbla') : l);
    }
  }
  const f = formatter(cls, locales, options);
  if (cls === 'DurationFormat' && (method === 'format' || method === 'formatToParts')) {
    const {locale, numberingSystem} = f.resolvedOptions();
    return durationText(options, args[0], method === 'formatToParts', {
      number: (settings, decimal) => formatter('NumberFormat', locale, {...settings, numberingSystem}).formatToParts(decimal),
      separator() {
        const clock = formatter('DateTimeFormat', locale, {hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
        return clock.formatToParts(0).some(p => p.type === 'literal' && p.value === '.') ? '.' : ':';
      },
      list: (opts, texts) => formatter('ListFormat', locale, opts).formatToParts(texts),
    });
  }
  if (cls === 'Collator' && method === 'order') {
    const items = args[0];
    if (!Array.isArray(items) || items.length > 8192 || items.some(v => typeof v !== 'string')) throw new TypeError('Invalid sort input');
    return items.map((_, i) => i).sort((a, b) => f.compare(items[a], items[b]));
  }
  if (cls === 'NumberFormat' && method === 'formatMany') {
    const values = args[0];
    if (!Array.isArray(values) || values.length > 2048 || values.some(x => typeof x !== 'string' || x.length > 32))
      throw new TypeError('Invalid number input');
    return values.map(x => f.format(Number(x)));
  }
  if (method === 'segment') return [...f.segment(args[0])].map(s => [s.index, s.isWordLike]);
  if (!METHODS.has(method) || typeof f[method] !== 'function') throw new TypeError('not a function');
  if (cls === 'DateTimeFormat' && (method === 'format' || method === 'formatToParts')) {
    const ro = f.resolvedOptions();
    if (ro.era && (ro.calendar === 'coptic' || ro.calendar.startsWith('islamic-'))) {
      const pts = f.formatToParts(...args);
      let patched = false;
      if (ro.calendar === 'coptic' && !pts.some(p => p.type === 'era')) {
        const refEra = f.formatToParts(Date.UTC(2000, 5, 15)).find(p => p.type === 'era')?.value;
        if (refEra) {
          pts.push({ type: 'era', value: refEra });
          patched = true;
        }
      } else if (ro.calendar.startsWith('islamic-')) {
        const y = pts.find(p => p.type === 'year');
        const e = pts.find(p => p.type === 'era');
        if (y && e && (y.value.startsWith('-') || y.value.startsWith('\u2212') || Number(args[0]) < Date.UTC(622, 6, 16))) {
          e.value = ro.era === 'long' ? 'Before Hijra' : 'BH';
          patched = true;
        }
      }
      if (patched) return method === 'formatToParts' ? pts : pts.map(p => p.value).join('');
    }
  }
  return f[method](...args);
};

export const intl = o => {
  try {
    return { value: run({ ...o, locales: o.locales ?? [], args: (o.args ?? []).map(value) }) };
  } catch (e) {
    return { error: String(e.message), name: e instanceof RangeError ? 'RangeError' : 'TypeError' };
  }
};
