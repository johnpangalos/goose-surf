// A digital clock forms one element of a localized list. Both host
// adapters supply their own number and list formatters.
export const durationUnits = ['year','month','week','day','hour','minute','second','millisecond','microsecond','nanosecond'];
export const durationText = (options, duration, parts, format) => {
  // Start with exact integers. For example, 10,000,000 seconds and
  // one nanosecond cannot be represented together in a double.
  const numbers = durationUnits.map(k => BigInt(Math.abs(duration[k + 's'] || 0)));
  const [years, months, weeks, days, hours, minutes, seconds, ms, us, ns] = numbers;
  const time = ((((days * 24n + hours) * 60n + minutes) * 60n + seconds) * 1000n + ms) * 1000000n + us * 1000n + ns;
  if (years >= 4294967296n || months >= 4294967296n || weeks >= 4294967296n || time >= 9007199254740992000000000n)
    throw new RangeError('Duration out of range');
  let negative = durationUnits.some(k => duration[k + 's'] < 0);
  const fields = [], texts = [];
  let separator, clock = false;
  const digits = style => style === 'numeric' || style === '2-digit';
  const display = (i, n) => n !== 0n || options[durationUnits[i] + 'sDisplay'] === 'always';
  const showSeconds = display(6, seconds + ms + us + ns);
  for (let i = 0; i < durationUnits.length; i++) {
    const unit = durationUnits[i], style = options[unit + 's'];
    const numeric = digits(style);
    const fraction = i >= 6 && i < 9 && options[durationUnits[i+1] + 's'] === 'numeric';
    let value = numbers[i], places = 0;
    if (fraction) {
      // Combine smaller fields without balancing clock units like minutes.
      for (let j = i + 1; j < numbers.length; j++) {
        value = value * 1000n + numbers[j];
        places += 3;
      }
    }
    const bridgeMinute = i === 5 && digits(options.hours) && display(4, hours) && showSeconds;
    if (display(i, value) || bridgeMinute) {
      const settings = {};
      if (numeric) {
        settings.useGrouping = false;
        if (style === '2-digit') settings.minimumIntegerDigits = 2;
      } else {
        settings.style = 'unit';
        settings.unit = unit;
        settings.unitDisplay = style;
      }
      settings.minimumFractionDigits = fraction ? options.fractionalDigits ?? 0 : 0;
      settings.maximumFractionDigits = fraction ? options.fractionalDigits ?? 9 : 0;
      settings.roundingMode = 'trunc';
      let decimal = String(value);
      if (places) {
        decimal = decimal.padStart(places + 1, '0');
        decimal = decimal.slice(0, -places) + '.' + decimal.slice(-places);
      }
      if (negative) decimal = '-' + decimal;
      negative = false;
      const field = format.number(settings, decimal);
      for (const part of field) part.unit = unit;
      // The clock is one list item, with an unlabelled time separator.
      if (numeric && clock) {
        separator ??= format.separator();
        fields[fields.length - 1].push({type:'literal', value:separator}, ...field);
      } else fields.push(field);
      clock = numeric;
    }
    if (fraction) break;
  }
  for (const field of fields) texts.push(field.map(p => p.value).join(''));
  const opts = {type:'unit',style:options.style === 'digital' ? 'short' : options.style};
  const list = texts.length ? format.list(opts, texts) : [];
  if (!parts) return list.map(p => p.value).join('');
  const out = [];
  let i = 0;
  for (const p of list) {
    if (p.type === 'element') out.push(...fields[i++]);
    else out.push(p);
  }
  return out;
};
