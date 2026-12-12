// The page owns Intl objects. Normalize common options here and send only
// the primitive operation to ICU. Report unsupported operations explicitly.
function nativeIntl({cls, method, locales = [], options = {}, args = []}) {
  const call = (method, locale, options, a, b) => {
    const json = bridge(25, 0, JSON.stringify({method, locale, options, a, b}));
    if (!json) throw new RangeError('Invalid locale or unsupported Intl operation');
    return JSON.parse(json);
  };
  const unsupported = {error:'Unsupported native Intl operation', name:'TypeError'};
  try {
    const tags = [...new Set(locales.map(l => call('canonical', l)))];
    if (method === 'getCanonicalLocales') return {value:tags};
    const locale = tags[0] || 'en-US';
    const o = {locale};
    const resolved = method === 'resolvedOptions';
    const arg = args[0];
    const value = arg && typeof arg === 'object' ? arg.n ?? arg.b : arg;
    if (method === 'formatToParts') o.parts = true;
    const run = name => ({value:call(name, locale, o, String(value), args[1])});
    const choice = (key, values, fallback) => {
      const v = options[key] ?? fallback;
      if (!values.includes(v)) throw new RangeError('Invalid option ' + key);
      return v;
    };
    if (cls === 'NumberFormat') {
      o.style = choice('style', ['decimal','percent','currency'], 'decimal');
      if (resolved) o.numberingSystem = call('digits', locale);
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
        Math.max(o.minimumFractionDigits, o.style === 'decimal' ? 3 : fraction));
      o.useGrouping = options.useGrouping ?? 'auto';
      if (method === 'format' || o.parts) return run('number');
    } else if (cls === 'DateTimeFormat' || cls === 'Date') {
      o.timeZone = options.timeZone ?? 'UTC';
      const fields = {weekday:'E',year:'y',month:'M',day:'d',hour:options.hour12 === false ? 'H' : options.hour12 ? 'h' : 'j',minute:'m',second:'s'};
      for (const k of Object.keys(fields)) if (options[k] !== undefined) o[k] = options[k];
      if (!Object.keys(fields).some(k => k in o)) {
        if (method !== 'toLocaleTimeString') o.year = o.month = o.day = 'numeric';
        if (cls === 'Date' && method !== 'toLocaleDateString') o.hour = o.minute = o.second = 'numeric';
      }
      if (!resolved) {
        const widths = {'numeric':1,'2-digit':2,short:3,long:4,narrow:5};
        o.skeleton = Object.keys(fields).map(k => !(k in o) ? '' : fields[k].repeat(widths[o[k]] ?? 1)).join('');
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
    } else if (cls === 'Collator') {
      o.numeric = !!options.numeric;
      o.sensitivity = choice('sensitivity', ['base','accent','case','variant'], 'variant');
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
