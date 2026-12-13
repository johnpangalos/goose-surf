// Canonical order, blocking and composition across successive starters.
T(() => {
  const text = 'Å\u0323a\u0301\u0308Å\u0301Å각\u1100\u1161\u11A8';
  return ['NFD', 'NFC', 'NFKD', 'NFKC'].map(form => [
    text.normalize(form), 'Ⅳﬃ㍿𝔸'.normalize(form)
  ]);
});
T(() => {
  const s = '\ud800A\u0301\udc00' + '\u0344\u031B\u0323'.repeat(32);
  return ['NFC','NFD'].map(form =>
    Array.from(s.normalize(form), cp => cp.codePointAt(0)));
});
T(() => {
  const calls = [];
  const receiver = { toString() { calls.push('string'); return 'Å'; } };
  const form = { toString() { calls.push('form'); return 'NFD'; } };
  const value = String.prototype.normalize.call(receiver, form);
  try { value.normalize('nfd'); } catch (e) { return [value, calls, e.name]; }
});
