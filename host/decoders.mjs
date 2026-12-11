// Decoders for the Encoding Standard's Chinese, Japanese and Korean encodings
// that Node reads otherwise than browsers do.
import { indexOf } from './indexes.mjs';

const END = -1;
// Each is made anew for every text. Given a byte, or the end, it answers a code
// point, a string, null for an error, or undefined for nothing yet; what it
// puts in `again` is read next.
const twoByte = (isLead, isTrail, find) => () => {
  let lead = 0;
  return (b, again) => {
    if (b === END) { if (!lead) return undefined; lead = 0; return null; }
    if (!lead) {
      if (b < 0x80) return b;
      if (isLead(b)) { lead = b; return undefined; }
      return null;
    }
    const a = lead;
    lead = 0;
    const c = isTrail(b) ? find(a, b) : 0;
    if (c) return c;
    if (b < 0x80) again.push(b);
    return null;
  };
};
const BIG5_PAIRS = { 1133: '\u00ca\u0304', 1135: '\u00ca\u030c', 1164: '\u00ea\u0304', 1166: '\u00ea\u030c' };
const DECODERS = {
  'EUC-KR': twoByte(b => b > 0x80 && b < 0xff, b => b > 0x40 && b < 0xff, (a, b) => indexOf('korean')[(a - 0x81) * 190 + b - 0x41]),
  Big5: twoByte(b => b > 0x80 && b < 0xff, b => (b > 0x3f && b < 0x7f) || (b > 0xa0 && b < 0xff), (a, b) => { const p = (a - 0x81) * 157 + b - (b < 0x7f ? 0x40 : 0x62); return BIG5_PAIRS[p] ?? indexOf('big5')[p]; }),
  Shift_JIS: () => {
    let lead = 0;
    return (b, again) => {
      if (b === END) { if (!lead) return undefined; lead = 0; return null; }
      if (!lead) {
        if (b <= 0x80) return b;
        if (b > 0xa0 && b < 0xe0) return 0xff61 - 0xa1 + b;
        if (b === 0xa0 || b > 0xfc) return null;
        lead = b;
        return undefined;
      }
      const a = lead;
      lead = 0;
      if ((b > 0x3f && b < 0x7f) || (b > 0x7f && b < 0xfd)) {
        const p = (a - (a < 0xa0 ? 0x81 : 0xc1)) * 188 + b - (b < 0x7f ? 0x40 : 0x41);
        if (p >= 8836 && p <= 10715) return 0xe000 - 8836 + p;
        const c = indexOf('jis0208')[p];
        if (c) return c;
      }
      if (b < 0x80) again.push(b);
      return null;
    };
  },
  'EUC-JP': () => {
    let lead = 0, second = false;
    return (b, again) => {
      if (b === END) { if (!lead) return undefined; lead = 0; second = false; return null; }
      if (lead === 0x8e && b > 0xa0 && b < 0xe0) { lead = 0; return 0xff61 - 0xa1 + b; }
      if (lead === 0x8f && b > 0xa0 && b < 0xff) { lead = b; second = true; return undefined; }
      if (lead) {
        const a = lead, t = indexOf(second ? 'jis0212' : 'jis0208');
        lead = 0;
        second = false;
        if (a > 0xa0 && a < 0xff && b > 0xa0 && b < 0xff) { const c = t[(a - 0xa1) * 94 + b - 0xa1]; if (c) return c; }
        if (b < 0x80) again.push(b);
        return null;
      }
      if (b < 0x80) return b;
      if (b === 0x8e || b === 0x8f || (b > 0xa0 && b < 0xff)) { lead = b; return undefined; }
      return null;
    };
  },
  'ISO-2022-JP': () => {
    let state = 'ascii', out = 'ascii', lead = 0, said = false;
    return (b, again) => {
      switch (state) {
        case 'ascii': case 'roman': case 'katakana':
          if (b === END) return undefined;
          if (b === 0x1b) { state = 'escape'; return undefined; }
          if (state === 'katakana') { if (b > 0x20 && b < 0x60) { said = false; return 0xff61 - 0x21 + b; } }
          else if (b < 0x80 && b !== 0x0e && b !== 0x0f) { said = false; return state === 'roman' ? (b === 0x5c ? 0xa5 : b === 0x7e ? 0x203e : b) : b; }
          said = false;
          return null;
        case 'lead':
          if (b === END) return undefined;
          if (b === 0x1b) { state = 'escape'; return undefined; }
          said = false;
          if (b > 0x20 && b < 0x7f) { lead = b; state = 'trail'; return undefined; }
          return null;
        case 'trail':
          if (b === END) { state = 'lead'; return null; }
          if (b === 0x1b) { state = 'escape'; return null; }
          state = 'lead';
          if (b > 0x20 && b < 0x7f) return indexOf('jis0208')[(lead - 0x21) * 94 + b - 0x21] || null;
          return null;
        case 'escape':
          if (b === 0x24 || b === 0x28) { lead = b; state = 'escaping'; return undefined; }
          if (b !== END) again.push(b);
          said = false;
          state = out;
          return null;
        default: {
          const a = lead;
          lead = 0;
          const to = a === 0x28 ? { 0x42: 'ascii', 0x4a: 'roman', 0x49: 'katakana' }[b] : b === 0x40 || b === 0x42 ? 'lead' : undefined;
          if (to) {
            state = out = to;
            const twice = said;
            said = true;
            return twice ? null : undefined;
          }
          if (b !== END) again.push(b);
          again.push(a);
          said = false;
          state = out;
          return null;
        }
      }
    };
  },
};
// A decoder like a TextDecoder that keeps its byte order mark; nothing for an
// encoding that Node can be left to.
export const decoderFor = (name, fatal = false) => {
  const make = Object.hasOwn(DECODERS, name) ? DECODERS[name] : null;
  if (!make) return null;
  let step = make();
  return {
    decode(bytes, { stream = false } = {}) {
      const out = [], again = [];
      let part = '', i = 0;
      const n = bytes.length;
      for (;;) {
        const b = again.length ? again.pop() : i < n ? bytes[i++] : END;
        if (b === END && stream) break;
        const c = step(b, again);
        if (c === null) { if (fatal) { step = make(); throw new TypeError('bad'); } part += '�'; }
        else if (typeof c === 'string') part += c;
        else if (c !== undefined) part += String.fromCodePoint(c);
        if (b === END && !again.length) { step = make(); break; }
        if (part.length > 4096) { out.push(part); part = ''; }
      }
      return out.join('') + part;
    },
  };
};
