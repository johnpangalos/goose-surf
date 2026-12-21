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

  // Resolve named-zone offsets at the instant being formatted, including DST.
  const offsetAt = (tz, ms) => {
    const fixed = parseZoneOffsetMs(tz);
    if (fixed !== null) return fixed;
    const fmt = new G.Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' });
    const name = fmt.formatToParts(ms).find(p => p.type === 'timeZoneName').value;
    if (name === 'GMT') return 0;
    const m = /^GMT([+-])(\d\d):(\d\d)(?::(\d\d))?$/.exec(name);
    if (!m) throw new RangeError('Invalid time zone offset');
    return (m[1] === '-' ? -1 : 1) * ((+m[2] * 60 + +m[3]) * 60 + +(m[4] || 0)) * 1000;
  };
  const toInt = (v, def = 0) => {
    if (v === undefined) return def;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new RangeError('Temporal field must be finite');
    const t = Math.trunc(n);
    return t === 0 ? 0 : t;
  };
  const toIntegral = (v, def = 0) => {
    if (v === undefined) return def;
    const n = Number(v);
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

  // Parse ISO 8601 date/time/instant string with optional offset, [tz], [u-ca=cal].
  const parseISO = text => {
    const s = String(text);
    const m = /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2}(?:[.,]\d{1,9})?)?)?)?((?:\[[^\]]*\])*)$/.exec(s);
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const hasTime = m[4] !== undefined;
    const h = hasTime ? +m[4] : 0, mi = hasTime ? +m[5] : 0, sec = m[6] !== undefined ? +m[6] : 0;
    const frac = (m[7] || '').padEnd(9, '0');
    const ms = +frac.slice(0, 3), us = +frac.slice(3, 6), ns = +frac.slice(6, 9);
    const offStr = m[8] || null;
    let tz = null, cal = 'iso8601';
    for (const am of (m[9] || '').matchAll(/\[(!?)([^\]]+)\]/g)) {
      const body = am[2];
      const eq = body.indexOf('=');
      if (eq < 0) { if (tz === null) tz = body; }
      else if (body.slice(0, eq) === 'u-ca') cal = canonCal(body.slice(eq + 1));
    }
    let offNs = null;
    if (offStr === 'Z' || offStr === 'z') offNs = 0n;
    else if (offStr) {
      const om = /^([+-])(\d{2})(?::?(\d{2})(?::?(\d{2})(?:[.,](\d{1,9}))?)?)?$/.exec(offStr);
      if (!om) return null;
      const sign = om[1] === '-' ? -1n : 1n;
      const oh = BigInt(+om[2]), omi = BigInt(+(om[3] || 0)), os = BigInt(+(om[4] || 0));
      const ons = BigInt((om[5] || '').padEnd(9, '0'));
      offNs = sign * (((oh * 60n + omi) * 60n + os) * 1000000000n + ons);
    }
    return { y, mo, d, hasTime, h, mi, sec, ms, us, ns, offStr, offNs, tz, cal };
  };
  const parseISOTime = text => {
    const s = String(text);
    const full = parseISO(s);
    if (full && full.hasTime) return full;
    const m = /^T?(\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?(?:[+-]\d{2}(?::?\d{2})?)?(?:\[[^\]]*\])*$/.exec(s);
    if (!m) return null;
    const frac = (m[4] || '').padEnd(9, '0');
    return { h: +m[1], mi: +m[2], sec: m[3] !== undefined ? +m[3] : 0, ms: +frac.slice(0, 3), us: +frac.slice(3, 6), ns: +frac.slice(6, 9) };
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

  const DUR_KEYS = ['years', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds', 'milliseconds', 'microseconds', 'nanoseconds'];
  const Duration = defTemporal('Duration', function Duration(years, months, weeks, days, hours, minutes, seconds, milliseconds, microseconds, nanoseconds) {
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
    toString() {
      const { sign, rec } = slotOf(this, 'Duration');
      if (!sign) return 'PT0S';
      let d = '', t = '';
      if (rec.years) d += Math.abs(rec.years) + 'Y';
      if (rec.months) d += Math.abs(rec.months) + 'M';
      if (rec.weeks) d += Math.abs(rec.weeks) + 'W';
      if (rec.days) d += Math.abs(rec.days) + 'D';
      if (rec.hours) t += Math.abs(rec.hours) + 'H';
      if (rec.minutes) t += Math.abs(rec.minutes) + 'M';
      const sub = BigInt(Math.abs(rec.seconds)) * 1000000000n + BigInt(Math.abs(rec.milliseconds)) * 1000000n + BigInt(Math.abs(rec.microseconds)) * 1000n + BigInt(Math.abs(rec.nanoseconds));
      if (sub > 0n) {
        const s = sub / 1000000000n, rem = String(sub % 1000000000n).padStart(9, '0').replace(/0+$/, '');
        t += s + (rem ? '.' + rem : '') + 'S';
      }
      return (sign < 0 ? '-' : '') + 'P' + d + (t ? 'T' + t : '');
    },
    toLocaleString(l, o) { slotOf(this, 'Duration'); return new G.Intl.DurationFormat(l, o).format(this); },
  });

  const Instant = defTemporal('Instant', function Instant(epochNanoseconds) {
    if (!new.target) throw new TypeError("Constructor Temporal.Instant requires 'new'");
    if (typeof epochNanoseconds !== 'bigint') throw new TypeError('epochNanoseconds must be a BigInt');
    if (epochNanoseconds < -MAX_NS || epochNanoseconds > MAX_NS) throw new RangeError('epochNanoseconds out of range');
    hide(this, TEMPORAL, { kind: 'Instant', ns: epochNanoseconds });
  }, {
    get epochNanoseconds() { return slotOf(this, 'Instant').ns; },
    get epochMilliseconds() { return floorDivMs(slotOf(this, 'Instant').ns); },
    toString() {
      const ns = slotOf(this, 'Instant').ns;
      const ms = floorDivMs(ns);
      const rem = Number(ns - BigInt(ms) * 1000000n);
      const d = new Date(ms);
      const base = `${padY(d.getUTCFullYear())}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
      return base + fmtFrac(d.getUTCMilliseconds(), Math.floor(rem / 1000), rem % 1000) + 'Z';
    },
    toLocaleString(l, o) { slotOf(this, 'Instant'); return new G.Intl.DateTimeFormat(l, o).format(this); },
  }, {
    from(item) {
      if (item && typeof item === 'object' && item[TEMPORAL]?.kind === 'Instant') return new Instant(item[TEMPORAL].ns);
      if (item && typeof item === 'object' && item[TEMPORAL]?.kind === 'ZonedDateTime') return new Instant(item[TEMPORAL].ns);
      const p = parseISO(item);
      if (!p || p.offNs === null) throw new RangeError('Invalid Temporal.Instant string');
      checkIsoDate(p.y, p.mo, p.d);
      checkIsoTime(p.h, p.mi, p.sec, p.ms, p.us, p.ns);
      const days = BigInt(daysFromCivil(p.y, p.mo, p.d));
      const timeNs = (((BigInt(p.h) * 60n + BigInt(p.mi)) * 60n + BigInt(p.sec)) * 1000000000n) + BigInt(p.ms) * 1000000n + BigInt(p.us) * 1000n + BigInt(p.ns);
      return new Instant(days * 86400000000000n + timeNs - p.offNs);
    },
    fromEpochMilliseconds(ms) { return new Instant(BigInt(toIntegral(ms, NaN)) * 1000000n); },
    fromEpochNanoseconds(ns) { return new Instant(ns); },
  });

  const makePlainDate = (y, m, d, cal, cachedFields = null) => {
    const o = Object.create(PlainDate.prototype);
    hide(o, TEMPORAL, { kind: 'PlainDate', y, m, d, calendar: cal, fields: cachedFields });
    return o;
  };
  const dateFieldsOf = s => s.fields || (s.fields = calFields(s.calendar, s.y, s.m, s.d));

  const PlainDate = defTemporal('PlainDate', function PlainDate(isoYear, isoMonth, isoDay, calendar = 'iso8601') {
    if (!new.target) throw new TypeError("Constructor Temporal.PlainDate requires 'new'");
    const y = toInt(isoYear, NaN), m = toInt(isoMonth, NaN), d = toInt(isoDay, NaN);
    const cal = canonCal(calendar);
    checkIsoDate(y, m, d);
    hide(this, TEMPORAL, { kind: 'PlainDate', y, m, d, calendar: cal, fields: null });
  }, {
    get calendarId() { return slotOf(this, 'PlainDate').calendar; },
    get year() { return dateFieldsOf(slotOf(this, 'PlainDate')).year; },
    get eraYear() { return dateFieldsOf(slotOf(this, 'PlainDate')).eraYear; },
    get month() { return dateFieldsOf(slotOf(this, 'PlainDate')).month; },
    get monthCode() { return dateFieldsOf(slotOf(this, 'PlainDate')).monthCode; },
    get day() { return dateFieldsOf(slotOf(this, 'PlainDate')).day; },
    get monthsInYear() { return dateFieldsOf(slotOf(this, 'PlainDate')).monthsInYear; },
    get daysInMonth() { return dateFieldsOf(slotOf(this, 'PlainDate')).daysInMonth; },
    withCalendar(cal) {
      const s = slotOf(this, 'PlainDate');
      return makePlainDate(s.y, s.m, s.d, canonCal(cal));
    },
    toZonedDateTime(tzLike) {
      const s = slotOf(this, 'PlainDate');
      const tz = checkZone(typeof tzLike === 'object' && tzLike !== null ? tzLike.timeZone : tzLike);
      const time = tzLike?.plainTime;
      const t = slotOf(time === undefined ? new PlainTime() : PlainTime.from(time), 'PlainTime');
      const wall = daysFromCivil(s.y, s.m, s.d) * DAY_MS + ((t.h * 60 + t.mi) * 60 + t.s) * 1000 + t.ms;
      // The earlier offset selects the first occurrence of a repeated local
      // time and moves a nonexistent time forward across the gap.
      let offset = offsetAt(tz, wall - DAY_MS);
      const later = offsetAt(tz, wall + DAY_MS);
      if (later !== offset && offsetAt(tz, wall - offset) !== offset && offsetAt(tz, wall - later) === later) offset = later;
      const ns = BigInt(wall - offset) * 1000000n + BigInt(t.us * 1000 + t.ns);
      return new ZonedDateTime(ns, tz, s.calendar);
    },
    toString() {
      const s = slotOf(this, 'PlainDate');
      return `${padY(s.y)}-${pad2(s.m)}-${pad2(s.d)}${s.calendar === 'iso8601' ? '' : `[u-ca=${s.calendar}]`}`;
    },
    toLocaleString(l, o) { slotOf(this, 'PlainDate'); return new G.Intl.DateTimeFormat(l, o).format(this); },
  }, {
    from(item) {
      if (item && typeof item === 'object') {
        const t = item[TEMPORAL];
        if (t?.kind === 'PlainDate' || t?.kind === 'PlainDateTime') return makePlainDate(t.y, t.m, t.d, t.calendar);
        const cal = canonCal(item.calendar);
        const year = toInt(item.year, NaN);
        const day = toInt(item.day, NaN);
        const mc = item.monthCode;
        const month = item.month !== undefined ? toInt(item.month, NaN) : undefined;
        if (Number.isNaN(year) || Number.isNaN(day) || (mc === undefined && (month === undefined || Number.isNaN(month))))
          throw new TypeError('Missing PlainDate fields');
        const resolved = calResolve(cal, year, month, mc, day);
        checkIsoDate(resolved.isoYear, resolved.isoMonth, resolved.isoDay);
        return makePlainDate(resolved.isoYear, resolved.isoMonth, resolved.isoDay, cal, resolved);
      }
      const p = parseISO(item);
      if (!p || (p.offStr === 'Z' || p.offStr === 'z')) throw new RangeError('Invalid Temporal.PlainDate string');
      return new PlainDate(p.y, p.mo, p.d, p.cal);
    },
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
    toString() {
      const s = slotOf(this, 'PlainTime');
      return `${pad2(s.h)}:${pad2(s.mi)}:${pad2(s.s)}${fmtFrac(s.ms, s.us, s.ns)}`;
    },
    toLocaleString(l, o) { slotOf(this, 'PlainTime'); return new G.Intl.DateTimeFormat(l, o).format(this); },
  }, {
    from(item) {
      if (item && typeof item === 'object') {
        const t = item[TEMPORAL];
        if (t?.kind === 'PlainTime' || t?.kind === 'PlainDateTime') return new PlainTime(t.h, t.mi, t.s, t.ms, t.us, t.ns);
        return new PlainTime(item.hour ?? 0, item.minute ?? 0, item.second ?? 0, item.millisecond ?? 0, item.microsecond ?? 0, item.nanosecond ?? 0);
      }
      const p = parseISOTime(item);
      if (!p || p.offStr === 'Z' || p.offStr === 'z') throw new RangeError('Invalid Temporal.PlainTime string');
      return new PlainTime(p.h, p.mi, p.sec, p.ms, p.us, p.ns);
    },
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
    get year() { return dateFieldsOf(slotOf(this, 'PlainDateTime')).year; },
    get eraYear() { return dateFieldsOf(slotOf(this, 'PlainDateTime')).eraYear; },
    get month() { return dateFieldsOf(slotOf(this, 'PlainDateTime')).month; },
    get monthCode() { return dateFieldsOf(slotOf(this, 'PlainDateTime')).monthCode; },
    get day() { return dateFieldsOf(slotOf(this, 'PlainDateTime')).day; },
    get hour() { return slotOf(this, 'PlainDateTime').h; },
    get minute() { return slotOf(this, 'PlainDateTime').mi; },
    get second() { return slotOf(this, 'PlainDateTime').s; },
    get millisecond() { return slotOf(this, 'PlainDateTime').ms; },
    get microsecond() { return slotOf(this, 'PlainDateTime').us; },
    get nanosecond() { return slotOf(this, 'PlainDateTime').ns; },
    withCalendar(cal) {
      const s = slotOf(this, 'PlainDateTime');
      return new PlainDateTime(s.y, s.m, s.d, s.h, s.mi, s.s, s.ms, s.us, s.ns, canonCal(cal));
    },
    toString() {
      const s = slotOf(this, 'PlainDateTime');
      return `${padY(s.y)}-${pad2(s.m)}-${pad2(s.d)}T${pad2(s.h)}:${pad2(s.mi)}:${pad2(s.s)}${fmtFrac(s.ms, s.us, s.ns)}${s.calendar === 'iso8601' ? '' : `[u-ca=${s.calendar}]`}`;
    },
    toLocaleString(l, o) { slotOf(this, 'PlainDateTime'); return new G.Intl.DateTimeFormat(l, o).format(this); },
  }, {
    from(item) {
      if (item && typeof item === 'object') {
        const t = item[TEMPORAL];
        if (t?.kind === 'PlainDateTime') return new PlainDateTime(t.y, t.m, t.d, t.h, t.mi, t.s, t.ms, t.us, t.ns, t.calendar);
        if (t?.kind === 'PlainDate') return new PlainDateTime(t.y, t.m, t.d, 0, 0, 0, 0, 0, 0, t.calendar);
        const pd = PlainDate.from(item);
        const ps = pd[TEMPORAL];
        return new PlainDateTime(ps.y, ps.m, ps.d, item.hour ?? 0, item.minute ?? 0, item.second ?? 0, item.millisecond ?? 0, item.microsecond ?? 0, item.nanosecond ?? 0, ps.calendar);
      }
      const p = parseISO(item);
      if (!p || p.offStr === 'Z' || p.offStr === 'z') throw new RangeError('Invalid Temporal.PlainDateTime string');
      return new PlainDateTime(p.y, p.mo, p.d, p.h, p.mi, p.sec, p.ms, p.us, p.ns, p.cal);
    },
  });

  const PlainYearMonth = defTemporal('PlainYearMonth', function PlainYearMonth(isoYear, isoMonth, calendar = 'iso8601', referenceISODay = 1) {
    if (!new.target) throw new TypeError("Constructor Temporal.PlainYearMonth requires 'new'");
    const y = toInt(isoYear, NaN), m = toInt(isoMonth, NaN), d = toInt(referenceISODay, 1);
    const cal = canonCal(calendar);
    checkIsoYearMonth(y, m, d);
    hide(this, TEMPORAL, { kind: 'PlainYearMonth', y, m, d, calendar: cal, fields: null });
  }, {
    get calendarId() { return slotOf(this, 'PlainYearMonth').calendar; },
    get year() { return dateFieldsOf(slotOf(this, 'PlainYearMonth')).year; },
    get eraYear() { return dateFieldsOf(slotOf(this, 'PlainYearMonth')).eraYear; },
    get month() { return dateFieldsOf(slotOf(this, 'PlainYearMonth')).month; },
    get monthCode() { return dateFieldsOf(slotOf(this, 'PlainYearMonth')).monthCode; },
    get monthsInYear() { return dateFieldsOf(slotOf(this, 'PlainYearMonth')).monthsInYear; },
    toString() {
      const s = slotOf(this, 'PlainYearMonth');
      return s.calendar === 'iso8601' ? `${padY(s.y)}-${pad2(s.m)}` : `${padY(s.y)}-${pad2(s.m)}-${pad2(s.d)}[u-ca=${s.calendar}]`;
    },
    toLocaleString(l, o) { slotOf(this, 'PlainYearMonth'); return new G.Intl.DateTimeFormat(l, o).format(this); },
  });

  const PlainMonthDay = defTemporal('PlainMonthDay', function PlainMonthDay(isoMonth, isoDay, calendar = 'iso8601', referenceISOYear = 1972) {
    if (!new.target) throw new TypeError("Constructor Temporal.PlainMonthDay requires 'new'");
    const m = toInt(isoMonth, NaN), d = toInt(isoDay, NaN), y = toInt(referenceISOYear, 1972);
    const cal = canonCal(calendar);
    checkIsoDate(y, m, d);
    hide(this, TEMPORAL, { kind: 'PlainMonthDay', y, m, d, calendar: cal, fields: null });
  }, {
    get calendarId() { return slotOf(this, 'PlainMonthDay').calendar; },
    get monthCode() { return dateFieldsOf(slotOf(this, 'PlainMonthDay')).monthCode; },
    get day() { return dateFieldsOf(slotOf(this, 'PlainMonthDay')).day; },
    toString() {
      const s = slotOf(this, 'PlainMonthDay');
      return s.calendar === 'iso8601' ? `${pad2(s.m)}-${pad2(s.d)}` : `${padY(s.y)}-${pad2(s.m)}-${pad2(s.d)}[u-ca=${s.calendar}]`;
    },
    toLocaleString(l, o) { slotOf(this, 'PlainMonthDay'); return new G.Intl.DateTimeFormat(l, o).format(this); },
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
    toString() {
      const s = slotOf(this, 'ZonedDateTime');
      const offset = offsetAt(s.timeZone, floorDivMs(s.ns));
      const local = new Instant(s.ns + BigInt(offset) * 1000000n).toString().slice(0, -1);
      const minutes = Math.round(Math.abs(offset) / 60000);
      const zone = (offset < 0 ? '-' : '+') + pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60);
      return local + zone + `[${s.timeZone}]` + (s.calendar === 'iso8601' ? '' : `[u-ca=${s.calendar}]`);
    },
    toLocaleString(l, o) {
      const s = slotOf(this, 'ZonedDateTime');
      if (o !== undefined && o !== null && o.timeZone !== undefined) throw new TypeError('ZonedDateTime.prototype.toLocaleString does not accept timeZone option');
      const dtf = new G.Intl.DateTimeFormat(l, { ...(o || {}), timeZone: s.timeZone });
      const resolvedCal = dtf.resolvedOptions().calendar;
      if (s.calendar !== 'iso8601' && s.calendar !== resolvedCal) throw new RangeError('Mismatched calendar in ZonedDateTime.prototype.toLocaleString');
      return dtf.format(new Instant(s.ns));
    },
  });

  const Temporal = Object.create(Object.prototype);
  Object.defineProperty(Temporal, Symbol.toStringTag, { value: 'Temporal', configurable: true });
  for (const [k, C] of Object.entries({ Duration, Instant, PlainDate, PlainTime, PlainDateTime, PlainYearMonth, PlainMonthDay, ZonedDateTime })) {
    Object.defineProperty(Temporal, k, { value: C, writable: true, configurable: true, enumerable: false });
  }
  expose('Temporal', Temporal);

  // Date.prototype.toTemporalInstant: the Date's time value as a Temporal.Instant.
  // The native getTime performs the thisTimeValue brand check, so a non-Date receiver throws TypeError.
  const dateTimeValue = Date.prototype.getTime;
  hide(Date.prototype, 'toTemporalInstant', {
    toTemporalInstant() {
      const t = dateTimeValue.call(this);
      if (t !== t) throw new RangeError('Cannot convert an invalid Date to a Temporal.Instant');
      return new Instant(BigInt(t) * 1000000n);
    },
  }.toTemporalInstant);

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
