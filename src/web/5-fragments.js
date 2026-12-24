// The session history retains the navigation URL. A directive after the
// fragment delimiter is consumed by the browser before scripts see the URL.
const fragmentURL = url => {
  const hash = url.indexOf('#');
  if (hash < 0) return url;
  const cut = url.indexOf(':~:', hash);
  return cut < 0 ? url : url.slice(0, cut === hash + 1 ? hash : cut);
};
{
  class FragmentDirective { constructor() { throw new TypeError('Illegal constructor'); } }
  tag(FragmentDirective, 'FragmentDirective');
  const data = $.symbol('fragment directive');
  getters(Document.prototype, {
    fragmentDirective() {
      if ($.kind(this) !== 9) throw new TypeError('Illegal invocation');
      return this[data] || hide(this, data, Object.create(FragmentDirective.prototype));
    }
  });

  // Decode after splitting on the grammar's separators. A literal comma,
  // ampersand or hyphen in a text string must be percent encoded.
  const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const directive = value => {
    if (!value.startsWith('text=')) return null;
    const tokens = value.slice(5).split(',');
    if (tokens.length > 4) return null;
    let prefix, suffix;
    if (tokens[0].endsWith('-')) prefix = tokens.shift().slice(0, -1);
    if (tokens.length && tokens[tokens.length - 1].startsWith('-')) suffix = tokens.pop().slice(1);
    if (!tokens.length || tokens.length > 2) return null;
    try {
      return [prefix, tokens[0], tokens[1], suffix].map(token => {
        if (token === undefined) return '';
        if (!token || token.includes('-')) throw 0;
        const text = fold(decodeURIComponent(token)).trim().replace(/\s+/g, ' ');
        if (!text) throw 0;
        return text;
      });
    } catch { return null; }
  };

  // Search a block at a time. Avoid constructing a segment object for
  // every word in the document. Only matched blocks need a reverse map
  // from normalized text to the original UTF-16 offsets.
  const searchable = run => {
    const pieces = [], blocks = [];
    let pos = 0, prev = 0;
    for (const cut of run.breaks) {
      if (cut <= prev) continue;
      const raw = run.text.slice(prev, cut);
      const text = fold(raw).trim().replace(/\s{2,}|[^\S ]/g, ' ');
      if (text) {
        pieces.push(text);
        blocks.push({at:pos, start:prev, raw, direct:text.length === raw.length && !/[^\x00-\x7f]/.test(raw)});
        pos += text.length + 1;
      }
      prev = cut;
    }
    const value = pieces.join('\n');
    const space = at => value[at] === ' ' || value[at] === '\n';
    let words;
    const boundary = at => {
      if (at === 0 || at === value.length || space(at) || space(at - 1)) return true;
      if (/^[a-z0-9_]{2}$/.test(value.slice(at - 1, at + 1))) return false;
      // Use the locale word breaker for punctuation and scripts where
      // adjacent characters can belong to separate words.
      let l = at, r = at;
      while (l && !space(l - 1)) --l;
      while (r < value.length && !space(r)) ++r;
      words ||= new SegmenterForText('en', {granularity:'word'});
      for (const part of segmentsForText(words, value.slice(l, r))) {
        if (part.index >= at - l) return part.index === at - l;
      }
      return false;
    };
    const position = (at, after) => {
      let i = blocks.length - 1;
      while (i > 0 && blocks[i].at > at) --i;
      const block = blocks[i];
      const index = at - block.at;
      if (block.direct) return block.start + index + (after ? 1 : 0);
      if (!block.map) {
        const offsets = [], ends = [];
        let cursor = block.start, gap = false;
        for (const cp of block.raw) {
          const start = cursor;
          cursor += cp.length;
          if (/\s/.test(cp)) { gap = true; continue; }
          const part = cp.charCodeAt(0) < 128 ? cp : fold(cp);
          if (!part) {
            if (ends.length) ends[ends.length - 1] = cursor;
            continue;
          }
          if (gap && offsets.length) { offsets.push(start); ends.push(start); }
          gap = false;
          for (let j = 0; j < part.length; j++) { offsets.push(start); ends.push(cursor); }
        }
        block.map = {offsets, ends};
      }
      return after ? block.map.ends[index] : block.map.offsets[index];
    };
    return {value, space, boundary, position};
  };
  const find = (run, index, [prefix, start, end, suffix]) => {
    const {value, space, boundary, position} = index;
    const near = (at, term, before) => {
      if (!term) return true;
      if (space(before ? at - 1 : at)) at += before ? -1 : 1;
      if (before) at -= term.length;
      return at >= 0 && value.startsWith(term, at) && boundary(before ? at : at + term.length);
    };
    let a = -1;
    while ((a = value.indexOf(start, a + 1)) >= 0) {
      if (prefix ? !near(a, prefix, true) : !boundary(a)) continue;
      let b = a + start.length;
      if (end) {
        if (!boundary(b)) continue;
        let at = b;
        while ((at = value.indexOf(end, at)) >= 0) {
          b = at + end.length;
          if (boundary(at) && (suffix ? near(b, suffix, false) : boundary(b))) break;
          ++at;
        }
        if (at < 0) break;
      } else if (suffix ? !near(b, suffix, false) : !boundary(b)) continue;
      const lo = runPoint(run, position(a, false), false);
      const hi = runPoint(run, position(b - 1, true), true);
      if (lo && hi) return newRange(lo[0], lo[1], hi[0], hi[1]);
    }
    return null;
  };
  K.matchFragments = href => {
    const hash = href.indexOf('#');
    const cut = hash < 0 ? -1 : href.indexOf(':~:', hash);
    if (cut < 0) return [];
    const terms = href.slice(cut + 3).split('&').map(directive).filter(Boolean);
    if (!terms.length) return [];
    const run = textRun(document, 'found');
    const index = searchable(run);
    return terms.map(term => find(run, index, term)).filter(Boolean);
  };
  // HTML's ancestor revealing: closed details open and what is hidden until
  // it is found shows. Collect them first, innermost first. Stop once a
  // listener has changed one of those still to come. Only the first summary is
  // visible in a closed details.
  const revealAncestors = target => {
    const hidden = [];
    for (let child = null, p = target; p; child = p, p = flatUp(child)) {
      if (!isHTML(p)) continue;
      if (child && $.name(p) === 'details' && !opened(p) &&
          !(isHTML(child) && $.name(child) === 'summary' && $.kids(p, true).find(c => isHTML(c) && $.name(c) === 'summary') === child)) hidden.push([p, false]);
      if (isUntilFound(p)) hidden.push([p, true]);
    }
    const heard = hearing('beforematch');
    for (const [n, untilFound] of hidden) {
      if (untilFound) {
        // Already showing is fine. Hidden in another way is not.
        const shows = () => $.attr(n, 'hidden') === null;
        if (shows()) continue;
        if (!isUntilFound(n)) return;
        if (heard(n)) { fire(n, new Event('beforematch', { bubbles: true })); heard.reset(); }
        if (!$.connected(n)) return;
        if (shows()) continue;
        if (!isUntilFound(n)) return;
        n.removeAttribute('hidden');
      } else {
        if (opened(n)) return;
        setStringAttribute(n, 'open', '');
      }
    }
  };
  K.revealFragment = ({n, id, range}, force) => {
    if (range) {
      const {sc, so, ec, eo} = range[R];
      const start = $.parent(sc);
      revealAncestors(start);
      // Center the first indicated line, even in a multi-block range.
      K.reveal(start, {block:'center'}, () => {
        const rect = $.rangeRect(sc, so, sc === ec ? eo : nodeLen(sc))[0];
        if (!rect) return $.rect(start);
        // Center a one-pixel marker at the start of the line.
        return [rect[0], rect[1], rect[2], 1];
      });
    } else if (n) {
      revealAncestors(n);
      K.reveal(n, {block:'start'});
    } else if (force || !id || /^top$/i.test(id)) K.scroll(document, 0, 0);
  };
}
