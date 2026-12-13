// Compile the regular subset of flagless JS patterns to a state machine.
// A state runs at most once per input position, even for nested repeats.
// RegExp is used only to classify one code unit, never to match the URL.
function compile(source) {
  const invalid = () => { throw Error('Unsupported or invalid URL pattern'); };
  if (source.length > 500) throw Error('URL pattern exceeds 500 characters');
  // Parse in UTF-16 code units, as in JS without the Unicode flag.
  let at = 0;
  function escaped() {
    const start = at++;
    const code = source[at++];
    if (!code || /[1-9]/.test(code) || (code === '0' && /[0-9]/.test(source[at])) || code === 'k') invalid();
    if (code === 'u' || code === 'x') {
      const n = code === 'u' ? 4 : 2;
      if (source.slice(at,at+n).length !== n || /[^0-9a-f]/i.test(source.slice(at,at+n))) invalid();
      at += n;
    } else if (code === 'c') {
      if (at === source.length || !/[a-z]/i.test(source[at])) invalid();
      at++;
    }
    return source.slice(start,at);
  }
  function atom() {
    const first = source[at];
    if (first === '(') {
      at++;
      if (source[at] === '?') {
        if (source[at+1] !== ':') invalid();
        at += 2;
      }
      const nested = alternatives();
      if (source[at++] !== ')') invalid();
      return nested;
    }
    if (first === '^' || first === '$') { at++; return {anchor:first}; }
    if ('*+?'.includes(first) || (first === '{' && /^\{\d+(,\d*)?\}/.test(source.slice(at)))) invalid();
    let unit;
    if (first === '[') {
      const start = at++;
      while (at < source.length && source[at] !== ']') {
        if (source[at] === '\\') escaped();
        else at++;
      }
      if (source[at++] !== ']') invalid();
      unit = source.slice(start,at);
    } else if (first === '\\') {
      unit = escaped();
      if (unit === '\\b' || unit === '\\B') return {anchor:unit};
    } else {
      at++;
      if (first !== '.') return {char:first};
      unit = '.';
    }
    return {match:new RegExp(unit)};
  }
  function repeat(body) {
    const op = source[at];
    let min, max;
    if (op === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(at));
      if (!m) return body;
      min = Number(m[1]);
      max = m[2] === undefined ? min : m[3] === '' ? Infinity : Number(m[3]);
      if (min > 1000 || (m[3] && max > 1000) || min > max) invalid();
      at += m[0].length;
    } else if (op === '*' || op === '?' || op === '+') {
      min = op === '+' ? 1 : 0;
      max = op === '?' ? 1 : Infinity;
      at++;
    } else return body;
    if (body.anchor) invalid();
    if (source[at] === '?') at++;
    return {body,min,max};
  }
  function alternatives() {
    const choices = [];
    do {
      const seq = [];
      while (at < source.length && source[at] !== '|' && source[at] !== ')') seq.push(repeat(atom()));
      choices.push({seq});
      if (source[at] !== '|') break;
      at++;
    } while (true);
    return choices.length === 1 ? choices[0] : {choices};
  }
  const tree = alternatives();
  if (at !== source.length) invalid();
  // Compile backwards from the accept state. A fork has two epsilon
  // transitions. Cap repeated subexpressions before expanding them.
  const states = [null];
  let budget = 8192;
  function emit(node, next) {
    if (--budget < 0 || states.length > 8192) throw Error('URL pattern exceeds 8192 steps');
    if (node.seq) {
      for (let i=node.seq.length-1;i>=0;i--) next = emit(node.seq[i],next);
      return next;
    }
    if (node.choices) {
      let start = emit(node.choices[0],next);
      for (let i=1;i<node.choices.length;i++) {
        const alt = emit(node.choices[i],next);
        start = states.push({next:start,alt})-1;
      }
      return start;
    }
    if (node.body) {
      if (node.max === Infinity) {
        const loop = {next,alt:0};
        next = states.push(loop)-1;
        loop.alt = emit(node.body,next);
      } else {
        for (let i=node.min;i<node.max;i++) {
          const alt = emit(node.body,next);
          next = states.push({next,alt})-1;
        }
      }
      for (let i=0;i<node.min;i++) next = emit(node.body,next);
      return next;
    }
    return states.push({...node,next})-1;
  }
  const start = emit(tree,0);
  if (states.length > 8193) throw Error('URL pattern exceeds 8192 steps');
  const word = c => c !== undefined && /\w/.test(c);
  return text => {
    const seen = new Array(states.length);
    let queue = [], next = [];
    for (let i=0;i<=text.length;i++) {
      queue.push(start);
      while (queue.length) {
        const id = queue.pop();
        if (id === 0) return true;
        if (seen[id] === i+1) continue;
        seen[id] = i+1;
        const s = states[id];
        if (s.alt !== undefined) queue.push(s.next,s.alt);
        else if (s.anchor) {
          const ok = s.anchor === '^' ? i === 0 : s.anchor === '$' ? i === text.length :
            (word(text[i-1]) !== word(text[i])) === (s.anchor === '\\b');
          if (ok) queue.push(s.next);
        } else if (i < text.length && (s.match ? s.match.test(text[i]) : s.char === text[i])) next.push(s.next);
      }
      const swap = queue; queue = next; next = swap;
    }
    return false;
  };
}

export const requestFilter = options => {
  const list = key => {
    const input = options[key];
    if (input === undefined) return [];
    if (!Array.isArray(input) || !input.every(s=>typeof s === 'string')) throw Error(key+' expects an array of strings');
    return input;
  };
  const patterns = key => {
    const sources = list(key);
    if (sources.length > 32) throw Error(key+' exceeds 32 patterns');
    return sources.map(compile);
  };
  const types = key => new Set(list(key).map(value=>value.toLowerCase()));
  const allow = patterns('allowRequestPattern'), deny = patterns('rejectRequestPattern');
  const allowed = types('allowResourceTypes'), denied = types('rejectResourceTypes');
  if (!(allow.length || deny.length || allowed.size || denied.size)) return null;
  return (url, kind) => {
    const type = kind.toLowerCase();
    return denied.has(type) || (allowed.size > 0 && !allowed.has(type)) ||
      deny.some(matches=>matches(url)) || (allow.length > 0 && !allow.some(matches=>matches(url)));
  };
};
