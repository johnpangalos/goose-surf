// Visible cases for the r3-js tasks.
export default {
  'temporal-plain-math': {
    'dates add, subtract and compare': `
      const a = Temporal.PlainDate.from('2024-01-31');
      same(a.add({ months: 1 }).toString(), '2024-02-29');
      same(a.until('2024-03-31', { largestUnit: 'month' }).toString(), 'P2M');
      same(Temporal.PlainDate.compare(a, '2024-02-01'), -1);`,
    'getters and with': `
      const d = Temporal.PlainDate.from('2024-03-15');
      same([d.dayOfWeek, d.dayOfYear, d.inLeapYear], [5, 75, true]);
      same(d.with({ day: 1 }).toString(), '2024-03-01');`,
  },
  'temporal-time-duration': {
    'instants and times move': `
      same(Temporal.Instant.from('2024-01-01T00:00Z').add({ hours: 1 }).toString(), '2024-01-01T01:00:00Z');
      same(Temporal.PlainTime.from('23:00').add({ hours: 2 }).toString(), '01:00:00');`,
    'durations total and round': `
      same(Temporal.Duration.from('PT90M').total('hour'), 1.5);
      same(Temporal.Duration.from({ hours: 25 }).round({ largestUnit: 'day' }).toString(), 'P1DT1H');`,
  },
  'temporal-zoned': {
    'wall clock getters': `
      const z = Temporal.ZonedDateTime.from('2024-06-01T12:30[Europe/Paris]');
      same([z.year, z.month, z.day, z.hour, z.minute, z.offset], [2024, 6, 1, 12, 30, '+02:00']);`,
    'a day across the spring change has 23 hours': `
      const a = Temporal.ZonedDateTime.from('2024-03-09T12:00[America/New_York]');
      same(a.until(a.add({ days: 1 }), { largestUnit: 'hour' }).hours, 23);`,
  },
  'crypto-rsa-oaep': {
    'a generated key encrypts and decrypts': `
      const k = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, false, ['encrypt', 'decrypt']);
      const c = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, k.publicKey, new Uint8Array([1, 2, 3]));
      same(c.byteLength, 256);
      same([...new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, k.privateKey, c))], [1, 2, 3]);`,
  },
  'canvas-offscreen-worker': {
    'a worker draws into the element': `
      const el = html('<canvas width=20 height=20></canvas>'), off = el.transferControlToOffscreen();
      const w = new Worker(URL.createObjectURL(new Blob(["onmessage = e => { const x = e.data.getContext('2d'); x.fillStyle = 'red'; x.fillRect(0, 0, 20, 20); }"])));
      w.postMessage(off, [off]);
      same([off.width, el.width], [0, 20]);
      const x = document.createElement('canvas').getContext('2d');
      const shown = await until(() => { x.drawImage(el, 0, 0); const p = [...x.getImageData(5, 5, 1, 1).data]; return p[3] && p; });
      same(shown, [255, 0, 0, 255]);`,
  },
  'modulepreload-events': {
    'load fires for a module that exists': { serve: { '/m.js': ['text/javascript', 'export default 1;'] }, body: `
      const l = document.createElement('link'); l.rel = 'modulepreload'; l.href = '/m.js';
      let got = ''; l.onload = () => got = 'load'; l.onerror = () => got = 'error';
      document.head.append(l);
      same(await until(() => got), 'load');` },
    'the wrong bytes or destination are an error': { serve: { '/m.js': ['text/javascript', 'export default 1;'] }, body: `
      const load = set => new Promise(done => {
        const l = document.createElement('link'); l.rel = 'modulepreload'; l.href = '/m.js'; Object.assign(l, set);
        l.onload = () => done('load'); l.onerror = () => done('error');
        document.head.append(l);
      });
      same(await load({ integrity: 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' }), 'error');
      same(await load({ as: 'image' }), 'error');` },
  },
  'storage-quota': {
    'a value over the limit throws': `
      localStorage.clear();
      same(threw(() => localStorage.setItem('big', 'x'.repeat(6000000))), 'QuotaExceededError');
      same(localStorage.getItem('big'), null);`,
  },
};
