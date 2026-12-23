// --------------------------------------------------------------- Temporal
// Core Temporal value types and Intl formatting integration (#84, #85).
(() => {
  const TEMPORAL = $.symbol('temporal');
  const MAX_NS = 8640000000000000000000n;
  const MIN_DAY = -100000001; // -271821-04-19
  const MAX_DAY = 100000000;  // +275760-09-13
  const DAY_MS = 86400000;

  const CALENDARS = new Set([
    'iso8601', 'gregory', 'buddhist', 'chinese', 'coptic', 'dangi',
    'ethioaa', 'ethiopic', 'hebrew', 'indian', 'islamic-civil',
    'islamic-tbla', 'islamic-umalqura', 'japanese', 'persian', 'roc',
  ]);
  const CAL_ALIAS = { 'islamicc': 'islamic-civil', 'ethiopic-amete-alem': 'ethioaa' };
  const canonCal = raw => {
    if (raw === undefined) return 'iso8601';
    if (typeof raw !== 'string') throw new TypeError('Calendar must be a string');
    const s = raw.toLowerCase();
    // Accept ISO strings containing [u-ca=...] if passed as calendar arg in some helpers
    const m = /^([a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*)$/.exec(s);
    if (!m) throw new RangeError('Invalid calendar: ' + raw);
    const id = CAL_ALIAS[s] || s;
    if (!CALENDARS.has(id)) throw new RangeError('Unsupported calendar: ' + raw);
    return id;
  };
  const checkZone = raw => {
    if (typeof raw !== 'string') throw new TypeError('Time zone must be a string');
    if (/^[+-]/.test(raw)) {
      const m = /^([+-])([01]\d|2[0-3])(?::?([0-5]\d))?$/.exec(raw);
      if (!m) throw new RangeError('Invalid time zone: ' + raw);
      const sign = m[2] === '00' && !(+m[3]) ? '+' : m[1];
      return sign + m[2] + ':' + (m[3] || '00');
    }
    if (!/^[a-zA-Z0-9._+\/-]+$/.test(raw)) throw new RangeError('Invalid time zone: ' + raw);
    const canon = K.intlAsk({ cls: 'Intl', method: 'validateTimeZone', args: [raw] });
    return raw.toUpperCase() === 'UTC' ? 'UTC' : canon;
  };
  const parseZoneOffsetMs = tz => {
    if (tz === 'UTC' || tz === 'Etc/UTC' || tz === 'GMT') return 0;
    const m = /^([+-])(\d\d):(\d\d)$/.exec(tz);
    if (!m) return null;
    return (m[1] === '-' ? -1 : 1) * ((+m[2]) * 60 + (+m[3])) * 60000;
  };

  const offsetFormats = new Map();
  // Resolve named-zone offsets at the instant being formatted, including DST.
  const offsetAt = (tz, ms) => {
    const fixed = parseZoneOffsetMs(tz);
    if (fixed !== null) return fixed;
    let fmt = offsetFormats.get(tz);
    if (!fmt) offsetFormats.set(tz, fmt = new G.Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }));
    const name = fmt.formatToParts(ms).find(p => p.type === 'timeZoneName').value;
    if (name === 'GMT') return 0;
    const m = /^GMT([+-])(\d\d):(\d\d)(?::(\d\d))?$/.exec(name);
    if (!m) throw new RangeError('Invalid time zone offset');
    return (m[1] === '-' ? -1 : 1) * ((+m[2] * 60 + +m[3]) * 60 + +(m[4] || 0)) * 1000;
  };
  const toInt = (v, def = 0) => {
    if (v === undefined) return def;
    const n = +v;
    if (!Number.isFinite(n)) throw new RangeError('Temporal field must be finite');
    return Math.trunc(n) + 0;
  };
  const toIntegral = (v, def = 0) => {
    if (v === undefined) return def;
    const n = +v;
    if (!Number.isFinite(n) || Math.trunc(n) !== n) throw new RangeError('Temporal duration field must be an integer');
    return n === 0 ? 0 : n;
  };

  const isLeapIso = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const isoDaysInMonth = (y, m) => m === 2 ? (isLeapIso(y) ? 29 : 28) : (m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31);
  const daysFromCivil = (y, m, d) => {
    let yy = y - (m <= 2 ? 1 : 0);
    const era = Math.floor(yy / 400);
    const yoe = yy - era * 400;
    const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  };
  const checkIsoDate = (y, m, d) => {
    if (![y, m, d].every(Number.isFinite)) throw new RangeError('Missing ISO date fields');
    if (m < 1 || m > 12 || d < 1 || d > isoDaysInMonth(y, m)) throw new RangeError('Invalid ISO date');
    const days = daysFromCivil(y, m, d);
    if (days < MIN_DAY || days > MAX_DAY) throw new RangeError('ISO date out of range');
    return days;
  };
  const checkIsoYearMonth = (y, m, refDay) => {
    if (![y, m, refDay].every(Number.isFinite)) throw new RangeError('Missing ISO year-month fields');
    if (m < 1 || m > 12 || refDay < 1 || refDay > isoDaysInMonth(y, m)) throw new RangeError('Invalid ISO year-month');
    if (y < -271821 || y > 275760 || (y === -271821 && m < 4) || (y === 275760 && m > 9))
      throw new RangeError('ISO year-month out of range');
  };
  const checkIsoTime = (h, mi, s, ms, us, ns) => {
    if (h < 0 || h > 23 || mi < 0 || mi > 59 || s < 0 || s > 59 || ms < 0 || ms > 999 || us < 0 || us > 999 || ns < 0 || ns > 999)
      throw new RangeError('Invalid ISO time');
  };
  const checkIsoDateTime = (y, m, d, h, mi, s, ms, us, ns) => {
    checkIsoTime(h, mi, s, ms, us, ns);
    const days = checkIsoDate(y, m, d);
    if (days === MIN_DAY && h === 0 && mi === 0 && s === 0 && ms === 0 && us === 0 && ns === 0)
      throw new RangeError('ISO date-time out of range');
    return days;
  };
  const floorDivMs = ns => ns >= 0n ? Number(ns / 1000000n) : Number((ns - 999999n) / 1000000n);
  const pad2 = n => String(n).padStart(2, '0');
  const padY = y => y < 0 ? '-' + String(-y).padStart(6, '0') : y > 9999 ? '+' + String(y).padStart(6, '0') : String(y).padStart(4, '0');
  const fmtFrac = (ms, us, ns) => {
    const f = String(ms).padStart(3, '0') + String(us).padStart(3, '0') + String(ns).padStart(3, '0');
    const trimmed = f.replace(/0+$/, '');
    return trimmed ? '.' + trimmed : '';
  };

  // Calendar field cache to keep compare-to-temporal fast across ~18k dates.
  const calCache = new Map();
  const calFields = (calendar, y, m, d) => {
    if (calendar === 'iso8601' || calendar === 'gregory') {
      const out = { isoYear: y, isoMonth: m, isoDay: d, year: y, month: m, monthCode: 'M' + pad2(m), day: d, monthsInYear: 12, daysInMonth: isoDaysInMonth(y, m) };
      if (calendar === 'gregory') out.eraYear = y <= 0 ? 1 - y : y;
      return out;
    }
    const key = calendar + ':' + y + ':' + m + ':' + d;
    let r = calCache.get(key);
    if (!r) {
      r = K.intlAsk({ cls: 'Temporal', method: 'calFields', options: { calendar, year: y, month: m, day: d } });
      if (calCache.size > 4096) calCache.clear();
      calCache.set(key, r);
    }
    return r;
  };
  const calResolve = (calendar, year, month, monthCode, day) => {
    if (calendar === 'iso8601' || calendar === 'gregory') {
      let m = month;
      if (monthCode !== undefined) {
        const mc = /^M(\d\d)$/.exec(String(monthCode));
        if (!mc) throw new RangeError('Invalid monthCode');
        m = +mc[1];
      }
      m = Math.max(1, Math.min(12, m));
      const d = Math.max(1, Math.min(isoDaysInMonth(year, m), day));
      return calFields(calendar, year, m, d);
    }
    const key = 'R:' + calendar + ':' + year + ':' + (monthCode || month) + ':' + day;
    let r = calCache.get(key);
    if (!r) {
      const opts = { calendar, year, day };
      if (monthCode !== undefined) opts.monthCode = String(monthCode);
      else opts.month = month;
      r = K.intlAsk({ cls: 'Temporal', method: 'calResolve', options: opts });
      if (calCache.size > 4096) calCache.clear();
      calCache.set(key, r);
    }
    return r;
  };

  let tempProto = -128;
  const slotOf = (o, kind) => {
    const s = o !== null && o !== undefined && typeof o === 'object' ? o[TEMPORAL] : null;
    if (!s || s.kind !== kind) throw new TypeError(`Incompatible Temporal.${kind} receiver`);
    return s;
  };
  const defTemporal = (name, C, protoProps, statics = {}) => {
    Object.defineProperty(C, 'prototype', { writable: false, enumerable: false });
    $.proto(tempProto--, C.prototype, C);
    for (const [k, desc] of Object.entries(Object.getOwnPropertyDescriptors(protoProps))) {
      Object.defineProperty(C.prototype, k, { ...desc, configurable: true, enumerable: false });
    }
    Object.defineProperty(C.prototype, 'valueOf', { value() { throw new TypeError(`Cannot convert Temporal.${name} to primitive`); }, writable: true, configurable: true, enumerable: false });
    Object.defineProperty(C.prototype, Symbol.toStringTag, { value: 'Temporal.' + name, configurable: true });
    for (const [k, v] of Object.entries(statics)) {
      Object.defineProperty(C, k, { value: v, writable: true, configurable: true, enumerable: false });
    }
    return C;
  };

  const toBigInt = v => {
    if (typeof v === 'number') throw new TypeError('epochNanoseconds must be a BigInt');
    return G.BigInt(v);
  };
  const DUR_KEYS = ['years', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds', 'milliseconds', 'microseconds', 'nanoseconds'];
  const Duration = defTemporal('Duration', function Duration(years = 0, months = 0, weeks = 0, days = 0, hours = 0, minutes = 0, seconds = 0, milliseconds = 0, microseconds = 0, nanoseconds = 0) {
    if (!new.target) throw new TypeError("Constructor Temporal.Duration requires 'new'");
    const vals = [years, months, weeks, days, hours, minutes, seconds, milliseconds, microseconds, nanoseconds].map(v => toIntegral(v, 0));
    let sign = 0;
    for (const n of vals) {
      if (!n) continue;
      const s = n < 0 ? -1 : 1;
      if (sign && sign !== s) throw new RangeError('Temporal.Duration fields must have the same sign');
      sign = s;
    }
    if (Math.abs(vals[0]) >= 4294967296 || Math.abs(vals[1]) >= 4294967296 || Math.abs(vals[2]) >= 4294967296)
      throw new RangeError('Temporal.Duration calendar field out of range');
    const totalNs = (((BigInt(vals[3]) * 24n + BigInt(vals[4])) * 60n + BigInt(vals[5])) * 60n + BigInt(vals[6])) * 1000000000n
      + BigInt(vals[7]) * 1000000n + BigInt(vals[8]) * 1000n + BigInt(vals[9]);
    const lim = 9007199254740992n * 1000000000n;
    if (totalNs >= lim || totalNs <= -lim) throw new RangeError('Temporal.Duration time fields out of range');
    const rec = Object.create(null);
    for (let i = 0; i < 10; i++) rec[DUR_KEYS[i]] = vals[i];
    hide(this, TEMPORAL, { kind: 'Duration', sign, rec });
  }, {
    get years() { return slotOf(this, 'Duration').rec.years; },
    get months() { return slotOf(this, 'Duration').rec.months; },
    get weeks() { return slotOf(this, 'Duration').rec.weeks; },
    get days() { return slotOf(this, 'Duration').rec.days; },
    get hours() { return slotOf(this, 'Duration').rec.hours; },
    get minutes() { return slotOf(this, 'Duration').rec.minutes; },
    get seconds() { return slotOf(this, 'Duration').rec.seconds; },
    get milliseconds() { return slotOf(this, 'Duration').rec.milliseconds; },
    get microseconds() { return slotOf(this, 'Duration').rec.microseconds; },
    get nanoseconds() { return slotOf(this, 'Duration').rec.nanoseconds; },
    get sign() { return slotOf(this, 'Duration').sign; },
    get blank() { return slotOf(this, 'Duration').sign === 0; },
  });

  const Instant = defTemporal('Instant', function Instant(epochNanoseconds) {
    if (!new.target) throw new TypeError("Constructor Temporal.Instant requires 'new'");
    epochNanoseconds = toBigInt(epochNanoseconds);
    checkEpochNs(epochNanoseconds);
    hide(this, TEMPORAL, { kind: 'Instant', ns: epochNanoseconds });
  }, {
    get epochNanoseconds() { return slotOf(this, 'Instant').ns; },
    get epochMilliseconds() { return floorDivMs(slotOf(this, 'Instant').ns); },
    toLocaleString(l = undefined, o = undefined) { slotOf(this, 'Instant'); return new G.Intl.DateTimeFormat(l, o).format(this); },
  });

  // Date.prototype.toTemporalInstant; getTime checks that the receiver is a Date
  const { getTime } = G.Date.prototype;
  Object.defineProperty(G.Date.prototype, 'toTemporalInstant', {
    value: { toTemporalInstant() {
      const t = getTime.call(this);
      if (t !== t) throw new RangeError('Invalid time value');
      return new Instant(BigInt(t) * 1000000n);
    } }.toTemporalInstant,
    writable: true, configurable: true, enumerable: false,
  });

  const dateFieldsOf = s => s.fields || (s.fields = calFields(s.calendar, s.y, s.m, s.d));

  const PlainDate = defTemporal('PlainDate', function PlainDate(isoYear, isoMonth, isoDay, calendar = 'iso8601') {
    if (!new.target) throw new TypeError("Constructor Temporal.PlainDate requires 'new'");
    const y = toInt(isoYear, NaN), m = toInt(isoMonth, NaN), d = toInt(isoDay, NaN);
    const cal = canonCal(calendar);
    checkIsoDate(y, m, d);
    hide(this, TEMPORAL, { kind: 'PlainDate', y, m, d, calendar: cal, fields: null });
  }, {
    get calendarId() { return slotOf(this, 'PlainDate').calendar; },
    toLocaleString(l = undefined, o = undefined) { slotOf(this, 'PlainDate'); return new G.Intl.DateTimeFormat(l, o).format(this); }
  });

  const PlainTime = defTemporal('PlainTime', function PlainTime(hour = 0, minute = 0, second = 0, millisecond = 0, microsecond = 0, nanosecond = 0) {
    if (!new.target) throw new TypeError("Constructor Temporal.PlainTime requires 'new'");
    const h = toInt(hour, 0), mi = toInt(minute, 0), s = toInt(second, 0), ms = toInt(millisecond, 0), us = toInt(microsecond, 0), ns = toInt(nanosecond, 0);
    checkIsoTime(h, mi, s, ms, us, ns);
    hide(this, TEMPORAL, { kind: 'PlainTime', h, mi, s, ms, us, ns });
  }, {
    get hour() { return slotOf(this, 'PlainTime').h; },
    get minute() { return slotOf(this, 'PlainTime').mi; },
    get second() { return slotOf(this, 'PlainTime').s; },
    get millisecond() { return slotOf(this, 'PlainTime').ms; },
    get microsecond() { return slotOf(this, 'PlainTime').us; },
    get nanosecond() { return slotOf(this, 'PlainTime').ns; },
    toLocaleString(l = undefined, o = undefined) { slotOf(this, 'PlainTime'); return new G.Intl.DateTimeFormat(l, o).format(this); }
  });

  const PlainDateTime = defTemporal('PlainDateTime', function PlainDateTime(isoYear, isoMonth, isoDay, hour = 0, minute = 0, second = 0, millisecond = 0, microsecond = 0, nanosecond = 0, calendar = 'iso8601') {
    if (!new.target) throw new TypeError("Constructor Temporal.PlainDateTime requires 'new'");
    const y = toInt(isoYear, NaN), m = toInt(isoMonth, NaN), d = toInt(isoDay, NaN);
    const h = toInt(hour, 0), mi = toInt(minute, 0), s = toInt(second, 0), ms = toInt(millisecond, 0), us = toInt(microsecond, 0), ns = toInt(nanosecond, 0);
    const cal = canonCal(calendar);
    checkIsoDateTime(y, m, d, h, mi, s, ms, us, ns);
    hide(this, TEMPORAL, { kind: 'PlainDateTime', y, m, d, h, mi, s, ms, us, ns, calendar: cal, fields: null });
  }, {
    get calendarId() { return slotOf(this, 'PlainDateTime').calendar; },
    get hour() { return slotOf(this, 'PlainDateTime').h; },
    get minute() { return slotOf(this, 'PlainDateTime').mi; },
    get second() { return slotOf(this, 'PlainDateTime').s; },
    get millisecond() { return slotOf(this, 'PlainDateTime').ms; },
    get microsecond() { return slotOf(this, 'PlainDateTime').us; },
    get nanosecond() { return slotOf(this, 'PlainDateTime').ns; },
    toLocaleString(l = undefined, o = undefined) { slotOf(this, 'PlainDateTime'); return new G.Intl.DateTimeFormat(l, o).format(this); }
  });

  const PlainYearMonth = defTemporal('PlainYearMonth', function PlainYearMonth(isoYear, isoMonth, calendar = 'iso8601', referenceISODay = 1) {
    if (!new.target) throw new TypeError("Constructor Temporal.PlainYearMonth requires 'new'");
    const y = toInt(isoYear, NaN), m = toInt(isoMonth, NaN), d = toInt(referenceISODay, 1);
    const cal = canonCal(calendar);
    checkIsoYearMonth(y, m, d);
    hide(this, TEMPORAL, { kind: 'PlainYearMonth', y, m, d, calendar: cal, fields: null });
  }, {
    get calendarId() { return slotOf(this, 'PlainYearMonth').calendar; },
    toLocaleString(l = undefined, o = undefined) { slotOf(this, 'PlainYearMonth'); return new G.Intl.DateTimeFormat(l, o).format(this); }
  });

  const PlainMonthDay = defTemporal('PlainMonthDay', function PlainMonthDay(isoMonth, isoDay, calendar = 'iso8601', referenceISOYear = 1972) {
    if (!new.target) throw new TypeError("Constructor Temporal.PlainMonthDay requires 'new'");
    const m = toInt(isoMonth, NaN), d = toInt(isoDay, NaN), y = toInt(referenceISOYear, 1972);
    const cal = canonCal(calendar);
    checkIsoDate(y, m, d);
    hide(this, TEMPORAL, { kind: 'PlainMonthDay', y, m, d, calendar: cal, fields: null });
  }, {
    get calendarId() { return slotOf(this, 'PlainMonthDay').calendar; },
    toLocaleString(l = undefined, o = undefined) { slotOf(this, 'PlainMonthDay'); return new G.Intl.DateTimeFormat(l, o).format(this); }
  });

  const ZonedDateTime = defTemporal('ZonedDateTime', function ZonedDateTime(epochNanoseconds, timeZone, calendar = 'iso8601') {
    if (!new.target) throw new TypeError("Constructor Temporal.ZonedDateTime requires 'new'");
    if (typeof epochNanoseconds !== 'bigint') throw new TypeError('epochNanoseconds must be a BigInt');
    if (epochNanoseconds < -MAX_NS || epochNanoseconds > MAX_NS) throw new RangeError('epochNanoseconds out of range');
    const tz = checkZone(timeZone);
    const cal = canonCal(calendar);
    hide(this, TEMPORAL, { kind: 'ZonedDateTime', ns: epochNanoseconds, timeZone: tz, calendar: cal });
  }, {
    get epochNanoseconds() { return slotOf(this, 'ZonedDateTime').ns; },
    get epochMilliseconds() { return floorDivMs(slotOf(this, 'ZonedDateTime').ns); },
    get timeZoneId() { return slotOf(this, 'ZonedDateTime').timeZone; },
    get calendarId() { return slotOf(this, 'ZonedDateTime').calendar; },
    toLocaleString(l = undefined, o = undefined) {
      const s = slotOf(this, 'ZonedDateTime');
      if (o !== undefined && o !== null && o.timeZone !== undefined) throw new TypeError('ZonedDateTime.prototype.toLocaleString does not accept timeZone option');
      const dtf = new G.Intl.DateTimeFormat(l, { ...(o || {}), timeZone: s.timeZone });
      const resolvedCal = dtf.resolvedOptions().calendar;
      if (s.calendar !== 'iso8601' && s.calendar !== resolvedCal) throw new RangeError('Mismatched calendar in ZonedDateTime.prototype.toLocaleString');
      return dtf.format(new Instant(s.ns));
    }
  });

  // -- argument conversion
  const isObj = v => v !== null && (typeof v === 'object' || typeof v === 'function');
  const extend = (target, methods) => {
    for (const k of Object.keys(methods)) Object.defineProperty(target, k, { value: methods[k], writable: true, configurable: true, enumerable: false });
  };
  const getters = (target, defs) => {
    for (const k of Object.keys(defs)) {
      const get = Object.getOwnPropertyDescriptor({ get [k]() { return defs[k](this); } }, k).get;
      Object.defineProperty(target, k, { get, configurable: true, enumerable: false });
    }
  };
  const optionsOf = o => {
    if (o === undefined) return {};
    if (!isObj(o)) throw new TypeError('Temporal options must be an object');
    return o;
  };
  const choice = (o, key, allowed, fallback) => {
    const v = o[key];
    if (v === undefined) return fallback;
    const s = `${v}`;
    if (!allowed.includes(s)) throw new RangeError(`Invalid ${key} option: ${s}`);
    return s;
  };
  const overflowOf = o => choice(o, 'overflow', ['constrain', 'reject'], 'constrain');
  const disambiguationOf = o => choice(o, 'disambiguation', ['compatible', 'earlier', 'later', 'reject'], 'compatible');
  const offsetOptionOf = (o, fallback) => choice(o, 'offset', ['prefer', 'use', 'ignore', 'reject'], fallback);
  const toNum = v => {
    const n = +v;
    if (!Number.isFinite(n)) throw new RangeError('Temporal field must be finite');
    return n;
  };
  const toTrunc = v => Math.trunc(toNum(v)) + 0;
  const toPositive = v => {
    const n = toTrunc(v);
    if (n < 1) throw new RangeError('Temporal field must be positive');
    return n;
  };
  const toPrimitiveString = (v, what) => {
    if (isObj(v)) v = `${v}`;
    if (typeof v !== 'string') throw new TypeError(`${what} must be a string`);
    return v;
  };
  const toMonthCode = v => {
    const s = toPrimitiveString(v, 'monthCode');
    if (!/^M(\d\dL?)$/.test(s) || s === 'M00') throw new RangeError('Invalid monthCode: ' + s);
    return s;
  };
  const OFFSET_STRING = /^([+-])([01]\d|2[0-3])(?:(:?)([0-5]\d)(?:\3([0-5]\d)(?:[.,](\d{1,9}))?)?)?$/;
  const offsetNsOf = text => {
    const m = OFFSET_STRING.exec(text);
    if (!m) throw new RangeError('Invalid offset: ' + text);
    const ns = BigInt((+m[2] * 60 + +(m[4] || 0)) * 60 + +(m[5] || 0)) * 1000000000n + BigInt((m[6] || '').padEnd(9, '0'));
    return m[1] === '-' ? -ns : ns;
  };

  // -- ISO 8601 / RFC 9557 strings
  // Regular expressions, not String.raw: a tagged template that runs at startup
  // keeps the build from embedding the precompiled built-ins (ks_prelude.goose).
  const ANNOTATIONS = /((?:\[[^\[\]]*\])*)/.source;
  const TIME = /(\d{2})(?:(?<sep>:?)(\d{2})(?:\k<sep>(\d{2})(?:[.,](\d{1,9}))?)?)?/.source;
  const OFFSET = /([Zz]|[+-]\d{2}(?:(?::?\d{2}){1,2}(?:[.,]\d{1,9})?)?)?/.source;
  const DATE = /([+-]\d{6}|\d{4})(?<dsep>-?)(\d{2})\k<dsep>(\d{2})/.source;
  const DATE_TIME = new RegExp(`^${DATE}(?:[Tt ]${TIME}${OFFSET})?${ANNOTATIONS}$`);
  const TIME_ONLY = new RegExp(`^([Tt]?)${TIME}${OFFSET}${ANNOTATIONS}$`);
  const YEAR_MONTH = new RegExp(`^([+-]\\d{6}|\\d{4})-?(\\d{2})${ANNOTATIONS}$`);
  const MONTH_DAY = new RegExp(`^(?:--)?(\\d{2})-?(\\d{2})${ANNOTATIONS}$`);
  const parseAnnotations = text => {
    let tz = null, cal = null, calendars = 0, critical = false, first = true;
    for (const [, bang, body] of text.matchAll(/\[(!?)([^\]]*)\]/g)) {
      const eq = body.indexOf('=');
      if (eq < 0) {
        if (!first || !body) throw new RangeError('Invalid time zone annotation');
        tz = body;
      } else {
        const key = body.slice(0, eq), value = body.slice(eq + 1);
        if (!/^[a-z_][a-z0-9_-]*$/.test(key) || !/^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/.test(value)) throw new RangeError('Invalid annotation');
        if (key === 'u-ca') {
          if (cal === null) cal = value;
          calendars++;
          if (bang) critical = true;
        } else if (bang) throw new RangeError('Unknown critical annotation');
      }
      first = false;
    }
    if (calendars > 1 && critical) throw new RangeError('Conflicting calendar annotations');
    return { tz, cal };
  };
  const timeParts = (h, mi, sec, frac) => {
    const f = (frac || '').padEnd(9, '0');
    const t = { h: +(h || 0), mi: +(mi || 0), s: +(sec || 0), ms: +f.slice(0, 3), us: +f.slice(3, 6), ns: +f.slice(6, 9) };
    if (t.h > 23 || t.mi > 59 || t.s > 60) throw new RangeError('Invalid ISO time');
    if (t.s === 60) t.s = 59;
    return t;
  };
  const parseYear = y => {
    if (y === '-000000') throw new RangeError('Invalid ISO year');
    return +y;
  };
  const checkDayOfMonth = (y, m, d) => {
    if (m < 1 || m > 12 || d < 1 || d > isoDaysInMonth(y, m)) throw new RangeError('Invalid ISO date');
  };
  // null when the text is not a date with an optional time
  const parseISO = text => {
    const m = DATE_TIME.exec(text);
    if (!m) return null;
    const y = parseYear(m[1]), mo = +m[3], d = +m[4];
    checkDayOfMonth(y, mo, d);
    const hasTime = m[5] !== undefined;
    const offStr = m[10] || null;
    const offNs = offStr === null ? null : offStr === 'Z' || offStr === 'z' ? 0n : offsetNsOf(offStr);
    return { y, m: mo, d, hasTime, ...timeParts(m[5], m[7], m[8], m[9]), offStr, offNs, z: offStr === 'Z' || offStr === 'z', ...parseAnnotations(m[11]) };
  };
  const badString = (kind, text) => new RangeError(`Invalid Temporal.${kind} string: ${text}`);
  const parsePlain = (kind, text) => {
    const p = parseISO(text);
    if (!p || p.z) throw badString(kind, text);
    return p;
  };
  const parseTimeString = text => {
    const full = parseISO(text);
    if (full) {
      if (!full.hasTime || full.z) throw badString('PlainTime', text);
      return full;
    }
    const m = TIME_ONLY.exec(text);
    if (!m || m[7] === 'Z' || m[7] === 'z') throw badString('PlainTime', text);
    if (!m[1]) {
      // without a T it must not also read as a month-day or a year-month
      const bare = text.replace(/\[.*$/, '');
      const md = /^(\d\d)-?(\d\d)$/.exec(bare), ym = /^\d{4}-?(\d\d)$/.exec(bare);
      if ((md && +md[1] >= 1 && +md[1] <= 12 && +md[2] >= 1 && +md[2] <= isoDaysInMonth(1972, +md[1])) || (ym && +ym[1] >= 1 && +ym[1] <= 12))
        throw badString('PlainTime', text);
    }
    if (m[7]) offsetNsOf(m[7]);
    parseAnnotations(m[8]);
    return timeParts(m[2], m[4], m[5], m[6]);
  };
  // a calendar identifier, or an ISO string that carries one
  const calendarFromString = raw => {
    if (/^[a-zA-Z0-9]{3,8}(-[a-zA-Z0-9]{3,8})*$/.test(raw) && !/^\d{8}$/.test(raw)) return canonCal(raw);
    let m;
    const full = parseISO(raw);
    if (full) return canonCal(full.cal ?? 'iso8601');
    if ((m = YEAR_MONTH.exec(raw)) || (m = MONTH_DAY.exec(raw))) return canonCal(parseAnnotations(m[3]).cal ?? 'iso8601');
    if ((m = TIME_ONLY.exec(raw))) return canonCal(parseAnnotations(m[8]).cal ?? 'iso8601');
    throw new RangeError('Invalid calendar: ' + raw);
  };
  const toCalendar = v => {
    if (isObj(v) && v[TEMPORAL]?.calendar) return v[TEMPORAL].calendar;
    if (typeof v !== 'string') throw new TypeError('Calendar must be a string');
    return calendarFromString(v);
  };
  const calendarOfBag = item => {
    if (item[TEMPORAL]?.calendar) return item[TEMPORAL].calendar;
    const c = item.calendar;
    return c === undefined ? 'iso8601' : toCalendar(c);
  };

  // -- dates and times
  const DAY_NS = 86400000000000n;
  const UNIT_NS = [DAY_NS, 3600000000000n, 60000000000n, 1000000000n, 1000000n, 1000n, 1n]; // DUR_KEYS from days on
  const nsOfUnit = unit => UNIT_NS[unit - 3];
  const MIDNIGHT = { h: 0, mi: 0, s: 0, ms: 0, us: 0, ns: 0 };
  const TIME_KEYS = [['hour', 'h', 23], ['microsecond', 'us', 999], ['millisecond', 'ms', 999], ['minute', 'mi', 59], ['nanosecond', 'ns', 999], ['second', 's', 59]];
  const timeOf = t => ({ h: t.h, mi: t.mi, s: t.s, ms: t.ms, us: t.us, ns: t.ns });
  const nsOfTime = t => BigInt(((t.h * 60 + t.mi) * 60 + t.s) * 1000 + t.ms) * 1000000n + BigInt(t.us * 1000 + t.ns);
  const epochDays = t => daysFromCivil(t.y, t.m, t.d);
  const civilFromDays = days => {
    const t = new Date(days * DAY_MS);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
  };
  const addDays = (date, n) => civilFromDays(epochDays(date) + n);
  const floorDiv = (a, b) => { const q = a / b; return a % b < 0n ? q - 1n : q; };
  // days and time of day from nanoseconds since midnight of the epoch
  const splitNs = ns => {
    const days = floorDiv(ns, DAY_NS), time = ns - days * DAY_NS;
    const rest = Number(time / 1000000n), sub = Number(time % 1000000n);
    return { days: Number(days), h: Math.floor(rest / 3600000), mi: Math.floor(rest / 60000) % 60, s: Math.floor(rest / 1000) % 60, ms: rest % 1000, us: Math.floor(sub / 1000), ns: sub % 1000 };
  };
  const dateTimeFromNs = ns => { const t = splitNs(ns); return { ...civilFromDays(t.days), ...timeOf(t) }; };
  const wallNs = t => BigInt(epochDays(t)) * DAY_NS + nsOfTime(t);
  const compareNumbers = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const compareDate = (a, b) => compareNumbers(a.y, b.y) || compareNumbers(a.m, b.m) || compareNumbers(a.d, b.d);
  const compareDateTime = (a, b) => compareDate(a, b) || compareNumbers(nsOfTime(a), nsOfTime(b));
  const checkDateRange = t => {
    const days = epochDays(t);
    if (!(days >= MIN_DAY && days <= MAX_DAY)) throw new RangeError('ISO date out of range');
    return t;
  };
  const checkDateTimeRange = t => {
    checkIsoDateTime(t.y, t.m, t.d, t.h, t.mi, t.s, t.ms, t.us, t.ns);
    return t;
  };

  // -- the wall clock of a time zone
  const zoneFormats = new Map();
  const offsetNsAt = (tz, ns) => BigInt(offsetAt(tz, Math.max(-8640000000000000, Math.min(8640000000000000, floorDivMs(ns))))) * 1000000n;
  const checkEpochNs = ns => {
    if (ns < -MAX_NS || ns > MAX_NS) throw new RangeError('epochNanoseconds out of range');
    return ns;
  };
  // the instants that show this wall-clock time, and the offsets around it
  const instantsAt = (tz, wall) => {
    const before = offsetNsAt(tz, wall - DAY_NS), after = offsetNsAt(tz, wall + DAY_NS);
    const found = (before === after ? [before] : [before, after]).map(off => wall - off).filter(ns => offsetNsAt(tz, ns) === wall - ns).sort(compareNumbers);
    found.forEach(checkEpochNs);
    return { found, before, after };
  };
  const instantFor = (tz, wall, disambiguation = 'compatible') => {
    const { found, before, after } = instantsAt(tz, wall);
    if (found.length === 1) return found[0];
    if (disambiguation === 'reject') throw new RangeError('Ambiguous or nonexistent wall-clock time');
    if (found.length) return found[disambiguation === 'later' ? found.length - 1 : 0];
    return checkEpochNs(wall - (disambiguation === 'earlier' ? after : before));
  };
  // the first instant in (lo, hi] with another offset than lo has, to the second
  const transitionBetween = (tz, lo, hi) => {
    const before = offsetNsAt(tz, lo);
    let a = floorDiv(lo, 1000000000n), b = floorDiv(hi, 1000000000n);
    while (b - a > 1n) {
      const mid = floorDiv(a + b, 2n);
      if (offsetNsAt(tz, mid * 1000000000n) === before) a = mid; else b = mid;
    }
    return b * 1000000000n;
  };
  const startOfDayNs = (tz, date) => {
    const wall = BigInt(epochDays(date)) * DAY_NS;
    const { found, before, after } = instantsAt(tz, wall);
    if (found.length) return found[0];
    return checkEpochNs(transitionBetween(tz, wall - after, wall - before));
  };
  const toWall = (tz, ns) => dateTimeFromNs(ns + offsetNsAt(tz, ns));
  // the wall-clock time of a ZonedDateTime
  const localOf = s => ({ ...toWall(s.timeZone, s.ns), calendar: s.calendar });
  const formatOffset = ns => { // to the minute, as it is written in a string
    const minutes = Number((( ns < 0n ? -ns : ns) + 30000000000n) / 60000000000n);
    return (ns < 0n && minutes ? '-' : '+') + pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60);
  };
  const exactOffset = ns => {
    const abs = ns < 0n ? -ns : ns, t = splitNs(abs);
    const frac = fmtFrac(t.ms, t.us, t.ns);
    return (ns < 0n ? '-' : '+') + pad2(t.h) + ':' + pad2(t.mi) + (t.s || frac ? ':' + pad2(t.s) + frac : '');
  };
  // an offset written to the minute matches any instant whose offset rounds to it
  const offsetInstant = (tz, wall, offset, option, disambiguation, toMinute) => {
    if (option === 'ignore' || offset === null) return instantFor(tz, wall, disambiguation);
    if (option === 'use') return checkEpochNs(wall - offset);
    const found = instantsAt(tz, wall).found.find(i => {
      const real = wall - i;
      return real === offset || (toMinute && (real + (real < 0n ? -30000000000n : 30000000000n)) / 60000000000n * 60000000000n === offset);
    });
    if (found !== undefined) return found;
    if (option === 'reject') throw new RangeError('The offset does not match the time zone');
    return instantFor(tz, wall, disambiguation);
  };
  const minuteOffset = text => !!text && /^[+-]\d\d(:?\d\d)?$/.test(text);
  const toZone = v => {
    if (v === undefined) throw new TypeError('Missing time zone');
    return zoneArgument(v);
  };
  const zoneKey = tz => {
    if (/^[+-]/.test(tz)) return tz;
    let key = zoneFormats.get(tz);
    if (key === undefined) {
      key = new G.Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone;
      if (key === 'Etc/UTC' || key === 'Etc/GMT' || key === 'GMT') key = 'UTC';
      zoneFormats.set(tz, key);
    }
    return key;
  };
  const sameZone = (a, b) => a === b || zoneKey(a) === zoneKey(b);

  // -- calendar fields of property bags, read in alphabetical order
  const CONVERT = {
    day: toPositive, month: toPositive, monthCode: toMonthCode, year: toTrunc, eraYear: toTrunc,
    era: v => toPrimitiveString(v, 'era'), offset: v => { const s = toPrimitiveString(v, 'offset'); offsetNsOf(s); return s; },
    hour: toTrunc, minute: toTrunc, second: toTrunc, millisecond: toTrunc, microsecond: toTrunc, nanosecond: toTrunc,
    timeZone: v => zoneArgument(v),
  };
  const TIME_NAMES = TIME_KEYS.map(k => k[0]);
  const readFields = (item, names) => {
    const out = {};
    for (const k of [...names].sort()) {
      const v = item[k];
      if (v !== undefined) out[k] = CONVERT[k](v);
    }
    return out;
  };
  const DATE_NAMES = cal => cal === 'gregory' ? ['day', 'era', 'eraYear', 'month', 'monthCode', 'year'] : ['day', 'month', 'monthCode', 'year'];
  const resolveEra = (cal, f) => {
    if (cal !== 'gregory' || (f.era === undefined && f.eraYear === undefined)) return f;
    if (f.era === undefined || f.eraYear === undefined) throw new TypeError('era and eraYear belong together');
    let year;
    if (f.era === 'ce' || f.era === 'ad') year = f.eraYear;
    else if (f.era === 'bce' || f.era === 'bc') year = 1 - f.eraYear;
    else throw new RangeError('Invalid era: ' + f.era);
    if (f.year !== undefined && f.year !== year) throw new RangeError('year does not match era and eraYear');
    return { ...f, year };
  };
  const requireDateFields = (f, needYear, needDay) => {
    if ((needYear && f.year === undefined) || (needDay && f.day === undefined) || (f.month === undefined && f.monthCode === undefined))
      throw new TypeError('Missing Temporal date fields');
  };
  // CalendarDateFromFields, without the range check
  const resolveDate = (cal, fields, overflow) => {
    const f = resolveEra(cal, fields);
    requireDateFields(f, true, true);
    const reject = () => new RangeError('Invalid date');
    if (cal === 'iso8601' || cal === 'gregory') {
      let month = f.month;
      if (f.monthCode !== undefined) {
        const n = +f.monthCode.slice(1, 3);
        if (f.monthCode.length > 3 || n > 12) throw new RangeError('Invalid monthCode: ' + f.monthCode);
        if (month !== undefined && month !== n) throw new RangeError('month does not match monthCode');
        month = n;
      }
      if (Math.abs(f.year) > 300000) throw new RangeError('ISO date out of range');
      if (month > 12) { if (overflow === 'reject') throw reject(); month = 12; }
      const dim = isoDaysInMonth(f.year, month);
      if (f.day > dim && overflow === 'reject') throw reject();
      return { y: f.year, m: month, d: Math.min(f.day, dim) };
    }
    const r = calResolve(cal, f.year, f.month, f.monthCode, f.day);
    if (f.month !== undefined && f.monthCode !== undefined && r.month !== f.month) throw new RangeError('month does not match monthCode');
    if (overflow === 'reject' && (r.day !== f.day || (f.monthCode !== undefined ? r.monthCode !== f.monthCode : r.month !== f.month))) throw reject();
    return { y: r.isoYear, m: r.isoMonth, d: r.isoDay };
  };
  const regulateTime = (f, overflow, base = MIDNIGHT) => {
    const t = timeOf(base);
    for (const [name, k, max] of TIME_KEYS) {
      let v = f[name] === undefined ? t[k] : f[name];
      if (v < 0 || v > max) {
        if (overflow === 'reject') throw new RangeError('Invalid ISO time');
        v = v < 0 ? 0 : max;
      }
      t[k] = v;
    }
    return t;
  };
  // the calendar day in a date's month on which a year-month is kept
  const firstOfMonth = (cal, date) => {
    if (cal === 'iso8601' || cal === 'gregory') return { y: date.y, m: date.m, d: 1 };
    const f = calFields(cal, date.y, date.m, date.d);
    return resolveDate(cal, { year: f.year, monthCode: f.monthCode, day: 1 }, 'constrain');
  };
  const monthDayFrom = (cal, fields, overflow) => {
    const f = resolveEra(cal, fields);
    requireDateFields(f, false, true);
    const iso = cal === 'iso8601' || cal === 'gregory';
    if (iso) {
      if (cal === 'gregory' && f.year === undefined && f.monthCode === undefined) throw new TypeError('Missing year');
      const d = resolveDate(cal, { ...f, year: f.year === undefined ? 1972 : f.year }, overflow);
      return { y: 1972, m: d.m, d: d.d };
    }
    if (f.year === undefined && f.monthCode === undefined) throw new TypeError('Missing monthCode');
    let { monthCode, day } = f;
    if (f.year !== undefined) {
      const d = resolveDate(cal, f, overflow), r = calFields(cal, d.y, d.m, d.d);
      monthCode = r.monthCode; day = r.day;
    }
    // the latest year up to 1972 that has this month and day
    const last = calFields(cal, 1972, 12, 31).year;
    let fallback = null;
    for (let year = last; year > last - 20; year--) {
      const r = calResolve(cal, year, undefined, monthCode, day);
      if (r.monthCode !== monthCode) continue;
      if (r.day === day) {
        if (r.isoYear > 1972) continue;
        return { y: r.isoYear, m: r.isoMonth, d: r.isoDay };
      }
      if (!fallback || r.day > fallback.day) fallback = r;
    }
    if (!fallback || overflow === 'reject') throw new RangeError('Invalid month and day');
    return { y: fallback.isoYear, m: fallback.isoMonth, d: fallback.isoDay };
  };

  // -- making objects
  const make = (C, slots) => {
    const o = Object.create(C.prototype);
    hide(o, TEMPORAL, slots);
    return o;
  };
  const makePlainDate = (date, calendar) => {
    checkDateRange(date);
    return make(PlainDate, { kind: 'PlainDate', y: date.y, m: date.m, d: date.d, calendar, fields: null });
  };
  const makeDateTime = (t, calendar) => {
    checkDateTimeRange(t);
    return make(PlainDateTime, { kind: 'PlainDateTime', y: t.y, m: t.m, d: t.d, ...timeOf(t), calendar, fields: null });
  };
  const makeTime = t => make(PlainTime, { kind: 'PlainTime', ...timeOf(t) });
  const makeYearMonth = (date, calendar) => {
    checkIsoYearMonth(date.y, date.m, date.d);
    return make(PlainYearMonth, { kind: 'PlainYearMonth', y: date.y, m: date.m, d: date.d, calendar, fields: null });
  };
  const makeMonthDay = (date, calendar) => make(PlainMonthDay, { kind: 'PlainMonthDay', y: date.y, m: date.m, d: date.d, calendar, fields: null });
  const makeInstant = ns => new Instant(ns);
  const makeZoned = (ns, timeZone, calendar) => make(ZonedDateTime, { kind: 'ZonedDateTime', ns: checkEpochNs(ns), timeZone, calendar });
  const makeDuration = values => new Duration(...values);

  // -- ToTemporal*
  const notTemporal = (item, kind) => {
    if (typeof item !== 'string') throw new TypeError(`Temporal.${kind} must be a string or an object`);
    return item;
  };
  const toDate = (item, options) => {
    if (isObj(item)) {
      const s = item[TEMPORAL];
      if (s?.kind === 'PlainDate' || s?.kind === 'PlainDateTime' || s?.kind === 'ZonedDateTime') {
        const d = s.kind === 'ZonedDateTime' ? localOf(s) : s;
        overflowOf(optionsOf(options));
        return makePlainDate(d, s.calendar);
      }
      const cal = calendarOfBag(item);
      const fields = readFields(item, DATE_NAMES(cal));
      return makePlainDate(resolveDate(cal, fields, overflowOf(optionsOf(options))), cal);
    }
    const p = parsePlain('PlainDate', notTemporal(item, 'PlainDate'));
    const cal = canonCal(p.cal ?? 'iso8601');
    overflowOf(optionsOf(options));
    return makePlainDate(p, cal);
  };
  const toDateTime = (item, options) => {
    if (isObj(item)) {
      const s = item[TEMPORAL];
      if (s?.kind === 'PlainDate' || s?.kind === 'PlainDateTime' || s?.kind === 'ZonedDateTime') {
        const d = s.kind === 'ZonedDateTime' ? localOf(s) : s.kind === 'PlainDate' ? { ...s, ...MIDNIGHT } : s;
        overflowOf(optionsOf(options));
        return makeDateTime(d, s.calendar);
      }
      const cal = calendarOfBag(item);
      const fields = readFields(item, [...DATE_NAMES(cal), ...TIME_NAMES]);
      const overflow = overflowOf(optionsOf(options));
      return makeDateTime({ ...resolveDate(cal, fields, overflow), ...regulateTime(fields, overflow) }, cal);
    }
    const p = parsePlain('PlainDateTime', notTemporal(item, 'PlainDateTime'));
    const cal = canonCal(p.cal ?? 'iso8601');
    overflowOf(optionsOf(options));
    return makeDateTime(p, cal);
  };
  const toTime = (item, options) => {
    if (isObj(item)) {
      const s = item[TEMPORAL];
      if (s?.kind === 'PlainTime' || s?.kind === 'PlainDateTime' || s?.kind === 'ZonedDateTime') {
        const t = s.kind === 'ZonedDateTime' ? localOf(s) : s;
        overflowOf(optionsOf(options));
        return makeTime(t);
      }
      const fields = readFields(item, TIME_NAMES);
      if (!Object.keys(fields).length) throw new TypeError('Missing Temporal.PlainTime fields');
      return makeTime(regulateTime(fields, overflowOf(optionsOf(options))));
    }
    const t = parseTimeString(notTemporal(item, 'PlainTime'));
    overflowOf(optionsOf(options));
    return makeTime(t);
  };
  const toYearMonth = (item, options) => {
    if (isObj(item)) {
      const s = item[TEMPORAL];
      if (s?.kind === 'PlainYearMonth') {
        overflowOf(optionsOf(options));
        return makeYearMonth(s, s.calendar);
      }
      const cal = calendarOfBag(item);
      const fields = readFields(item, DATE_NAMES(cal).filter(k => k !== 'day'));
      const overflow = overflowOf(optionsOf(options));
      return makeYearMonth(resolveDate(cal, { ...fields, day: 1 }, overflow), cal);
    }
    const text = notTemporal(item, 'PlainYearMonth');
    const short = YEAR_MONTH.exec(text);
    let date, cal;
    if (short) {
      cal = canonCal(parseAnnotations(short[3]).cal ?? 'iso8601');
      if (cal !== 'iso8601') throw badString('PlainYearMonth', text);
      date = { y: parseYear(short[1]), m: +short[2], d: 1 };
      checkDayOfMonth(date.y, date.m, 1);
    } else {
      const p = parsePlain('PlainYearMonth', text);
      cal = canonCal(p.cal ?? 'iso8601');
      date = p;
    }
    overflowOf(optionsOf(options));
    checkIsoYearMonth(date.y, date.m, date.d);
    return makeYearMonth(firstOfMonth(cal, date), cal);
  };
  const toMonthDay = (item, options) => {
    if (isObj(item)) {
      const s = item[TEMPORAL];
      if (s?.kind === 'PlainMonthDay') {
        overflowOf(optionsOf(options));
        return makeMonthDay(s, s.calendar);
      }
      const cal = calendarOfBag(item);
      const fields = readFields(item, DATE_NAMES(cal));
      return makeMonthDay(monthDayFrom(cal, fields, overflowOf(optionsOf(options))), cal);
    }
    const text = notTemporal(item, 'PlainMonthDay');
    const short = MONTH_DAY.exec(text);
    let date, cal;
    if (short) {
      cal = canonCal(parseAnnotations(short[3]).cal ?? 'iso8601');
      if (cal !== 'iso8601') throw badString('PlainMonthDay', text);
      date = { y: 1972, m: +short[1], d: +short[2] };
      checkDayOfMonth(date.y, date.m, date.d);
    } else {
      const p = parsePlain('PlainMonthDay', text);
      cal = canonCal(p.cal ?? 'iso8601');
      if (cal === 'iso8601') date = { y: 1972, m: p.m, d: p.d };
      else {
        const f = calFields(cal, p.y, p.m, p.d);
        date = monthDayFrom(cal, { monthCode: f.monthCode, day: f.day }, 'constrain');
      }
    }
    overflowOf(optionsOf(options));
    return makeMonthDay(date, cal);
  };
  const toInstant = item => {
    if (isObj(item)) {
      const s = item[TEMPORAL];
      if (s?.kind === 'Instant' || s?.kind === 'ZonedDateTime') return makeInstant(s.ns);
      item = `${item}`;
    }
    const p = parseISO(notTemporal(item, 'Instant'));
    if (!p || !p.hasTime || p.offNs === null) throw badString('Instant', item);
    return makeInstant(wallNs(p) - p.offNs);
  };
  const toZoned = (item, options) => {
    if (isObj(item)) {
      const own = item[TEMPORAL];
      if (own?.kind === 'ZonedDateTime') {
        const o = optionsOf(options);
        disambiguationOf(o); offsetOptionOf(o, 'reject'); overflowOf(o);
        return makeZoned(own.ns, own.timeZone, own.calendar);
      }
      const cal = calendarOfBag(item);
      const fields = readFields(item, [...DATE_NAMES(cal), ...TIME_NAMES, 'offset', 'timeZone']);
      if (fields.timeZone === undefined) throw new TypeError('Missing time zone');
      const o = optionsOf(options);
      const disambiguation = disambiguationOf(o), useOffset = offsetOptionOf(o, 'reject'), overflow = overflowOf(o);
      const t = checkDateTimeRange({ ...resolveDate(cal, fields, overflow), ...regulateTime(fields, overflow) });
      const offset = fields.offset === undefined ? null : offsetNsOf(fields.offset);
      return makeZoned(offsetInstant(fields.timeZone, wallNs(t), offset, useOffset, disambiguation, false), fields.timeZone, cal);
    }
    const p = parseISO(notTemporal(item, 'ZonedDateTime'));
    if (!p || p.tz === null) throw badString('ZonedDateTime', item);
    const tz = checkZone(p.tz), cal = canonCal(p.cal ?? 'iso8601');
    const o = optionsOf(options);
    const disambiguation = disambiguationOf(o), useOffset = offsetOptionOf(o, 'reject');
    overflowOf(o);
    let ns;
    if (p.z) ns = checkEpochNs(wallNs(p) - 0n);
    else if (!p.hasTime) ns = startOfDayNs(tz, p);
    else ns = offsetInstant(tz, wallNs(p), p.offNs, useOffset, disambiguation, minuteOffset(p.offStr));
    return makeZoned(ns, tz, cal);
  };

  // -- durations
  const zeroDate = { years: 0, months: 0, weeks: 0, days: 0 };
  const signOfDate = d => Math.sign(d.years) || Math.sign(d.months) || Math.sign(d.weeks) || Math.sign(d.days);
  const signOfInternal = d => signOfDate(d.date) || compareNumbers(d.time, 0n);
  const timeNsOf = rec => DUR_KEYS.slice(4).reduce((sum, k, i) => sum + BigInt(rec[k]) * UNIT_NS[i + 1], 0n);
  const MAX_TIME_NS = 9007199254740992n * 1000000000n - 1n;
  const checkTimeDuration = ns => {
    if (ns > MAX_TIME_NS || ns < -MAX_TIME_NS) throw new RangeError('Temporal.Duration time fields out of range');
    return ns;
  };
  const recordOf = item => slotOf(toDuration(item), 'Duration').rec;
  const internalOf = rec => ({ date: { years: rec.years, months: rec.months, weeks: rec.weeks, days: rec.days }, time: timeNsOf(rec) });
  // days count as 24 hours
  const internal24 = rec => ({
    date: { years: rec.years, months: rec.months, weeks: rec.weeks, days: 0 },
    time: checkTimeDuration(timeNsOf(rec) + BigInt(rec.days) * DAY_NS),
  });
  const largestOfRecord = rec => { const i = DUR_KEYS.findIndex(k => rec[k] !== 0); return i < 0 ? 9 : i; };
  // TemporalDurationFromInternal
  const fromInternal = (internal, largest) => {
    let left = internal.time;
    const values = [internal.date.years, internal.date.months, internal.date.weeks, internal.date.days, 0, 0, 0, 0, 0, 0];
    for (let i = Math.max(largest, 3); i < 10; i++) {
      const n = left / nsOfUnit(i);
      left -= n * nsOfUnit(i);
      if (i === 3) values[3] += Number(n); else values[i] = Number(n);
    }
    return makeDuration(values.map(v => v + 0));
  };
  const negate = d => makeDuration(DUR_KEYS.map(k => 0 - slotOf(d, 'Duration').rec[k]));

  const DURATION_STRING = /^([+-])?P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(T(?:(\d+)(?:[.,](\d{1,9}))?H)?(?:(\d+)(?:[.,](\d{1,9}))?M)?(?:(\d+)(?:[.,](\d{1,9}))?S)?)?$/i;
  const toDuration = item => {
    if (isObj(item)) {
      const s = item[TEMPORAL];
      if (s?.kind === 'Duration') return makeDuration(DUR_KEYS.map(k => s.rec[k]));
      const rec = {};
      let any = false;
      for (const k of [...DUR_KEYS].sort()) {
        const v = item[k];
        if (v !== undefined) any = true;
        rec[k] = toIntegral(v, 0);
      }
      if (!any) throw new TypeError('Missing Temporal.Duration fields');
      return makeDuration(DUR_KEYS.map(k => rec[k]));
    }
    if (typeof item !== 'string') throw new TypeError('Temporal.Duration must be a string or an object');
    const m = DURATION_STRING.exec(item);
    const bad = () => new RangeError('Invalid Temporal.Duration string: ' + item);
    if (!m || m.slice(2, 6).concat(m[7], m[9], m[11]).every(v => v === undefined) || (m[6] && m[6].length === 1)) throw bad();
    const [, sign, years, months, weeks, days, , h, hf, mi, mif, sec, secf] = m;
    // only the smallest unit present may have a fraction
    if ((hf !== undefined && (mi !== undefined || sec !== undefined)) || (mif !== undefined && sec !== undefined)) throw bad();
    const frac = f => BigInt((f || '').padEnd(9, '0'));
    const rest = frac(hf) * 3600n + frac(mif) * 60n + frac(secf); // in nanoseconds
    const values = [years, months, weeks, days, h].map(v => Number(v || 0));
    values.push(
      mi !== undefined ? Number(mi) : Number(rest / 60000000000n),
      sec !== undefined ? Number(sec) : Number(rest / 1000000000n % 60n),
      Number(rest / 1000000n % 1000n), Number(rest / 1000n % 1000n), Number(rest % 1000n));
    return makeDuration(values.map(v => sign === '-' && v ? -v : v));
  };

  // -- calendar arithmetic
  // months and years count in the calendar; weeks and days are the same in all of them
  const addToDate = (date, rec, overflow = 'constrain') => {
    let { y, m, d } = date;
    const cal = date.calendar;
    if (rec.years || rec.months) {
      const iso = cal === 'iso8601' || cal === 'gregory';
      const from = calFields(cal, y, m, d);
      let year = from.year + rec.years;
      // a lunisolar month keeps its code across years, not its number
      let month = iso || !rec.years ? from.month : calResolve(cal, year, undefined, from.monthCode, 1).month;
      month += rec.months;
      const monthsIn = v => iso ? 12 : calResolve(cal, v, 1, undefined, 1).monthsInYear;
      if (Math.abs(year) > 300000 || Math.abs(rec.months) > 7000000) throw new RangeError('ISO date out of range');
      if (iso) { year += Math.floor((month - 1) / 12); month = ((month - 1) % 12 + 12) % 12 + 1; }
      while (month < 1) month += monthsIn(--year);
      while (month > monthsIn(year)) month -= monthsIn(year++);
      const to = calResolve(cal, year, month, undefined, from.day);
      if (overflow === 'reject' && to.day !== from.day) throw new RangeError('Invalid date');
      y = to.isoYear; m = to.isoMonth; d = to.isoDay;
    }
    const total = daysFromCivil(y, m, d) + rec.weeks * 7 + rec.days;
    if (!(total >= MIN_DAY && total <= MAX_DAY)) throw new RangeError('ISO date out of range');
    return { ...civilFromDays(total), calendar: cal };
  };
  // CalendarDateUntil: the date units from one date to another
  const dateUntil = (cal, one, two, largest) => {
    const sign = compareDate(two, one);
    let years = 0, months = 0, mid = one;
    if (!sign) return { ...zeroDate };
    if (largest < 2) {
      const a = calFields(cal, one.y, one.m, one.d), b = calFields(cal, two.y, two.m, two.d);
      const iso = cal === 'iso8601' || cal === 'gregory';
      // whether adding this much passes the end, before the day is constrained
      const surpasses = (dy, dm) => {
        let year = a.year + dy;
        let month = iso || !dy ? a.month : calResolve(cal, year, undefined, a.monthCode, 1).month;
        month += dm;
        if (iso) { year += Math.floor((month - 1) / 12); month = ((month - 1) % 12 + 12) % 12 + 1; }
        else {
          const monthsIn = v => calResolve(cal, v, 1, undefined, 1).monthsInYear;
          while (month < 1) month += monthsIn(--year);
          while (month > monthsIn(year)) month -= monthsIn(year++);
        }
        return sign * (compareNumbers(year, b.year) || compareNumbers(month, b.month) || compareNumbers(a.day, b.day)) > 0;
      };
      if (largest === 0) {
        years = b.year - a.year;
        while (years && surpasses(years, 0)) years -= sign;
        while (!surpasses(years, months + sign)) months += sign;
      } else {
        months = (b.year - a.year) * 12 + (b.month - a.month);
        while (months && surpasses(0, months)) months -= sign;
        while (!surpasses(0, months + sign)) months += sign;
      }
      mid = addToDate({ ...one, calendar: cal }, { years, months, weeks: 0, days: 0 });
    }
    let days = epochDays(two) - epochDays(mid), weeks = 0;
    if (largest === 2) { weeks = Math.trunc(days / 7); days %= 7; }
    return { years: years + 0, months: months + 0, weeks: weeks + 0, days: days + 0 };
  };

  // -- rounding
  const MODES = ['ceil', 'floor', 'expand', 'trunc', 'halfCeil', 'halfFloor', 'halfExpand', 'halfTrunc', 'halfEven'];
  const roundNs = (value, step, mode) => {
    let q = value / step;
    const rem = value - q * step;
    if (rem === 0n) return value;
    const up = value > 0n, away = up ? 1n : -1n;
    const twice = 2n * (rem < 0n ? -rem : rem);
    let out;
    if (mode === 'ceil') out = up;
    else if (mode === 'floor') out = !up;
    else if (mode === 'expand') out = true;
    else if (mode === 'trunc') out = false;
    else if (twice !== step) out = twice > step;
    else out = mode === 'halfExpand' || (mode === 'halfCeil' && up) || (mode === 'halfFloor' && !up) || (mode === 'halfEven' && q % 2n !== 0n);
    if (out) q += away;
    return q * step;
  };
  // rounds points in time: "expand" means later, even before the epoch
  const roundForward = (value, step, mode) => {
    const low = floorDiv(value, step) * step;
    if (low === value) return value;
    const twice = 2n * (value - low);
    let up;
    if (mode === 'ceil' || mode === 'expand') up = true;
    else if (mode === 'floor' || mode === 'trunc') up = false;
    else if (twice !== step) up = twice > step;
    else up = mode === 'halfExpand' || mode === 'halfCeil' || (mode === 'halfEven' && floorDiv(value, step) % 2n !== 0n);
    return up ? low + step : low;
  };
  const ratio = (num, den) => { // num / den as the nearest Number
    const negative = (num < 0n) !== (den < 0n);
    if (num < 0n) num = -num;
    if (den < 0n) den = -den;
    const q = num / den, frac = String((num % den) * 10n ** 40n / den).padStart(40, '0');
    return (negative ? -1 : 1) * Number(`${q}.${frac}`);
  };
  const unitNamed = (v, key) => {
    const s = `${v}`;
    const i = DUR_KEYS.findIndex(k => s === k || s === k.slice(0, -1));
    if (i < 0) throw new RangeError(`Invalid ${key}: ${s}`);
    return i;
  };
  // -1 when absent, -2 for "auto"
  const unitOf = (o, key) => {
    const v = o[key];
    if (v === undefined) return -1;
    const s = `${v}`;
    return key === 'largestUnit' && s === 'auto' ? -2 : unitNamed(s, key);
  };
  const incrementOf = o => {
    const v = o.roundingIncrement;
    if (v === undefined) return 1;
    const n = toTrunc(v);
    if (n < 1 || n > 1e9) throw new RangeError('Invalid roundingIncrement');
    return n;
  };
  const modeOf = (o, fallback) => choice(o, 'roundingMode', MODES, fallback);
  const UNIT_COUNT = [0, 0, 0, 0, 24, 60, 60, 1000, 1000, 1000];
  const checkIncrement = (increment, max, inclusive) => {
    if (max && (increment > (inclusive ? max : max - 1) || max % increment)) throw new RangeError('Invalid roundingIncrement');
  };
  // GetDifferenceSettings; units run from `first` to `last`
  const differenceSettings = (since, options, first, last, fallbackSmallest, defaultLargest) => {
    const o = optionsOf(options);
    const inGroup = (i, key) => {
      if (i >= 0 && (i < first || i > last)) throw new RangeError(`Invalid ${key} for this type`);
      return i;
    };
    let largest = unitOf(o, 'largestUnit');
    const increment = incrementOf(o);
    let mode = modeOf(o, 'trunc');
    let smallest = unitOf(o, 'smallestUnit');
    inGroup(largest, 'largestUnit');
    inGroup(smallest, 'smallestUnit');
    if (since) mode = { ceil: 'floor', floor: 'ceil', halfCeil: 'halfFloor', halfFloor: 'halfCeil' }[mode] || mode;
    if (smallest < 0) smallest = fallbackSmallest;
    const larger = Math.min(defaultLargest, smallest);
    if (largest < 0) largest = larger;
    if (largest > smallest) throw new RangeError('largestUnit is smaller than smallestUnit');
    checkIncrement(increment, UNIT_COUNT[smallest], false);
    return { largest, smallest, increment, mode };
  };

  // the instant of a wall-clock date and time, in a zone or (without one) in UTC
  const wallInstant = (tz, date, time) => {
    const wall = BigInt(epochDays(date)) * DAY_NS + nsOfTime(time);
    return tz === null ? wall : instantFor(tz, wall);
  };
  // rounds between the two whole values of a calendar unit that surround the end
  const nudgeToCalendarUnit = (sign, duration, origin, dest, dt, tz, increment, unit, mode) => {
    const { years, months, weeks, days } = duration.date;
    let r1, make;
    const trunc = v => Math.trunc(v / increment) * increment;
    if (unit === 0) { r1 = trunc(years); make = r => ({ years: r, months: 0, weeks: 0, days: 0 }); }
    else if (unit === 1) { r1 = trunc(months); make = r => ({ years, months: r, weeks: 0, days: 0 }); }
    else if (unit === 2) {
      const start = addToDate(dt, { years, months, weeks: 0, days: 0 });
      const end = addDays(start, days);
      r1 = trunc(weeks + dateUntil(dt.calendar, start, end, 2).weeks);
      make = r => ({ years, months, weeks: r, days: 0 });
    } else { r1 = trunc(days); make = r => ({ years, months, weeks, days: r }); }
    const at = date => signOfDate(date) === 0 ? origin : wallInstant(tz, addToDate(dt, date), dt);
    let r2 = r1 + increment * sign, start = make(r1), end = make(r2), startNs = at(start), endNs = at(end), shifted = false;
    const inside = () => sign > 0 ? startNs <= dest && dest <= endNs : endNs <= dest && dest <= startNs;
    if (!inside()) {
      r1 = r2; r2 += increment * sign; start = end; startNs = endNs; end = make(r2); endNs = at(end);
      shifted = true;
    }
    const num = dest - startNs, den = endNs - startNs;
    const step = BigInt(increment * sign);
    const total = () => ratio(BigInt(r1) * den + num * step, den);
    // round the position between r1 and r2 as a signed quantity
    const whole = BigInt(Math.abs(r1 / increment));
    const scale = 2n * (den < 0n ? -den : den);
    const signed = BigInt(sign) * (whole * scale + 2n * (num < 0n ? -num : num));
    const expanded = roundNs(signed, scale, mode) !== BigInt(sign) * whole * scale;
    return { total, duration: { date: expanded ? end : start, time: 0n }, nudged: expanded ? endNs : startNs, expanded: expanded || shifted };
  };
  const nudgeToZonedTime = (sign, duration, dt, tz, increment, unit, mode) => {
    const start = addToDate(dt, duration.date);
    const startNs = wallInstant(tz, start, dt), endNs = wallInstant(tz, addDays(start, sign), dt);
    const daySpan = endNs - startNs;
    const step = BigInt(increment) * nsOfUnit(unit);
    let rounded = roundNs(duration.time, step, mode);
    const beyond = rounded - daySpan;
    let dayDelta = 0, nudged = startNs, expanded = false;
    if (compareNumbers(beyond, 0n) !== -sign) {
      expanded = true; dayDelta = sign; nudged = endNs;
      rounded = roundNs(beyond, step, mode);
    }
    return { duration: { date: { ...duration.date, days: duration.date.days + dayDelta }, time: rounded }, nudged: nudged + rounded, expanded };
  };
  const nudgeToDayOrTime = (duration, dest, largest, increment, smallest, mode) => {
    const time = duration.time + BigInt(duration.date.days) * DAY_NS;
    const rounded = roundNs(time, BigInt(increment) * nsOfUnit(smallest), mode);
    checkTimeDuration(rounded);
    const whole = time / DAY_NS, roundedWhole = rounded / DAY_NS;
    const expanded = compareNumbers(roundedWhole - whole, 0n) === compareNumbers(time, 0n) && roundedWhole !== whole;
    let days = 0, rest = rounded;
    if (largest <= 3) { days = Number(roundedWhole); rest = rounded - roundedWhole * DAY_NS; }
    return { duration: { date: { ...duration.date, days }, time: rest }, nudged: dest + rounded - time, expanded };
  };
  const bubble = (sign, duration, nudged, dt, tz, largest, smallest) => {
    for (let unit = smallest - 1; unit >= largest; unit--) {
      if (unit === 2 && largest !== 2) continue;
      const { years, months, weeks } = duration.date;
      const date = unit === 0 ? { years: years + sign, months: 0, weeks: 0, days: 0 }
        : unit === 1 ? { years, months: months + sign, weeks: 0, days: 0 }
        : { years, months, weeks: weeks + sign, days: 0 };
      const end = wallInstant(tz, addToDate(dt, date), dt);
      if (compareNumbers(nudged - end, 0n) === -sign) break;
      duration = { date, time: 0n };
    }
    return duration;
  };
  // RoundRelativeDuration: a difference rounded at the end of the span it was measured over
  const roundRelative = (duration, origin, dest, dt, tz, largest, increment, smallest, mode) => {
    const irregular = smallest <= 2 || (tz !== null && smallest === 3);
    const sign = signOfInternal(duration) < 0 ? -1 : 1;
    const nudge = irregular ? nudgeToCalendarUnit(sign, duration, origin, dest, dt, tz, increment, smallest, mode)
      : tz !== null && smallest > 3 ? nudgeToZonedTime(sign, duration, dt, tz, increment, smallest, mode)
      : nudgeToDayOrTime(duration, dest, largest, increment, smallest, mode);
    if (nudge.expanded && smallest !== 2) return bubble(sign, nudge.duration, nudge.nudged, dt, tz, largest, Math.min(smallest, 3));
    return nudge.duration;
  };
  const totalRelative = (duration, origin, dest, dt, tz, unit) => {
    if (unit <= 2 || (tz !== null && unit === 3)) {
      const sign = signOfInternal(duration) < 0 ? -1 : 1;
      return nudgeToCalendarUnit(sign, duration, origin, dest, dt, tz, 1, unit, 'trunc').total();
    }
    return ratio(duration.time + BigInt(duration.date.days) * DAY_NS, nsOfUnit(unit));
  };

  // -- differences
  const differenceDateTime = (one, two, calendar, largest) => {
    checkDateTimeRange(one); checkDateTimeRange(two);
    let time = nsOfTime(two) - nsOfTime(one);
    const timeSign = compareNumbers(time, 0n);
    let end = two;
    if (timeSign && timeSign === compareDate(one, two)) {
      end = addDays(two, timeSign);
      time -= BigInt(timeSign) * DAY_NS;
    }
    const date = dateUntil(calendar, one, end, Math.min(3, largest));
    if (largest > 3) {
      time += BigInt(date.days) * DAY_NS;
      date.days = 0;
    }
    return { date, time };
  };
  const zeroInternal = () => ({ date: { ...zeroDate }, time: 0n });
  const differenceDateTimeRounded = (one, two, calendar, { largest, increment, smallest, mode }) => {
    if (compareDateTime(one, two) === 0) return zeroInternal();
    const diff = differenceDateTime(one, two, calendar, largest);
    if (smallest === 9 && increment === 1) return diff;
    return roundRelative(diff, wallNs(one), wallNs(two), { ...one, calendar }, null, largest, increment, smallest, mode);
  };
  const differenceZoned = (ns1, ns2, tz, calendar, largest) => {
    if (ns1 === ns2) return zeroInternal();
    const start = toWall(tz, ns1), end = toWall(tz, ns2);
    if (compareDate(start, end) === 0) return { date: { ...zeroDate }, time: ns2 - ns1 };
    const sign = ns2 < ns1 ? -1 : 1;
    let correction = compareNumbers(nsOfTime(end) - nsOfTime(start), 0n) === -sign ? 1 : 0;
    let middle, time;
    for (; ; correction++) {
      middle = addDays(end, -correction * sign);
      time = ns2 - wallInstant(tz, middle, start);
      if (compareNumbers(time, 0n) !== -sign || correction >= 2) break;
    }
    return { date: dateUntil(calendar, start, middle, Math.min(largest, 3)), time };
  };
  const differenceZonedRounded = (ns1, ns2, tz, calendar, { largest, increment, smallest, mode }) => {
    if (largest > 3) return { date: { ...zeroDate }, time: roundNs(ns2 - ns1, BigInt(increment) * nsOfUnit(smallest), mode) };
    const diff = differenceZoned(ns1, ns2, tz, calendar, largest);
    if ((smallest === 9 && increment === 1) || ns1 === ns2) return diff;
    return roundRelative(diff, ns1, ns2, { ...toWall(tz, ns1), calendar }, tz, largest, increment, smallest, mode);
  };
  const sameCalendar = (a, b) => { if (a.calendar !== b.calendar) throw new RangeError('Calendars do not match'); };

  // -- Duration
  // the relativeTo option: null, or { zoned: false, date } or { zoned: true, ns, timeZone }
  const relativeToOf = o => {
    const v = o.relativeTo;
    if (v === undefined) return null;
    const zoned = s => ({ zoned: true, ns: s.ns, timeZone: s.timeZone, calendar: s.calendar });
    const plain = d => ({ zoned: false, date: { y: d.y, m: d.m, d: d.d, calendar: d.calendar }, calendar: d.calendar });
    if (isObj(v)) {
      const own = v[TEMPORAL];
      if (own?.kind === 'ZonedDateTime') return zoned(own);
      if (own?.kind === 'PlainDate' || own?.kind === 'PlainDateTime') return plain(own);
      const cal = calendarOfBag(v);
      const fields = readFields(v, [...DATE_NAMES(cal), ...TIME_NAMES, 'offset', 'timeZone']);
      const date = { ...resolveDate(cal, fields, 'constrain'), calendar: cal };
      const time = regulateTime(fields, 'constrain');
      if (fields.timeZone === undefined) return plain(checkDateRange(date));
      const offset = fields.offset === undefined ? null : offsetNsOf(fields.offset);
      return zoned({ ns: offsetInstant(fields.timeZone, wallNs({ ...date, ...time }), offset, 'reject', 'compatible', false), timeZone: fields.timeZone, calendar: cal });
    }
    if (typeof v !== 'string') throw new TypeError('relativeTo must be a string or an object');
    const p = parseISO(v);
    if (!p) throw new RangeError('Invalid relativeTo: ' + v);
    const calendar = canonCal(p.cal ?? 'iso8601');
    if (p.tz === null) {
      if (p.z) throw new RangeError('relativeTo with Z needs a time zone');
      return plain(checkDateRange({ y: p.y, m: p.m, d: p.d, calendar }));
    }
    const tz = checkZone(p.tz);
    let ns;
    if (p.z) ns = checkEpochNs(wallNs(p));
    else if (!p.hasTime) ns = startOfDayNs(tz, p);
    else ns = offsetInstant(tz, wallNs(p), p.offNs, 'reject', 'compatible', minuteOffset(p.offStr));
    return zoned({ ns, timeZone: tz, calendar });
  };
  const addZoned = (ns, tz, calendar, duration, overflow = 'constrain') => {
    if (signOfDate(duration.date) === 0) return checkEpochNs(ns + duration.time);
    const local = { ...toWall(tz, ns), calendar };
    const date = addToDate(local, duration.date, overflow);
    checkDateRange(date);
    return checkEpochNs(instantFor(tz, BigInt(epochDays(date)) * DAY_NS + nsOfTime(local)) + duration.time);
  };
  // the end of a duration counted from a plain date, as a date and time
  const plainTarget = (rec, rel) => {
    const internal = internal24(rec);
    // whole days toward zero, so that they share the sign of the date units
    const days = Number(internal.time / DAY_NS);
    const date = addToDate(rel.date, { ...internal.date, days });
    return dateTimeFromNs(BigInt(epochDays(date)) * DAY_NS + internal.time % DAY_NS);
  };
  const roundDuration = (self, roundTo) => {
    const { rec } = slotOf(self, 'Duration');
    if (roundTo === undefined) throw new TypeError('Missing rounding options');
    const o = typeof roundTo === 'string' ? { smallestUnit: roundTo } : optionsOf(roundTo);
    let largest = unitOf(o, 'largestUnit');
    const rel = relativeToOf(o);
    const increment = incrementOf(o);
    const mode = modeOf(o, 'halfExpand');
    let smallest = unitOf(o, 'smallestUnit');
    if (smallest < 0 && largest === -1) throw new RangeError('round needs a smallestUnit or a largestUnit');
    if (smallest < 0) smallest = 9;
    const existing = largestOfRecord(rec);
    if (largest < 0) largest = Math.min(existing, smallest);
    if (largest > smallest) throw new RangeError('largestUnit is smaller than smallestUnit');
    checkIncrement(increment, UNIT_COUNT[smallest], false);
    if (increment > 1 && smallest <= 3 && largest !== smallest) throw new RangeError('Invalid roundingIncrement');
    const settings = { largest, smallest, increment, mode };
    if (rel?.zoned) {
      const target = addZoned(rel.ns, rel.timeZone, rel.calendar, internalOf(rec));
      const diff = differenceZonedRounded(rel.ns, target, rel.timeZone, rel.calendar, settings);
      return fromInternal(diff, largest <= 3 ? 4 : largest);
    }
    if (rel) {
      const start = { ...rel.date, ...MIDNIGHT };
      const diff = differenceDateTimeRounded(start, plainTarget(rec, rel), rel.calendar, settings);
      return fromInternal(diff, largest);
    }
    if (existing < 3 || largest < 3) throw new RangeError('A relativeTo is needed to round calendar units');
    const internal = internal24(rec);
    const time = roundNs(internal.time, BigInt(increment) * nsOfUnit(smallest), mode);
    return fromInternal({ date: { ...zeroDate }, time: checkTimeDuration(time) }, largest);
  };
  const totalDuration = (self, totalOf) => {
    const { rec } = slotOf(self, 'Duration');
    if (totalOf === undefined) throw new TypeError('Missing total options');
    const o = typeof totalOf === 'string' ? { unit: totalOf } : optionsOf(totalOf);
    const rel = relativeToOf(o);
    const named = o.unit;
    if (named === undefined) throw new RangeError('total needs a unit');
    const unit = unitNamed(named, 'unit');
    if (rel?.zoned) {
      const target = addZoned(rel.ns, rel.timeZone, rel.calendar, internalOf(rec));
      if (unit > 3) return ratio(target - rel.ns, nsOfUnit(unit));
      if (target === rel.ns) return 0;
      const diff = differenceZoned(rel.ns, target, rel.timeZone, rel.calendar, unit);
      return totalRelative(diff, rel.ns, target, { ...toWall(rel.timeZone, rel.ns), calendar: rel.calendar }, rel.timeZone, unit);
    }
    if (rel) {
      const start = { ...rel.date, ...MIDNIGHT }, target = plainTarget(rec, rel);
      if (compareDateTime(start, target) === 0) return 0;
      const diff = differenceDateTime(start, target, rel.calendar, unit);
      if (unit === 9) return ratio(diff.time, 1n);
      return totalRelative(diff, wallNs(start), wallNs(target), { ...start, calendar: rel.calendar }, null, unit);
    }
    if (largestOfRecord(rec) < 3 || unit < 3) throw new RangeError('A relativeTo is needed to total calendar units');
    return ratio(internal24(rec).time, nsOfUnit(unit));
  };
  const compareDurations = (one, two, options) => {
    const a = recordOf(one), b = recordOf(two);
    const rel = relativeToOf(optionsOf(options));
    if (DUR_KEYS.every(k => a[k] === b[k])) return 0;
    const largestA = largestOfRecord(a), largestB = largestOfRecord(b);
    if (rel?.zoned && (largestA <= 3 || largestB <= 3)) {
      const after = rec => addZoned(rel.ns, rel.timeZone, rel.calendar, internalOf(rec));
      return compareNumbers(after(a), after(b));
    }
    const length = rec => {
      let days = rec.days;
      if (rec.years || rec.months || rec.weeks) {
        if (!rel || rel.zoned) throw new RangeError('A relativeTo is needed to compare calendar units');
        const later = addToDate(rel.date, { years: rec.years, months: rec.months, weeks: rec.weeks, days: 0 });
        days += epochDays(later) - epochDays(rel.date);
      }
      return checkTimeDuration(timeNsOf(rec) + BigInt(days) * DAY_NS);
    };
    return compareNumbers(length(a), length(b));
  };
  const addDurations = (self, other, sign) => {
    const a = slotOf(self, 'Duration').rec, b = recordOf(other);
    const largest = Math.min(largestOfRecord(a), largestOfRecord(b));
    if (largest < 3) throw new RangeError('Calendar units need a relativeTo');
    return fromInternal({ date: { ...zeroDate }, time: checkTimeDuration(internal24(a).time + BigInt(sign) * internal24(b).time) }, largest);
  };

  // -- strings
  // the precision asked for: digits -1 is "auto", -2 leaves out the seconds
  const precisionOf = (o, units) => {
    let digits = -1;
    const d = o.fractionalSecondDigits;
    if (d !== undefined) {
      if (typeof d !== 'number') {
        if (`${d}` !== 'auto') throw new RangeError('Invalid fractionalSecondDigits');
      } else {
        digits = Math.floor(d);
        if (!(digits >= 0 && digits <= 9)) throw new RangeError('Invalid fractionalSecondDigits');
      }
    }
    return digits;
  };
  const stringPrecision = (digits, smallest) => {
    if (smallest >= 0) {
      if (smallest < 5) throw new RangeError('Invalid smallestUnit');
      digits = [-2, 0, 3, 6, 9][smallest - 5];
    }
    const step = digits === -2 ? 60000000000n : digits === -1 ? 1n : 10n ** BigInt(9 - digits);
    return { digits, step };
  };
  const fraction = (nanos, digits) => {
    const f = String(nanos).padStart(9, '0');
    const kept = digits === -1 ? f.replace(/0+$/, '') : f.slice(0, digits);
    return kept ? '.' + kept : '';
  };
  const timeString = (t, digits) => {
    const hm = pad2(t.h) + ':' + pad2(t.mi);
    return digits === -2 ? hm : hm + ':' + pad2(t.s) + fraction(t.ms * 1000000 + t.us * 1000 + t.ns, digits);
  };
  const dateString = d => `${padY(d.y)}-${pad2(d.m)}-${pad2(d.d)}`;
  const calendarNameOf = o => choice(o, 'calendarName', ['auto', 'always', 'never', 'critical'], 'auto');
  const calendarSuffix = (calendar, show) =>
    show === 'never' || (show === 'auto' && calendar === 'iso8601') ? '' : `[${show === 'critical' ? '!' : ''}u-ca=${calendar}]`;
  // the precision and rounding options of the toString of times
  const toStringSettings = o => {
    const digits = precisionOf(o);
    const mode = modeOf(o, 'trunc');
    const smallest = unitOf(o, 'smallestUnit');
    return { ...stringPrecision(digits, smallest), mode };
  };

  const durationString = (self, options) => {
    const { rec } = slotOf(self, 'Duration');
    const { digits, step, mode } = toStringSettings(optionsOf(options));
    if (digits === -2) throw new RangeError('Invalid smallestUnit');
    let r = rec;
    if (step !== 1n) {
      const largest = Math.min(largestOfRecord(rec), 6);
      const internal = internalOf(rec);
      const time = checkTimeDuration(roundNs(internal.time, step, mode));
      r = slotOf(fromInternal({ date: internal.date, time }, Math.max(largest, 3)), 'Duration').rec;
    }
    const sign = DUR_KEYS.some(k => r[k] < 0) ? -1 : 1;
    let d = '', t = '';
    if (r.years) d += Math.abs(r.years) + 'Y';
    if (r.months) d += Math.abs(r.months) + 'M';
    if (r.weeks) d += Math.abs(r.weeks) + 'W';
    if (r.days) d += Math.abs(r.days) + 'D';
    if (r.hours) t += Math.abs(r.hours) + 'H';
    if (r.minutes) t += Math.abs(r.minutes) + 'M';
    let sub = timeNsOf({ ...r, hours: 0, minutes: 0 });
    if (sub < 0n) sub = -sub;
    if (sub > 0n || (!d && !t) || digits !== -1) t += String(sub / 1000000000n) + fraction(sub % 1000000000n, digits) + 'S';
    return (sign < 0 ? '-' : '') + 'P' + d + (t ? 'T' + t : '');
  };

  // -- the static and prototype methods
  extend(Duration, {
    from(item) { return toDuration(item); },
    compare(one, two, options = undefined) { return compareDurations(one, two, options); },
  });
  extend(Duration.prototype, {
    with(like) {
      const { rec } = slotOf(this, 'Duration');
      if (!isObj(like)) throw new TypeError('Temporal.Duration fields must be an object');
      const out = { ...rec };
      let any = false;
      for (const k of [...DUR_KEYS].sort()) {
        const v = like[k];
        if (v !== undefined) { any = true; out[k] = toIntegral(v, 0); }
      }
      if (!any) throw new TypeError('Missing Temporal.Duration fields');
      return makeDuration(DUR_KEYS.map(k => out[k]));
    },
    negated() { slotOf(this, 'Duration'); return negate(this); },
    abs() { const { rec } = slotOf(this, 'Duration'); return makeDuration(DUR_KEYS.map(k => Math.abs(rec[k]))); },
    add(other) { return addDurations(this, other, 1); },
    subtract(other) { return addDurations(this, other, -1); },
    round(roundTo) { return roundDuration(this, roundTo); },
    total(totalOf) { return totalDuration(this, totalOf); },
    toString(options = undefined) { return durationString(this, options); },
    toJSON() { slotOf(this, 'Duration'); return durationString(this); },
    toLocaleString(locales = undefined, options = undefined) { slotOf(this, 'Duration'); return new G.Intl.DurationFormat(locales, options).format(this); },
  });

  const roundToOptions = roundTo => {
    if (roundTo === undefined) throw new TypeError('Missing rounding options');
    return typeof roundTo === 'string' ? { smallestUnit: roundTo } : optionsOf(roundTo);
  };
  // the options of round(), for units between `first` and nanoseconds
  const roundSettings = (roundTo, first) => {
    const o = roundToOptions(roundTo);
    const increment = incrementOf(o);
    const mode = modeOf(o, 'halfExpand');
    const smallest = unitOf(o, 'smallestUnit');
    if (smallest < first) throw new RangeError('Invalid smallestUnit');
    return { increment, mode, smallest };
  };

  // Instant
  const instantPlus = (self, durationLike, sign) => {
    const s = slotOf(self, 'Instant');
    const rec = recordOf(durationLike);
    if (largestOfRecord(rec) <= 3) throw new RangeError('Temporal.Instant has no calendar units or days');
    return makeInstant(checkEpochNs(s.ns + BigInt(sign) * timeNsOf(rec)));
  };
  const instantDifference = (self, other, options, since) => {
    const s = slotOf(self, 'Instant');
    const o = slotOf(toInstant(other), 'Instant');
    const { largest, smallest, increment, mode } = differenceSettings(since, options, 4, 9, 9, 6);
    const time = roundNs(o.ns - s.ns, BigInt(increment) * nsOfUnit(smallest), mode);
    const result = fromInternal({ date: { ...zeroDate }, time }, largest);
    return since ? negate(result) : result;
  };
  extend(Instant, {
    from(item) { return toInstant(item); },
    fromEpochMilliseconds(ms) {
      const n = Number(ms);
      if (!Number.isInteger(n)) throw new RangeError('epochMilliseconds must be an integer');
      return makeInstant(BigInt(n) * 1000000n);
    },
    fromEpochNanoseconds(ns) { return makeInstant(toBigInt(ns)); },
    compare(one, two) { return compareNumbers(slotOf(toInstant(one), 'Instant').ns, slotOf(toInstant(two), 'Instant').ns); },
  });
  const instantString = (self, options) => {
    const s = slotOf(self, 'Instant');
    const o = optionsOf(options);
    const digits = precisionOf(o);
    const mode = modeOf(o, 'trunc');
    const smallest = unitOf(o, 'smallestUnit');
    const zone = o.timeZone;
    const p = stringPrecision(digits, smallest);
    const tz = zone === undefined ? null : zoneArgument(zone);
    const ns = checkEpochNs(roundForward(s.ns, p.step, mode));
    const offset = tz === null ? 0n : offsetNsAt(tz, ns);
    const t = dateTimeFromNs(ns + offset);
    return dateString(t) + 'T' + timeString(t, p.digits) + (tz === null ? 'Z' : formatOffset(offset));
  };
  extend(Instant.prototype, {
    add(durationLike) { return instantPlus(this, durationLike, 1); },
    subtract(durationLike) { return instantPlus(this, durationLike, -1); },
    until(other, options = undefined) { return instantDifference(this, other, options, false); },
    since(other, options = undefined) { return instantDifference(this, other, options, true); },
    round(roundTo) {
      const s = slotOf(this, 'Instant');
      const { increment, mode, smallest } = roundSettings(roundTo, 4);
      checkIncrement(increment, Number(DAY_NS / nsOfUnit(smallest)), true);
      return makeInstant(roundForward(s.ns, BigInt(increment) * nsOfUnit(smallest), mode));
    },
    equals(other) { const s = slotOf(this, 'Instant'); return s.ns === slotOf(toInstant(other), 'Instant').ns; },
    toString(options = undefined) { return instantString(this, options); },
    toJSON() { slotOf(this, 'Instant'); return instantString(this); },
    toZonedDateTimeISO(timeZone) { const s = slotOf(this, 'Instant'); return makeZoned(s.ns, toZone(timeZone), 'iso8601'); },
  });

  // PlainTime
  const timePlus = (self, durationLike, sign) => {
    const s = slotOf(self, 'PlainTime');
    const rec = recordOf(durationLike);
    return makeTime(splitNs(nsOfTime(s) + BigInt(sign) * timeNsOf(rec)));
  };
  const timeDifference = (self, other, options, since) => {
    const s = slotOf(self, 'PlainTime');
    const o = slotOf(toTime(other), 'PlainTime');
    const { largest, smallest, increment, mode } = differenceSettings(since, options, 4, 9, 9, 4);
    const time = roundNs(nsOfTime(o) - nsOfTime(s), BigInt(increment) * nsOfUnit(smallest), mode);
    const result = fromInternal({ date: { ...zeroDate }, time }, largest);
    return since ? negate(result) : result;
  };
  // the fields of a with() argument, which is a plain bag
  const partialFields = (like, names) => {
    if (!isObj(like) || like[TEMPORAL] || like.calendar !== undefined || like.timeZone !== undefined)
      throw new TypeError('Temporal fields must be a plain object');
    const fields = readFields(like, names);
    if (!Object.keys(fields).length) throw new TypeError('Missing Temporal fields');
    return fields;
  };
  const mergeDateFields = (cal, s, partial) => {
    const f = calFields(cal, s.y, s.m, s.d);
    const out = { year: f.year, monthCode: f.monthCode, day: f.day, ...partial };
    if (partial.month !== undefined && partial.monthCode === undefined) delete out.monthCode;
    if ((partial.era !== undefined || partial.eraYear !== undefined) && partial.year === undefined) delete out.year;
    return out;
  };
  const timeFieldsOf = s => ({ hour: s.h, minute: s.mi, second: s.s, millisecond: s.ms, microsecond: s.us, nanosecond: s.ns });
  const timeStringOf = (self, options) => {
    const s = slotOf(self, 'PlainTime');
    const p = toStringSettings(optionsOf(options));
    return timeString(splitNs(roundNs(nsOfTime(s), p.step, p.mode)), p.digits);
  };
  extend(PlainTime, {
    from(item, options = undefined) { return toTime(item, options); },
    compare(one, two) { return compareNumbers(nsOfTime(slotOf(toTime(one), 'PlainTime')), nsOfTime(slotOf(toTime(two), 'PlainTime'))); },
  });
  extend(PlainTime.prototype, {
    add(durationLike) { return timePlus(this, durationLike, 1); },
    subtract(durationLike) { return timePlus(this, durationLike, -1); },
    until(other, options = undefined) { return timeDifference(this, other, options, false); },
    since(other, options = undefined) { return timeDifference(this, other, options, true); },
    with(like, options = undefined) {
      const s = slotOf(this, 'PlainTime');
      const fields = partialFields(like, TIME_NAMES);
      return makeTime(regulateTime({ ...timeFieldsOf(s), ...fields }, overflowOf(optionsOf(options))));
    },
    round(roundTo) {
      const s = slotOf(this, 'PlainTime');
      const { increment, mode, smallest } = roundSettings(roundTo, 4);
      checkIncrement(increment, UNIT_COUNT[smallest], false);
      return makeTime(splitNs(roundNs(nsOfTime(s), BigInt(increment) * nsOfUnit(smallest), mode)));
    },
    equals(other) { const s = slotOf(this, 'PlainTime'); return nsOfTime(s) === nsOfTime(slotOf(toTime(other), 'PlainTime')); },
    toString(options = undefined) { return timeStringOf(this, options); },
    toJSON() { slotOf(this, 'PlainTime'); return timeStringOf(this); },
  });

  // PlainDate
  const datePlus = (self, durationLike, options, sign) => {
    const s = slotOf(self, 'PlainDate');
    const internal = internal24(recordOf(durationLike));
    const overflow = overflowOf(optionsOf(options));
    const by = { ...internal.date, days: Number(internal.time / DAY_NS) };
    for (const k of Object.keys(by)) by[k] = sign * by[k] || 0;
    return makePlainDate(addToDate(s, by, overflow), s.calendar);
  };
  const dateDifference = (self, other, options, since) => {
    const s = slotOf(self, 'PlainDate');
    const o = slotOf(toDate(other), 'PlainDate');
    sameCalendar(s, o);
    const { largest, smallest, increment, mode } = differenceSettings(since, options, 0, 3, 3, 3);
    if (compareDate(s, o) === 0) return makeDuration([]);
    let duration = { date: dateUntil(s.calendar, s, o, largest), time: 0n };
    if (smallest !== 3 || increment !== 1) {
      const dt = { y: s.y, m: s.m, d: s.d, ...MIDNIGHT, calendar: s.calendar };
      duration = roundRelative(duration, wallNs(dt), wallNs({ ...o, ...MIDNIGHT }), dt, null, largest, increment, smallest, mode);
    }
    const result = fromInternal(duration, 3);
    return since ? negate(result) : result;
  };
  const dateStringOf = (self, options) => {
    const s = slotOf(self, 'PlainDate');
    return dateString(s) + calendarSuffix(s.calendar, calendarNameOf(optionsOf(options)));
  };
  extend(PlainDate, {
    from(item, options = undefined) { return toDate(item, options); },
    compare(one, two) { return compareDate(slotOf(toDate(one), 'PlainDate'), slotOf(toDate(two), 'PlainDate')); },
  });
  extend(PlainDate.prototype, {
    add(durationLike, options = undefined) { return datePlus(this, durationLike, options, 1); },
    subtract(durationLike, options = undefined) { return datePlus(this, durationLike, options, -1); },
    until(other, options = undefined) { return dateDifference(this, other, options, false); },
    since(other, options = undefined) { return dateDifference(this, other, options, true); },
    with(like, options = undefined) {
      const s = slotOf(this, 'PlainDate');
      const fields = partialFields(like, DATE_NAMES(s.calendar));
      const merged = mergeDateFields(s.calendar, s, fields);
      return makePlainDate(resolveDate(s.calendar, merged, overflowOf(optionsOf(options))), s.calendar);
    },
    withCalendar(cal) { const s = slotOf(this, 'PlainDate'); return makePlainDate(s, toCalendar(cal)); },
    equals(other) {
      const s = slotOf(this, 'PlainDate');
      const o = slotOf(toDate(other), 'PlainDate');
      return compareDate(s, o) === 0 && s.calendar === o.calendar;
    },
    toPlainDateTime(time = undefined) {
      const s = slotOf(this, 'PlainDate');
      const t = time === undefined ? MIDNIGHT : slotOf(toTime(time), 'PlainTime');
      return makeDateTime({ y: s.y, m: s.m, d: s.d, ...timeOf(t) }, s.calendar);
    },
    toPlainYearMonth() { const s = slotOf(this, 'PlainDate'); return makeYearMonth(firstOfMonth(s.calendar, s), s.calendar); },
    toPlainMonthDay() {
      const s = slotOf(this, 'PlainDate');
      const f = dateFieldsOf(s);
      return makeMonthDay(monthDayFrom(s.calendar, { monthCode: f.monthCode, day: f.day }, 'constrain'), s.calendar);
    },
    toZonedDateTime(item) {
      const s = slotOf(this, 'PlainDate');
      let tz, time;
      if (isObj(item) && item[TEMPORAL]?.kind !== 'ZonedDateTime') {
        const zone = item.timeZone;
        if (zone === undefined) tz = toZone(item);
        else { tz = zoneArgument(zone); time = item.plainTime; }
      } else tz = toZone(item);
      if (time === undefined) return makeZoned(startOfDayNs(tz, s), tz, s.calendar);
      const t = slotOf(toTime(time), 'PlainTime');
      const wall = checkDateTimeRange({ y: s.y, m: s.m, d: s.d, ...timeOf(t) });
      return makeZoned(instantFor(tz, wallNs(wall)), tz, s.calendar);
    },
    toString(options = undefined) { return dateStringOf(this, options); },
    toJSON() { slotOf(this, 'PlainDate'); return dateStringOf(this); },
  });

  // PlainDateTime
  const dateTimePlus = (self, durationLike, options, sign) => {
    const s = slotOf(self, 'PlainDateTime');
    const rec = recordOf(durationLike);
    const overflow = overflowOf(optionsOf(options));
    const internal = internal24(rec);
    const total = nsOfTime(s) + BigInt(sign) * internal.time;
    const by = { ...internal.date, days: Number(floorDiv(total, DAY_NS)) };
    for (const k of ['years', 'months', 'weeks']) by[k] = sign * by[k] || 0;
    const date = addToDate(s, by, overflow);
    return makeDateTime({ ...date, ...timeOf(splitNs(total)) }, s.calendar);
  };
  const dateTimeDifference = (self, other, options, since) => {
    const s = slotOf(self, 'PlainDateTime');
    const o = slotOf(toDateTime(other), 'PlainDateTime');
    sameCalendar(s, o);
    const settings = differenceSettings(since, options, 0, 9, 9, 3);
    const result = fromInternal(differenceDateTimeRounded(s, o, s.calendar, settings), settings.largest);
    return since ? negate(result) : result;
  };
  const dateTimeStringOf = (self, options) => {
    const s = slotOf(self, 'PlainDateTime');
    const o = optionsOf(options);
    const show = calendarNameOf(o);
    const p = toStringSettings(o);
    const t = checkDateTimeRange(dateTimeFromNs(roundForward(wallNs(s), p.step, p.mode)));
    return dateString(t) + 'T' + timeString(t, p.digits) + calendarSuffix(s.calendar, show);
  };
  const DAY_OR_TIME_MAX = unit => unit === 3 ? 1 : UNIT_COUNT[unit];
  extend(PlainDateTime, {
    from(item, options = undefined) { return toDateTime(item, options); },
    compare(one, two) { return compareDateTime(slotOf(toDateTime(one), 'PlainDateTime'), slotOf(toDateTime(two), 'PlainDateTime')); },
  });
  extend(PlainDateTime.prototype, {
    add(durationLike, options = undefined) { return dateTimePlus(this, durationLike, options, 1); },
    subtract(durationLike, options = undefined) { return dateTimePlus(this, durationLike, options, -1); },
    until(other, options = undefined) { return dateTimeDifference(this, other, options, false); },
    since(other, options = undefined) { return dateTimeDifference(this, other, options, true); },
    with(like, options = undefined) {
      const s = slotOf(this, 'PlainDateTime');
      const fields = partialFields(like, [...DATE_NAMES(s.calendar), ...TIME_NAMES]);
      const merged = { ...timeFieldsOf(s), ...mergeDateFields(s.calendar, s, fields) };
      const overflow = overflowOf(optionsOf(options));
      return makeDateTime({ ...resolveDate(s.calendar, merged, overflow), ...regulateTime(merged, overflow) }, s.calendar);
    },
    withPlainTime(time = undefined) {
      const s = slotOf(this, 'PlainDateTime');
      const t = time === undefined ? MIDNIGHT : slotOf(toTime(time), 'PlainTime');
      return makeDateTime({ y: s.y, m: s.m, d: s.d, ...timeOf(t) }, s.calendar);
    },
    withCalendar(cal) { const s = slotOf(this, 'PlainDateTime'); return makeDateTime(s, toCalendar(cal)); },
    round(roundTo) {
      const s = slotOf(this, 'PlainDateTime');
      const { increment, mode, smallest } = roundSettings(roundTo, 3);
      checkIncrement(increment, DAY_OR_TIME_MAX(smallest), smallest === 3);
      return makeDateTime(dateTimeFromNs(roundForward(wallNs(s), BigInt(increment) * nsOfUnit(smallest), mode)), s.calendar);
    },
    equals(other) {
      const s = slotOf(this, 'PlainDateTime');
      const o = slotOf(toDateTime(other), 'PlainDateTime');
      return compareDateTime(s, o) === 0 && s.calendar === o.calendar;
    },
    toPlainDate() { const s = slotOf(this, 'PlainDateTime'); return makePlainDate(s, s.calendar); },
    toPlainTime() { return makeTime(slotOf(this, 'PlainDateTime')); },
    toZonedDateTime(timeZone, options = undefined) {
      const s = slotOf(this, 'PlainDateTime');
      const tz = toZone(timeZone);
      return makeZoned(instantFor(tz, wallNs(s), disambiguationOf(optionsOf(options))), tz, s.calendar);
    },
    toString(options = undefined) { return dateTimeStringOf(this, options); },
    toJSON() { slotOf(this, 'PlainDateTime'); return dateTimeStringOf(this); },
  });

  // PlainYearMonth
  const yearMonthPlus = (self, durationLike, options, sign) => {
    const s = slotOf(self, 'PlainYearMonth');
    const rec = recordOf(durationLike);
    const overflow = overflowOf(optionsOf(options));
    if (rec.weeks || rec.days || timeNsOf(rec)) throw new RangeError('Only years and months can be added to a year-month');
    const start = checkDateRange(firstOfMonth(s.calendar, s));
    const to = addToDate({ ...start, calendar: s.calendar }, { years: sign * rec.years || 0, months: sign * rec.months || 0, weeks: 0, days: 0 }, overflow);
    return makeYearMonth(firstOfMonth(s.calendar, to), s.calendar);
  };
  const yearMonthDifference = (self, other, options, since) => {
    const s = slotOf(self, 'PlainYearMonth');
    const o = slotOf(toYearMonth(other), 'PlainYearMonth');
    sameCalendar(s, o);
    const { largest, smallest, increment, mode } = differenceSettings(since, options, 0, 1, 1, 0);
    if (compareDate(s, o) === 0) return makeDuration([]);
    const from = checkDateRange(firstOfMonth(s.calendar, s)), to = checkDateRange(firstOfMonth(s.calendar, o));
    let duration = { date: { ...dateUntil(s.calendar, from, to, largest), weeks: 0, days: 0 }, time: 0n };
    if (smallest !== 1 || increment !== 1) {
      const dt = { ...from, ...MIDNIGHT, calendar: s.calendar };
      duration = roundRelative(duration, wallNs(dt), wallNs({ ...to, ...MIDNIGHT }), dt, null, largest, increment, smallest, mode);
    }
    const result = fromInternal(duration, 3);
    return since ? negate(result) : result;
  };
  // a year-month or month-day keeps a full date; it shows when the calendar does
  const partialString = (s, short, options) => {
    const show = calendarNameOf(optionsOf(options));
    const full = show === 'always' || show === 'critical' || s.calendar !== 'iso8601';
    return (full ? dateString(s) : short) + calendarSuffix(s.calendar, show);
  };
  const yearMonthString = (self, options) => { const s = slotOf(self, 'PlainYearMonth'); return partialString(s, `${padY(s.y)}-${pad2(s.m)}`, options); };
  const monthDayString = (self, options) => { const s = slotOf(self, 'PlainMonthDay'); return partialString(s, `${pad2(s.m)}-${pad2(s.d)}`, options); };
  // toPlainDate() of a year-month or month-day takes the missing field
  const completeDate = (s, item, name, keep) => {
    if (!isObj(item)) throw new TypeError('Temporal fields must be an object');
    const names = name === 'year' && s.calendar === 'gregory' ? ['era', 'eraYear', 'year'] : [name];
    let extra = readFields(item, names);
    extra = resolveEra(s.calendar, extra);
    if (extra[name] === undefined) throw new TypeError('Missing ' + name);
    const f = calFields(s.calendar, s.y, s.m, s.d);
    const fields = { monthCode: f.monthCode, [keep]: f[keep], [name]: extra[name] };
    return makePlainDate(resolveDate(s.calendar, fields, 'constrain'), s.calendar);
  };
  extend(PlainYearMonth, {
    from(item, options = undefined) { return toYearMonth(item, options); },
    compare(one, two) { return compareDate(slotOf(toYearMonth(one), 'PlainYearMonth'), slotOf(toYearMonth(two), 'PlainYearMonth')); },
  });
  extend(PlainYearMonth.prototype, {
    add(durationLike, options = undefined) { return yearMonthPlus(this, durationLike, options, 1); },
    subtract(durationLike, options = undefined) { return yearMonthPlus(this, durationLike, options, -1); },
    until(other, options = undefined) { return yearMonthDifference(this, other, options, false); },
    since(other, options = undefined) { return yearMonthDifference(this, other, options, true); },
    with(like, options = undefined) {
      const s = slotOf(this, 'PlainYearMonth');
      const fields = partialFields(like, DATE_NAMES(s.calendar).filter(k => k !== 'day'));
      const merged = { ...mergeDateFields(s.calendar, s, fields), day: 1 };
      return makeYearMonth(resolveDate(s.calendar, merged, overflowOf(optionsOf(options))), s.calendar);
    },
    equals(other) {
      const s = slotOf(this, 'PlainYearMonth');
      const o = slotOf(toYearMonth(other), 'PlainYearMonth');
      return compareDate(s, o) === 0 && s.calendar === o.calendar;
    },
    toPlainDate(item) { return completeDate(slotOf(this, 'PlainYearMonth'), item, 'day', 'year'); },
    toString(options = undefined) { return yearMonthString(this, options); },
    toJSON() { slotOf(this, 'PlainYearMonth'); return yearMonthString(this); },
  });

  // PlainMonthDay
  extend(PlainMonthDay, {
    from(item, options = undefined) { return toMonthDay(item, options); },
  });
  extend(PlainMonthDay.prototype, {
    with(like, options = undefined) {
      const s = slotOf(this, 'PlainMonthDay');
      const fields = partialFields(like, DATE_NAMES(s.calendar));
      const f = calFields(s.calendar, s.y, s.m, s.d);
      const merged = { monthCode: f.monthCode, day: f.day, ...fields };
      if (fields.month !== undefined && fields.monthCode === undefined) delete merged.monthCode;
      return makeMonthDay(monthDayFrom(s.calendar, merged, overflowOf(optionsOf(options))), s.calendar);
    },
    equals(other) {
      const s = slotOf(this, 'PlainMonthDay');
      const o = slotOf(toMonthDay(other), 'PlainMonthDay');
      return compareDate(s, o) === 0 && s.calendar === o.calendar;
    },
    toPlainDate(item) { return completeDate(slotOf(this, 'PlainMonthDay'), item, 'year', 'day'); },
    toString(options = undefined) { return monthDayString(this, options); },
    toJSON() { slotOf(this, 'PlainMonthDay'); return monthDayString(this); },
  });

  // ZonedDateTime
  const zonedPlus = (self, durationLike, options, sign) => {
    const s = slotOf(self, 'ZonedDateTime');
    const rec = recordOf(durationLike);
    const overflow = overflowOf(optionsOf(options));
    const by = {};
    for (const k of DUR_KEYS) by[k] = sign * rec[k] || 0;
    // the date moves on the wall clock, the time along the time line
    return makeZoned(addZoned(s.ns, s.timeZone, s.calendar, internalOf(by), overflow), s.timeZone, s.calendar);
  };
  const zonedDifference = (self, other, options, since) => {
    const s = slotOf(self, 'ZonedDateTime');
    const o = slotOf(toZoned(other), 'ZonedDateTime');
    sameCalendar(s, o);
    const settings = differenceSettings(since, options, 0, 9, 9, 4);
    if (settings.largest <= 3 && !sameZone(s.timeZone, o.timeZone)) throw new RangeError('Time zones do not match');
    const diff = differenceZonedRounded(s.ns, o.ns, s.timeZone, s.calendar, settings);
    const result = fromInternal(diff, settings.largest <= 3 ? 4 : settings.largest);
    return since ? negate(result) : result;
  };
  const zonedStringOf = (self, options) => {
    const s = slotOf(self, 'ZonedDateTime');
    const o = optionsOf(options);
    const show = calendarNameOf(o);
    const digits = precisionOf(o);
    const showOffset = choice(o, 'offset', ['auto', 'never'], 'auto');
    const mode = modeOf(o, 'trunc');
    const smallest = unitOf(o, 'smallestUnit');
    const showZone = choice(o, 'timeZoneName', ['auto', 'never', 'critical'], 'auto');
    const p = stringPrecision(digits, smallest);
    const ns = checkEpochNs(roundForward(s.ns, p.step, mode));
    const offset = offsetNsAt(s.timeZone, ns);
    const t = dateTimeFromNs(ns + offset);
    return dateString(t) + 'T' + timeString(t, p.digits) + (showOffset === 'never' ? '' : formatOffset(offset))
      + (showZone === 'never' ? '' : `[${showZone === 'critical' ? '!' : ''}${s.timeZone}]`) + calendarSuffix(s.calendar, show);
  };
  // the next or previous change of offset, or null
  const transitionFrom = (tz, ns, forward) => {
    if (tz === 'UTC' || parseZoneOffsetMs(tz) !== null) return null;
    const step = 7n * DAY_NS;
    const first = -5364662400n * 1000000000n; // 1800: every zone kept local time before
    const last = (nowNs() > ns ? nowNs() : ns) + 1100n * DAY_NS; // rules repeat yearly
    if (forward) {
      let lo = ns < first ? first : ns;
      const offset = offsetNsAt(tz, lo);
      while (lo < last && lo < MAX_NS) {
        const hi = lo + step > MAX_NS ? MAX_NS : lo + step;
        if (offsetNsAt(tz, hi) !== offset) return transitionBetween(tz, lo, hi);
        lo = hi;
      }
      return null;
    }
    let hi = ns - 1n;
    // past the last year with rules of its own, look back from a year of them
    const horizon = nowNs() + 36525n * DAY_NS;
    if (hi > horizon && transitionFrom(tz, horizon, true) === null) hi = horizon;
    while (hi > first) {
      const lo = hi - step;
      const offset = offsetNsAt(tz, hi);
      if (offsetNsAt(tz, lo) !== offset) {
        const found = transitionBetween(tz, lo, hi);
        if (found < ns) return found;
      }
      hi = lo;
    }
    return null;
  };
  extend(ZonedDateTime, {
    from(item, options = undefined) { return toZoned(item, options); },
    compare(one, two) { return compareNumbers(slotOf(toZoned(one), 'ZonedDateTime').ns, slotOf(toZoned(two), 'ZonedDateTime').ns); },
  });
  extend(ZonedDateTime.prototype, {
    add(durationLike, options = undefined) { return zonedPlus(this, durationLike, options, 1); },
    subtract(durationLike, options = undefined) { return zonedPlus(this, durationLike, options, -1); },
    until(other, options = undefined) { return zonedDifference(this, other, options, false); },
    since(other, options = undefined) { return zonedDifference(this, other, options, true); },
    with(like, options = undefined) {
      const s = slotOf(this, 'ZonedDateTime');
      const fields = partialFields(like, [...DATE_NAMES(s.calendar), ...TIME_NAMES, 'offset']);
      const local = localOf(s);
      const merged = { ...timeFieldsOf(local), offset: exactOffset(offsetNsAt(s.timeZone, s.ns)), ...mergeDateFields(s.calendar, local, fields) };
      const o = optionsOf(options);
      const disambiguation = disambiguationOf(o), useOffset = offsetOptionOf(o, 'prefer'), overflow = overflowOf(o);
      const t = checkDateTimeRange({ ...resolveDate(s.calendar, merged, overflow), ...regulateTime(merged, overflow) });
      return makeZoned(offsetInstant(s.timeZone, wallNs(t), offsetNsOf(merged.offset), useOffset, disambiguation, false), s.timeZone, s.calendar);
    },
    withPlainTime(time = undefined) {
      const s = slotOf(this, 'ZonedDateTime');
      const local = localOf(s);
      if (time === undefined) return makeZoned(startOfDayNs(s.timeZone, local), s.timeZone, s.calendar);
      const t = slotOf(toTime(time), 'PlainTime');
      return makeZoned(instantFor(s.timeZone, wallNs({ ...local, ...timeOf(t) })), s.timeZone, s.calendar);
    },
    withTimeZone(timeZone) { const s = slotOf(this, 'ZonedDateTime'); return makeZoned(s.ns, toZone(timeZone), s.calendar); },
    withCalendar(calendar) { const s = slotOf(this, 'ZonedDateTime'); return makeZoned(s.ns, s.timeZone, toCalendar(calendar)); },
    round(roundTo) {
      const s = slotOf(this, 'ZonedDateTime');
      const { increment, mode, smallest } = roundSettings(roundTo, 3);
      checkIncrement(increment, DAY_OR_TIME_MAX(smallest), smallest === 3);
      if (smallest === 9 && increment === 1) return makeZoned(s.ns, s.timeZone, s.calendar);
      const local = localOf(s);
      let ns;
      if (smallest === 3) {
        const start = startOfDayNs(s.timeZone, local), end = startOfDayNs(s.timeZone, addDays(local, 1));
        ns = start + roundForward(s.ns - start, end - start, mode);
      } else {
        const t = dateTimeFromNs(roundForward(wallNs(local), BigInt(increment) * nsOfUnit(smallest), mode));
        ns = offsetInstant(s.timeZone, wallNs(t), offsetNsAt(s.timeZone, s.ns), 'prefer', 'compatible', false);
      }
      return makeZoned(ns, s.timeZone, s.calendar);
    },
    equals(other) {
      const s = slotOf(this, 'ZonedDateTime');
      const o = slotOf(toZoned(other), 'ZonedDateTime');
      return s.ns === o.ns && sameZone(s.timeZone, o.timeZone) && s.calendar === o.calendar;
    },
    startOfDay() { const s = slotOf(this, 'ZonedDateTime'); return makeZoned(startOfDayNs(s.timeZone, localOf(s)), s.timeZone, s.calendar); },
    getTimeZoneTransition(direction) {
      const s = slotOf(this, 'ZonedDateTime');
      if (direction === undefined) throw new TypeError('Missing direction');
      const o = typeof direction === 'string' ? { direction } : optionsOf(direction);
      const which = choice(o, 'direction', ['next', 'previous'], undefined);
      if (which === undefined) throw new RangeError('Missing direction');
      const ns = transitionFrom(s.timeZone, s.ns, which === 'next');
      return ns === null ? null : makeZoned(ns, s.timeZone, s.calendar);
    },
    toInstant() { return makeInstant(slotOf(this, 'ZonedDateTime').ns); },
    toPlainDate() { const s = slotOf(this, 'ZonedDateTime'); return makePlainDate(localOf(s), s.calendar); },
    toPlainTime() { return makeTime(localOf(slotOf(this, 'ZonedDateTime'))); },
    toPlainDateTime() { const s = slotOf(this, 'ZonedDateTime'); return makeDateTime(localOf(s), s.calendar); },
    toString(options = undefined) { return zonedStringOf(this, options); },
    toJSON() { slotOf(this, 'ZonedDateTime'); return zonedStringOf(this); },
  });

  // -- getters that come from the calendar
  const calendarGetters = (C, kind, names, dateOf) => {
    const defs = {};
    const of = o => dateOf(slotOf(o, kind));
    const fields = d => calFields(d.calendar, d.y, d.m, d.d);
    const isoCalendar = d => d.calendar === 'iso8601' || d.calendar === 'gregory';
    // the ISO day on which a calendar year starts
    const yearStart = (cal, year) => { const r = calResolve(cal, year, 1, undefined, 1); return daysFromCivil(r.isoYear, r.isoMonth, r.isoDay); };
    const daysInYear = d => {
      if (isoCalendar(d)) return isLeapIso(d.y) ? 366 : 365;
      const year = fields(d).year;
      return yearStart(d.calendar, year + 1) - yearStart(d.calendar, year);
    };
    const dayOfWeek = d => ((epochDays(d) + 3) % 7 + 7) % 7 + 1;
    const week = d => {
      if (d.calendar !== 'iso8601') return {};
      const thursday = epochDays(d) + 4 - dayOfWeek(d);
      const year = civilFromDays(thursday).y;
      return { year, week: Math.floor((thursday - daysFromCivil(year, 1, 1)) / 7) + 1 };
    };
    const all = {
      era: d => d.calendar === 'gregory' ? (d.y <= 0 ? 'bce' : 'ce') : fields(d).era,
      eraYear: d => fields(d).eraYear,
      year: d => fields(d).year,
      month: d => fields(d).month,
      monthCode: d => fields(d).monthCode,
      day: d => fields(d).day,
      monthsInYear: d => fields(d).monthsInYear,
      daysInMonth: d => fields(d).daysInMonth,
      daysInYear,
      inLeapYear: d => {
        if (isoCalendar(d)) return isLeapIso(d.y);
        if (/^(chinese|dangi|hebrew)$/.test(d.calendar)) return calResolve(d.calendar, fields(d).year, 1, undefined, 1).monthsInYear > 12;
        return daysInYear(d) > (d.calendar.startsWith('islamic') ? 354 : 365);
      },
      dayOfWeek,
      dayOfYear: d => epochDays(d) - (isoCalendar(d) ? daysFromCivil(d.y, 1, 1) : yearStart(d.calendar, fields(d).year)) + 1,
      weekOfYear: d => week(d).week,
      yearOfWeek: d => week(d).year,
      daysInWeek: () => 7,
    };
    for (const name of names) defs[name] = o => all[name](of(o));
    getters(C.prototype, defs);
  };
  const DATE_GETTERS = ['era', 'eraYear', 'year', 'month', 'monthCode', 'day', 'dayOfWeek', 'dayOfYear', 'weekOfYear', 'yearOfWeek',
    'daysInWeek', 'daysInMonth', 'daysInYear', 'monthsInYear', 'inLeapYear'];
  calendarGetters(PlainDate, 'PlainDate', DATE_GETTERS, s => s);
  calendarGetters(PlainDateTime, 'PlainDateTime', DATE_GETTERS, s => s);
  calendarGetters(ZonedDateTime, 'ZonedDateTime', DATE_GETTERS, localOf);
  calendarGetters(PlainYearMonth, 'PlainYearMonth', ['era', 'eraYear', 'year', 'month', 'monthCode', 'daysInMonth', 'daysInYear', 'monthsInYear', 'inLeapYear'], s => s);
  calendarGetters(PlainMonthDay, 'PlainMonthDay', ['monthCode', 'day'], s => s);
  const wallGetters = {};
  for (const [name, k] of TIME_KEYS) wallGetters[name] = o => localOf(slotOf(o, 'ZonedDateTime'))[k];
  getters(ZonedDateTime.prototype, {
    ...wallGetters,
    offsetNanoseconds: o => { const s = slotOf(o, 'ZonedDateTime'); return Number(offsetNsAt(s.timeZone, s.ns)); },
    offset: o => { const s = slotOf(o, 'ZonedDateTime'); return exactOffset(offsetNsAt(s.timeZone, s.ns)); },
    hoursInDay: o => {
      const s = slotOf(o, 'ZonedDateTime'), local = localOf(s);
      return ratio(startOfDayNs(s.timeZone, addDays(local, 1)) - startOfDayNs(s.timeZone, local), nsOfUnit(4));
    },
  });

  const Temporal = Object.create(Object.prototype);
  Object.defineProperty(Temporal, Symbol.toStringTag, { value: 'Temporal', configurable: true });
  for (const [k, C] of Object.entries({ Duration, Instant, PlainDate, PlainTime, PlainDateTime, PlainYearMonth, PlainMonthDay, ZonedDateTime })) {
    Object.defineProperty(Temporal, k, { value: C, writable: true, configurable: true, enumerable: false });
  }

  // Temporal.Now: the current instant, in the system time zone unless one is given.
  const DateTimeFormat = G.Intl.DateTimeFormat, resolvedOptions = DateTimeFormat.prototype.resolvedOptions, dateNow = G.Date.now;
  const systemZone = () => Reflect.apply(resolvedOptions, new DateTimeFormat(), []).timeZone;
  // ToTemporalTimeZoneIdentifier: an identifier, or an ISO string that names a zone.
  const zoneArgument = v => {
    if (v === undefined) return systemZone();
    if (v !== null && typeof v === 'object' && v[TEMPORAL]?.kind === 'ZonedDateTime') return v[TEMPORAL].timeZone;
    if (typeof v !== 'string' || /^[+-]\d\d(:?\d\d)?$/.test(v) || !/^([+-]\d\d)?\d{4}-?\d\d/.test(v)) return checkZone(v);
    const p = parseISO(v);
    if (!p) return checkZone(v);
    if (p.tz !== null) return checkZone(p.tz);
    if (p.offStr === 'Z' || p.offStr === 'z') return 'UTC';
    if (p.offStr && /^[+-]\d\d(:?\d\d)?$/.test(p.offStr)) return checkZone(p.offStr);
    throw new RangeError('Invalid time zone: ' + v);
  };
  const nowNs = () => BigInt(dateNow()) * 1000000n;
  const zonedNow = zone => { const tz = zoneArgument(zone); return new ZonedDateTime(nowNs(), tz); };
  const Now = Object.create(Object.prototype);
  extend(Now, {
    timeZoneId() { return systemZone(); },
    instant() { return new Instant(nowNs()); },
    zonedDateTimeISO(zone = undefined) { return zonedNow(zone); },
    plainDateTimeISO(zone = undefined) { return zonedNow(zone).toPlainDateTime(); },
    plainDateISO(zone = undefined) { return zonedNow(zone).toPlainDate(); },
    plainTimeISO(zone = undefined) { return zonedNow(zone).toPlainTime(); },
  });
  Object.defineProperty(Now, Symbol.toStringTag, { value: 'Temporal.Now', configurable: true });
  Object.defineProperty(Temporal, 'Now', { value: Now, writable: true, configurable: true, enumerable: false });
  expose('Temporal', Temporal);

  // Hooks used by Intl.DateTimeFormat and Intl.DurationFormat in 1-z-lang.js.
  const DATE_TIME_KINDS = new Set(['Instant', 'PlainDate', 'PlainTime', 'PlainDateTime', 'PlainYearMonth', 'PlainMonthDay', 'ZonedDateTime']);
  K.isTemporalDateTime = v => !!(v && typeof v === 'object' && v[TEMPORAL] && DATE_TIME_KINDS.has(v[TEMPORAL].kind));
  K.temporalKind = v => v?.[TEMPORAL]?.kind || null;
  K.temporalDuration = v => v && typeof v === 'object' && v[TEMPORAL]?.kind === 'Duration' ? { ...v[TEMPORAL].rec } : null;

  const ALLOWED = {
    PlainDate: ['weekday', 'era', 'year', 'month', 'day'],
    PlainYearMonth: ['era', 'year', 'month'],
    PlainMonthDay: ['month', 'day'],
    PlainTime: ['dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits'],
    PlainDateTime: ['weekday', 'era', 'year', 'month', 'day', 'dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits'],
    Instant: ['weekday', 'era', 'year', 'month', 'day', 'dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits', 'timeZoneName'],
  };
  const DEFAULTS = {
    PlainDate: { year: 'numeric', month: 'numeric', day: 'numeric' },
    PlainYearMonth: { year: 'numeric', month: 'numeric' },
    PlainMonthDay: { month: 'numeric', day: 'numeric' },
    PlainTime: { hour: 'numeric', minute: 'numeric', second: 'numeric' },
    PlainDateTime: { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' },
    Instant: { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' },
  };
  const EXPLICIT_FIELDS = ['weekday', 'year', 'month', 'day', 'dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits'];

  K.handleTemporalDateTime = (s, obj) => {
    const t = obj[TEMPORAL];
    const kind = t.kind;
    if (kind === 'ZonedDateTime') throw new TypeError('DateTimeFormat cannot format Temporal.ZonedDateTime; use ZonedDateTime.prototype.toLocaleString');
    const resolvedCal = s.resolved.calendar;
    if (kind === 'PlainDate' || kind === 'PlainDateTime') {
      if (t.calendar !== 'iso8601' && t.calendar !== resolvedCal) throw new RangeError(`Calendar mismatch: ${t.calendar} vs ${resolvedCal}`);
    } else if (kind === 'PlainYearMonth' || kind === 'PlainMonthDay') {
      if (t.calendar !== resolvedCal) throw new RangeError(`Calendar mismatch: ${t.calendar} vs ${resolvedCal}`);
    }
    const raw = s.raw || s.options;
    const isPlain = kind !== 'Instant';
    const opts = Object.create(null);
    for (const k of ['localeMatcher', 'numberingSystem', 'hour12', 'hourCycle', 'formatMatcher']) {
      if (raw[k] !== undefined) opts[k] = raw[k];
    }
    opts.calendar = resolvedCal;
    opts.timeZone = isPlain ? 'UTC' : s.resolved.timeZone;
    const allowed = ALLOWED[kind];
    if (raw.dateStyle || raw.timeStyle) {
      if (kind === 'PlainDate' || kind === 'PlainYearMonth' || kind === 'PlainMonthDay') {
        if (!raw.dateStyle) throw new TypeError(`Cannot format Temporal.${kind} with timeStyle only`);
        opts.dateStyle = raw.dateStyle;
      } else if (kind === 'PlainTime') {
        if (!raw.timeStyle) throw new TypeError('Cannot format Temporal.PlainTime with dateStyle only');
        opts.timeStyle = raw.timeStyle;
      } else {
        if (raw.dateStyle) opts.dateStyle = raw.dateStyle;
        if (raw.timeStyle) opts.timeStyle = raw.timeStyle;
      }
      if (isPlain) opts._temporal = kind;
    } else if (EXPLICIT_FIELDS.some(k => raw[k] !== undefined)) {
      let overlap = false;
      for (const k of EXPLICIT_FIELDS) {
        if (raw[k] !== undefined && allowed.includes(k)) { opts[k] = raw[k]; overlap = true; }
      }
      if (!overlap) throw new TypeError(`No overlapping DateTimeFormat options for Temporal.${kind}`);
      if (raw.era !== undefined && allowed.includes('era')) opts.era = raw.era;
      if (raw.timeZoneName !== undefined && allowed.includes('timeZoneName')) opts.timeZoneName = raw.timeZoneName;
      if (isPlain) opts._temporal = kind;
    } else {
      Object.assign(opts, DEFAULTS[kind]);
      if (raw.era !== undefined && allowed.includes('era')) opts.era = raw.era;
      if (raw.timeZoneName !== undefined && allowed.includes('timeZoneName')) opts.timeZoneName = raw.timeZoneName;
      if (isPlain) opts._temporal = kind;
    }
    let ms;
    if (kind === 'Instant') ms = floorDivMs(t.ns);
    else if (kind === 'PlainTime') ms = (((t.h * 60 + t.mi) * 60 + t.s) * 1000 + t.ms);
    else if (kind === 'PlainDateTime') ms = daysFromCivil(t.y, t.m, t.d) * DAY_MS + (((t.h * 60 + t.mi) * 60 + t.s) * 1000 + t.ms);
    else ms = daysFromCivil(t.y, t.m, t.d) * DAY_MS + 43200000;
    return { kind, opts, ms };
  };
})();
