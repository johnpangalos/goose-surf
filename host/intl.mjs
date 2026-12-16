import { createRequire } from 'node:module';
import { nativeIntl } from './native-intl.mjs';
import { canonicalLocale, localeData } from './locale.mjs';
import { durationText } from './duration.mjs';

// Load ICU on first use. A script-engine-only build can still use Node.
const loadService = () => {
  if (process.env.KS_NODE_INTL === 'node') return null;
  try {
    return createRequire(import.meta.url)('../out/ks-intl.node');
  } catch (error) {
    if (process.env.KS_NODE_INTL === 'native' ||
        !['MODULE_NOT_FOUND', 'ERR_DLOPEN_FAILED', 'ERR_DLOPEN_DISABLED'].includes(error.code)) throw error;
    return null;
  }
};
let service;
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

// Query locale lists lazily. Looking up an unsupported numbering system
// must not prevent constructing a locale with a valid Unicode extension.
const lists = new Set(['getCalendars', 'getCollations', 'getHourCycles', 'getNumberingSystems', 'getTimeZones', 'getTextInfo', 'getWeekInfo']);
const localeQuery = (method, tag) => {
  if (method === 'canonical') return Intl.getCanonicalLocales(tag)[0];
  const l = new Intl.Locale(tag);
  if (method === 'localeInfo') {
    const max = l.maximize();
    return {baseName:l.baseName, max:max.toString(), min:max.minimize().toString()};
  }
  if (method === 'getTextInfo') {
    const script = l.script || l.maximize().script;
    if (!script || ['Zyyy', 'Zzzz', 'Zinh', 'Zxxx', 'Brai'].includes(script)) return {};
    const names = formatter('DisplayNames', 'en', {type:'script', fallback:'none'});
    if (!names.of(script)) return {};
    // Nastaliq is written right to left, like the Arabic script.
    if (script === 'Aran') return {direction:'rtl'};
  }
  if (!lists.has(method)) throw new TypeError('Unknown locale query');
  // Older Node versions expose the same data through accessors.
  return l[method]?.() ?? l[method[3].toLowerCase() + method.slice(4)] ?? null;
};

// Node's ICU can group the UTF-16 halves of exponent digits separately,
// just like the native adapter's ICU. Only repair runs of decimal digits.
const repairExponent = text => text.replace(/([\uD800-\uDBFF])\1+([\uDC00-\uDFFF]{2,})/g,
  (run, lead, trails) => {
    if (run.length !== 2 * trails.length) return run;
    const digits = trails.split('').map(t => lead + t).join('');
    return /^\p{Decimal_Number}+$/u.test(digits) ? digits : run;
  });
const run = ({ cls, method, locales, options, args }) => {
  if (cls === 'Temporal') {
    const cal = options.calendar === 'islamicc' ? 'islamic-civil' : options.calendar === 'ethiopic-amete-alem' ? 'ethioaa' : options.calendar;
    let d;
    if (method === 'calFields') {
      d = new Temporal.PlainDate(options.year, options.month, options.day, cal);
    } else if (method === 'calResolve') {
      const bag = { calendar: cal, year: options.year, day: options.day };
      if (options.monthCode) bag.monthCode = options.monthCode;
      else bag.month = options.month;
      d = Temporal.PlainDate.from(bag, { overflow: 'constrain' });
    } else throw new TypeError('unknown Temporal helper');
    const iso = d.withCalendar('iso8601');
    const out = { isoYear: iso.year, isoMonth: iso.month, isoDay: iso.day, year: d.year, month: d.month, monthCode: d.monthCode, day: d.day, monthsInYear: d.monthsInYear, daysInMonth: d.daysInMonth };
    if (d.eraYear !== undefined) out.eraYear = d.eraYear;
    // Align chinese/dangi with Node's ICU4C DateTimeFormat when ICU4X Temporal differs by 1 day.
    if (cal === 'chinese' || cal === 'dangi') {
      const probe = Date.UTC(iso.year, iso.month - 1, iso.day, 12);
      if (Number.isFinite(probe)) {
        const pts = formatter('DateTimeFormat', `en-u-ca-${cal}`, { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(probe);
        const dayPart = pts.find(p => p.type === 'day')?.value;
        const monPart = pts.find(p => p.type === 'month')?.value;
        const ryPart = pts.find(p => p.type === 'relatedYear')?.value;
        if (dayPart && /^\d+$/.test(dayPart)) out.day = Number(dayPart);
        if (ryPart && /^-?\d+$/.test(ryPart)) out.year = Number(ryPart);
        if (monPart) {
          const leap = monPart.endsWith('bis');
          const mn = parseInt(monPart, 10);
          if (mn >= 1 && mn <= 12) out.monthCode = 'M' + String(mn).padStart(2, '0') + (leap ? 'L' : '');
        }
      }
    }
    return out;
  }
  if (cls === 'Locale') return localeData(canonicalLocale(locales[0], localeQuery), method, options ?? {}, localeQuery);
  if (cls === 'Intl') {
    if (method === 'getCanonicalLocales') return [...new Set(locales.map(l => canonicalLocale(l, localeQuery)))];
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
  let temporalKind = null;
  if (cls === 'DateTimeFormat') {
    if (options?._temporal) {
      temporalKind = options._temporal;
      options = { ...options };
      delete options._temporal;
    }
    const depCal = c => c === 'islamic' || c === 'islamic-rgsa';
    if (depCal(options?.calendar)) options = { ...options, calendar: 'islamic-tbla' };
    if (Array.isArray(locales) && locales.some(l => typeof l === 'string' && /-u-(?:.*-)?ca-(?:islamic(?:-rgsa)?)(?=-[a-z0-9]{1,2}(?:-|$)|$)/i.test(l))) {
      locales = locales.map(l => typeof l === 'string' ? l.replace(/(-u-(?:.*-)?ca-)(islamic(?:-rgsa)?)(?=-[a-z0-9]{1,2}(?:-|$)|$)/i, '$1islamic-tbla') : l);
    }
  }
  const f = formatter(cls, locales, options);
  if (cls === 'DateTimeFormat' && temporalKind && (method === 'format' || method === 'formatToParts' || method === 'formatRange' || method === 'formatRangeToParts')) {
    const decodeMs = ms => {
      const z = Math.floor(ms / 86400000);
      const rem = ms - z * 86400000;
      const h = Math.floor(rem / 3600000), mi = Math.floor((rem % 3600000) / 60000), sec = Math.floor((rem % 60000) / 1000), milli = Math.floor(rem % 1000);
      const zz = z + 719468, era = Math.floor(zz / 146097), doe = zz - era * 146097;
      const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
      let y = yoe + era * 400;
      const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
      const mp = Math.floor((5 * doy + 2) / 153);
      const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
      const m = mp + (mp < 10 ? 3 : -9);
      if (m <= 2) y++;
      return { y, m, d, h, mi, sec, milli };
    };
    const makeNodeTemporal = ({ y, m, d, h, mi, sec, milli }) => {
      // Older Node hosts have Intl but no Temporal. The page has already
      // selected the fields and UTC for plain values. Preserve years 0–99.
      if (typeof Temporal === 'undefined') {
        const date = new Date(0);
        date.setUTCFullYear(y, m - 1, d);
        date.setUTCHours(h, mi, sec, milli);
        return date.getTime();
      }
      const cal = f.resolvedOptions().calendar;
      if (temporalKind === 'PlainDate') return new Temporal.PlainDate(y, m, d, cal);
      if (temporalKind === 'PlainDateTime') return new Temporal.PlainDateTime(y, m, d, h, mi, sec, milli, 0, 0, cal);
      if (temporalKind === 'PlainYearMonth') return new Temporal.PlainYearMonth(y, m, cal, d);
      if (temporalKind === 'PlainMonthDay') return new Temporal.PlainMonthDay(m, d, cal, y);
      if (temporalKind === 'PlainTime') return new Temporal.PlainTime(h, mi, sec, milli);
      return 0;
    };
    const toNodeTemporal = ms => makeNodeTemporal(decodeMs(ms));
    // Node 26 rejects out-of-TimeClip PlainDate/PlainDateTime and applies a Julian cutover to ancient gregory dates;
    // project proleptic Gregorian/ISO extreme dates modulo 400 years (exact weekday/leap congruence) and patch the year.
    const clipped = args.some(a => typeof a === 'number' && Math.abs(a) > 8.64e15 - 86400000);
    if (!clipped) {
      return f[method](...args.map(toNodeTemporal));
    }
    const formatExtreme = ms => {
      const ro = f.resolvedOptions();
      const parts = decodeMs(ms);
      if (ro.calendar === 'iso8601' || ro.calendar === 'gregory') {
        const yRef = ((parts.y % 400) + 400) % 400 + 2000;
        const pts = f.formatToParts(makeNodeTemporal({ ...parts, y: yRef }));
        const numFmt = formatter('NumberFormat', ro.locale, { numberingSystem: ro.numberingSystem, useGrouping: false });
        const dispYear = ro.calendar === 'gregory' && parts.y <= 0 ? 1 - parts.y : parts.y;
        const yearStr = numFmt.format(dispYear);
        const bcEra = ro.era && parts.y <= 0 && ro.calendar === 'gregory'
          ? formatter('DateTimeFormat', ro.locale, { era: ro.era, year: 'numeric', calendar: 'gregory', timeZone: 'UTC' }).formatToParts(Date.UTC(-1000, 5, 15)).find(p => p.type === 'era')?.value
          : null;
        return pts.map(p => {
          if (p.type === 'year') return { ...p, value: yearStr };
          if (p.type === 'era' && bcEra) return { ...p, value: bcEra };
          return p;
        });
      }
      return f.formatToParts(toNodeTemporal(ms));
    };
    if (method === 'formatToParts') return formatExtreme(args[0]);
    if (method === 'format') return formatExtreme(args[0]).map(p => p.value).join('');
    const p1 = formatExtreme(args[0]).map(p => ({ ...p, source: 'startRange' }));
    const p2 = formatExtreme(args[1]).map(p => ({ ...p, source: 'endRange' }));
    const same = p1.length === p2.length && p1.every((p, i) => p.type === p2[i].type && p.value === p2[i].value);
    const out = same ? p1.map(p => ({ ...p, source: 'shared' })) : [...p1, { type: 'literal', value: ' \u2013 ', source: 'shared' }, ...p2];
    return method === 'formatRangeToParts' ? out : out.map(p => p.value).join('');
  }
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
  const exponent = cls === 'NumberFormat' && (options?.notation === 'scientific' || options?.notation === 'engineering');
  if (cls === 'NumberFormat' && method === 'formatMany') {
    const values = args[0];
    if (!Array.isArray(values) || values.length > 2048 || values.some(x => typeof x !== 'string' || x.length > 32))
      throw new TypeError('Invalid number input');
    const result = values.map(x => f.format(Number(x)));
    return exponent ? result.map(repairExponent) : result;
  }
  if (exponent && method.startsWith('format')) {
    const result = f[method](...args);
    if (typeof result === 'string') return repairExponent(result);
    for (const part of result) if (part.type === 'exponentInteger') part.value = repairExponent(part.value);
    return result;
  }
  if (cls === 'Segmenter' && method === 'segmentAt') {
    const part = f.segment(args[0]).containing(args[1]);
    return part && [part.index, part.index + part.segment.length];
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
  if (service === undefined) service = loadService();
  if (service) return nativeIntl(o, service);
  try {
    // Without the ICU adapter, Node still has dictionary word boundaries.
    if (o.cls === 'TextLayout') {
      const it = new Intl.Segmenter('und', {granularity:'word'});
      return Array.from(it.segment(o.args[0]), s => s.index + s.segment.length);
    }
    return { value: run({ ...o, locales: o.locales ?? [], args: (o.args ?? []).map(value) }) };
  } catch (e) {
    return { error: String(e.message), name: e instanceof RangeError ? 'RangeError' : 'TypeError' };
  }
};
