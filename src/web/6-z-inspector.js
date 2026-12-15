// Invoke a page's DevTools formatters only for requested previews.
// JSONML object tags carry actual remote handles, including their own
// optional preview. The body stays lazy until the client expands it.
function customPreviews(ids) {
  const formatters = G.devtoolsFormatters;
  if (!Array.isArray(formatters) || !formatters.length) return null;
  const active = new Set();
  const format = (id, value, config, depth) => {
    if (depth >= 20 || active.has(value) || value === null || typeof value !== 'object' && typeof value !== 'function') return null;
    for (const formatter of formatters) {
      try {
        active.add(value);
        const header = formatter.header(value, config);
        if (!Array.isArray(header) || !header.length) continue;
        const body = typeof formatter.hasBody === 'function' && formatter.hasBody(value, config);
        const render = (owner, node, level = 0) => {
          if (!Array.isArray(node)) return node;
          if (level >= 100) throw new TypeError('Formatter output is too deeply nested');
          if (node[0] === 'object' && node[1] && 'object' in node[1]) {
            const child = node[1].object;
            const remote = $.previewRemote(owner, child);
            const nested = format(owner, child, node[1].config, depth + 1);
            if (nested) remote.customPreview = nested;
            return ['object', remote];
          }
          return node.map(item => render(owner, item, level + 1));
        };
        // Each embedded header has another level of JSON escaping.
        const preview = {header:JSON.stringify(render(id,header))};
        if (preview.header.length > 1048576) return null;
        if (body) {
          const getter = () => {
            try { return render(preview.bodyGetterId,formatter.body(value, config)); } catch { return null; }
          };
          preview.bodyGetterId = $.previewRemote(id, getter).objectId;
        }
        return preview;
      } catch {
        // A broken formatter must not prevent inspection of the object.
      } finally { active.delete(value); }
    }
    return null;
  };
  return ids.map(id => format(id, $.inspectedValue(id), undefined, 0));
}

// Search snapshots and inverse edits keep JS wrappers alive only while
// the inspector session still needs them. Materialize numeric node IDs on
// retrieval, so discarding an unread search doesn't pin every result.
const domSearches = new Map(), domEdits = new Map();
function inspectSearch(query) {
  const hits = new Set();
  const tryQsa = root => { try { for (const n of root.querySelectorAll(query)) hits.add(n); } catch {} };
  tryQsa(document);
  if (query.startsWith('/') || query.startsWith('.//') || query.startsWith('(')) {
    try {
      const result = document.evaluate(query,document,null,7,null);
      for (let i=0;i<result.snapshotLength;i++) {
        const n = result.snapshotItem(i);
        if (n.nodeType === 2) hits.add(n.ownerElement);
        else hits.add(n);
      }
    } catch {}
  }
  const q = query.toLowerCase();
  const exact = q.length > 1 && q.startsWith('"') && q.endsWith('"');
  const start = q.startsWith('<'), end = q.endsWith('>');
  const needle = q.slice(start || exact ? 1 : 0,end || exact ? -1 : undefined);
  const stack = [document];
  while (stack.length) {
    const n = stack.pop(), k = $.kind(n);
    if (k === 1) {
      const tag = n.localName.toLowerCase();
      if (start || end) {
        if (start && end ? tag === needle : start ? tag.startsWith(needle) : tag.endsWith(needle)) hits.add(n);
      } else if (!exact && tag.includes(q)) hits.add(n);
      else {
        const attrs = $.attrs(n);
        for (let i=0;i<attrs.length;i+=4) {
          const value = attrs[i+3].toLowerCase();
          if (exact ? value === needle : attrs[i].toLowerCase().includes(q) || value.includes(q)) {
            hits.add(n);
            break;
          }
        }
      }
      const sh = $.shadow(n, false);
      if (sh) { tryQsa(sh); stack.push(sh); }
      if ($.name(n) === 'template' && $.ns(n) === 0) {
        const tc = $.content(n);
        if (tc) { tryQsa(tc); stack.push(tc); }
      }
    } else if ((k === 3 || k === 8) && n.data.toLowerCase().includes(q)) hits.add(n);
    if (k === 1 || k === 9 || k === 11) {
      const children = $.kids(n,false);
      for (let i=children.length-1;i>=0;i--) stack.push(children[i]);
    }
  }
  return [...hits];
}
function inspectorEdit({method,nodeId,name,value,targetNodeId,insertBeforeNodeId}) {
  const n = $.inspectedNode(nodeId,true);
  if (!n) throw Error('Could not find node with given id');
  if (method === 'setAttributeValue' || method === 'removeAttribute') {
    if ($.kind(n) !== 1 || typeof name !== 'string') throw Error('Expected element and attribute name');
    const before = n.getAttribute(name);
    const set = val => val === null ? n.removeAttribute(name) : n.setAttribute(name,val);
    const after = method === 'removeAttribute' ? null : value;
    return { undo:()=>set(before), redo:()=>set(after) };
  }
  if (method === 'setNodeValue') {
    if ($.kind(n) !== 3 && $.kind(n) !== 8) throw Error('Expected character data');
    const before = n.data;
    return { undo:()=>{ n.data = before; }, redo:()=>{ n.data = value; } };
  }
  const parent = $.parent(n), next = $.next(n);
  if (!parent || $.kind(parent) === 9) throw Error('Node is not editable');
  const undo = () => parent.insertBefore(n,next);
  if (method === 'removeNode') return { undo, redo:()=>parent.removeChild(n) };
  if (method === 'moveTo') {
    const target = $.inspectedNode(targetNodeId);
    const anchor = insertBeforeNodeId ? $.inspectedNode(insertBeforeNodeId,true) : null;
    if (!target || (insertBeforeNodeId && !anchor)) throw Error('Expected node to insert into');
    return { undo, redo:()=>target.insertBefore(n,anchor) };
  }
  throw Error('Unknown DOM edit');
}
function inspectDom(p) {
  const {action,id} = p;
  try {
    if (action === 'search') {
      const results = inspectSearch(p.query);
      if (results.length) domSearches.set(id,results);
      return {count:results.length};
    }
    if (action === 'results') {
      const matches = domSearches.get(id);
      if (!matches) throw Error('No search session with given id found');
      return {ids:matches.slice(p.from,p.to).map(n=>$.backendId(n))};
    }
    if (action === 'release') {
      for (const token of p.ids) { domSearches.delete(token); domEdits.delete(token); }
      return {};
    }
    if (action === 'edit') {
      const edit = inspectorEdit(p);
      edit.redo();
      domEdits.set(id,edit);
    } else {
      const edit = domEdits.get(id);
      if (!edit) throw Error('Edit is no longer available');
      if (action === 'undo') edit.undo();
      else edit.redo();
    }
    return {};
  } catch (e) { return {error:String(e.message || e)}; }
}
