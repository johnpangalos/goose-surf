// A document-local snapshot for CDP. Use the same backend ids as DOM.resolveNode.
// Rebuild on demand so script changes to text, labels and form state are visible.
const readAccessibility = ({method, frameId, base, offset, target, depth, role, accessibleName, fetchRelatives, rootOnly}) => {
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const attr = (n, k) => $.attr(n, k);
  const hidden = n => attr(n, 'aria-hidden') === 'true' || attr(n, 'inert') !== null ||
    $.style(n, 'display') === 'none' || $.style(n, 'visibility') === 'hidden';
  const children = n => {
    if ($.kind(n) === 1) {
      if (isPermissionTag($.name(n)) && $.ns(n) === 0) return [];
      const shadow = $.shadow(n, false);
      if (shadow) return $.kids(shadow, false);
      if ($.name(n) === 'slot') return n.assignedNodes({flatten:true});
    }
    return $.kids(n, false);
  };
  const generated = (n, pseudo) => {
    const content = $.style(n, 'content', pseudo);
    if (!content || $.style(n, 'display', pseudo) === 'none') return '';
    const literal = /^(["'])(.*)\1$/.exec(content);
    return literal ? literal[2].replace(/\\(["'\\])/g, '$1') : '';
  };
  const text = (n, referenced = false) => {
    if ($.kind(n) === 3) return $.data(n);
    if ($.kind(n) !== 1 || (!referenced && hidden(n))) return '';
    return attr(n, 'aria-label') || attr(n, 'alt') ||
      generated(n, 'before') + children(n).map(c => text(c, referenced)).join(' ') + generated(n, 'after');
  };
  const refs = (n, key) => {
    const targets = ariaTargets(n, key);
    return targets ? clean(targets.map(e => text(e, true)).join(' ')) : '';
  };
  const tags = {html:'none', body:'none', main:'main', nav:'navigation', aside:'complementary',
    header:'banner', footer:'contentinfo', article:'article', button:'button', textarea:'textbox',
    ul:'list', ol:'list', li:'listitem', img:'image', label:'LabelText', p:'paragraph', iframe:'Iframe',
    table:'table', tr:'row', td:'cell', th:'columnheader', option:'option', progress:'progressbar',
    dialog:'dialog', summary:'button', fieldset:'group', hr:'separator', br:'LineBreak', search:'search'};
  const svgTitle = n => children(n).find(e => $.kind(e) === 1 && $.name(e) === 'title');
  const roleOf = (n, tag) => {
    const explicit = clean(attr(n, 'role')).split(' ')[0];
    if (explicit) return explicit === 'presentation' ? 'none' : explicit;
    const own = ownRole(n, tag);
    // A focus group gives its element and its items a role if they have none.
    if (own === 'generic') { const made = groupMade(n); if (made && made !== NO_GROUP) return made.role; }
    if (own === 'generic' && $.attr(n, 'popover') !== null && popMode(n)) return 'group';
    if ((own === 'generic' || tag === 'button') && focusable(n)) {
      const g = groupOf(n);
      if (g) return groupMade(g).itemRole || own;
    }
    return own;
  };
  const ownRole = (n, tag) => {
    if (isPermissionTag(tag) && $.ns(n) === 0) return 'button';
    if (tag === 'td') {
      for (let p = n.parentElement; p; p = p.parentElement) {
        const role = attr(p, 'role');
        if (role === 'grid' || role === 'treegrid') return 'gridcell';
        if ($.name(p) === 'table' || role === 'table') break;
      }
    }
    if ((tag === 'section' || tag === 'form') &&
        (clean(attr(n, 'aria-label')) || refs(n, 'aria-labelledby') || clean(attr(n, 'title'))))
      return tag === 'section' ? 'region' : 'form';
    if (tag === 'g' && svgTitle(n)) return 'group';
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'a' && attr(n, 'href') !== null) return 'link';
    if (tag === 'select') return n.multiple || n.size > 1 ? 'listbox' : 'combobox';
    if (tag === 'img' && attr(n, 'alt') === '' && !attr(n, 'aria-label')) return 'none';
    if (tag === 'input') {
      const type = n.type;
      if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
      if (type === 'checkbox' || type === 'radio') return type;
      if (type === 'range') return 'slider';
      if (type === 'number') return 'spinbutton';
      if (type === 'search') return 'searchbox';
      return 'textbox';
    }
    return Object.prototype.hasOwnProperty.call(tags, tag) ? tags[tag] : 'generic';
  };
  const nameOf = (n, tag, role) => {
    const label = refs(n, 'aria-labelledby') || clean(attr(n, 'aria-label'));
    if (label) return label;
    if (isPermissionTag(tag) && $.ns(n) === 0)
      return tag === 'geolocation' ? 'Use location' : tag === 'usermedia' ? 'Use microphone and camera' : 'Install';
    if (tag === 'g' || tag === 'svg') {
      const title = svgTitle(n);
      if (title) return clean(text(title, true));
    }
    const labels = labelsOf(n);
    if (labels?.length) return clean([...labels].map(e => text(e)).join(' '));
    if (tag === 'img' || tag === 'input' && n.type === 'image') return attr(n, 'alt') || '';
    if (tag === 'input' && role === 'button') return n.value;
    if (/^(button|link|heading|checkbox|radio|option|tab|menuitem|switch|cell|gridcell|columnheader|rowheader)$/.test(role)) {
      const content = clean(text(n));
      if (content) return content;
    }
    return attr(n, 'title') || attr(n, 'placeholder') || '';
  };
  const value = (type, value) => ({type, value});
  const describe = (n, tag, role, node) => {
    const prop = (name, type, v) => node.properties.push({name, value:value(type, v)});
    const description = refs(n, 'aria-describedby') || attr(n, 'aria-description');
    if (description) node.description = value('computedString', description);
    if (n.disabled || attr(n, 'aria-disabled') === 'true') prop('disabled', 'boolean', true);
    else if (focusable(n)) prop('focusable', 'boolean', true);
    if (n === $.focus()) prop('focused', 'boolean', true);
    if (role === 'heading') prop('level', 'integer', +attr(n, 'aria-level') || +tag[1] || 2);
    if (/^(checkbox|radio|switch|menuitemcheckbox|menuitemradio)$/.test(role))
      prop('checked', 'tristate', n.indeterminate ? 'mixed' : attr(n, 'aria-checked') || String(!!n.checked));
    if (role === 'option') prop('selected', 'boolean', !!n.selected || attr(n, 'aria-selected') === 'true');
    if (attr(n, 'aria-expanded') !== null) prop('expanded', 'booleanOrUndefined', attr(n, 'aria-expanded') === 'true');
    if (/^(textbox|searchbox|combobox|slider|spinbutton)$/.test(role)) {
      const v = attr(n, 'aria-valuetext') ?? attr(n, 'aria-valuenow') ?? n.value ?? '';
      node.value = value('string', n.type === 'password' ? '•'.repeat(v.length) : String(v));
      prop('readonly', 'boolean', !!n.readOnly || attr(n, 'aria-readonly') === 'true');
      prop('required', 'boolean', !!n.required || attr(n, 'aria-required') === 'true');
      if (role === 'textbox') prop('multiline', 'boolean', tag === 'textarea' || attr(n, 'aria-multiline') === 'true');
    }
  };
  const index = new Map(), queue = [[document, null]];
  for (let i = 0; i < queue.length; ++i) {
    const [n, parent] = queue[i], kind = $.kind(n);
    if (kind !== 9 && kind !== 3 && kind !== 1) continue;
    if (kind === 3 && !clean($.data(n))) continue;
    const tag = kind === 1 ? $.name(n) : '';
    if (kind === 1 && (hidden(n) || ['head','script','style','template'].includes(tag))) continue;
    if (parent && rootOnly) {
      parent.childIds.push(base + '.' + ($.backendId(n) + offset));
      continue;
    }
    const r = kind === 9 ? 'RootWebArea' : kind === 3 ? 'StaticText' : roleOf(n, tag);
    const id = $.backendId(n) + offset;
    const node = {nodeId: base + '.' + id, backendDOMNodeId:id, ignored:r === 'none',
      role:value(kind === 1 ? 'role' : 'internalRole', r), childIds:[], properties:[]};
    if (parent) { node.parentId = parent.nodeId; parent.childIds.push(node.nodeId); }
    else node.frameId = frameId;
    if (!node.ignored) {
      const name = kind === 9 ? document.title : kind === 3 ? $.data(n) : nameOf(n, tag, r);
      node.name = value('computedString', name);
      if (kind === 1) describe(n, tag, r, node);
    }
    index.set(node.nodeId, node);
    if (kind !== 3) for (const child of children(n)) queue.push([child, node]);
  }
  const root = index.get(base + '.' + ($.backendId(document) + offset));
  if (method === 'updates') return index;
  if (method === 'getRootAXNode') return {node:root};
  const first = target ? index.get(target) : root;
  // A DOM handle can still resolve after its node leaves the accessible tree.
  if (!first && method === 'getPartialAXTree' && target) {
    return {nodes:[{nodeId:target, backendDOMNodeId:Number(target.split('.')[1]),
      ignored:true, role:value('role','none'), childIds:[], properties:[]}]};
  }
  if (!first) return {nodes:[]};
  const nodes = [];
  if (method === 'getAXNodeAndAncestors' || method === 'getPartialAXTree') {
    nodes.push(first);
    if (method === 'getPartialAXTree') {
      if (!fetchRelatives) return {nodes};
      for (const id of first.childIds) nodes.push(index.get(id));
    }
    for (let p = index.get(first.parentId); p; p = index.get(p.parentId)) nodes.push(p);
  } else {
    const todo = [[first, 0]];
    for (let i = 0; i < todo.length; ++i) {
      const [node, level] = todo[i];
      if (method === 'queryAXTree') {
        if ((role === undefined || node.role.value === role) &&
            (accessibleName === undefined || node.name?.value === accessibleName)) nodes.push(node);
      } else if (method !== 'getChildAXNodes' || i) nodes.push(node);
      if (level >= depth && !node.ignored) continue;
      for (const id of node.childIds) todo.push([index.get(id), level + (node.ignored ? 0 : 1)]);
    }
  }
  return {nodes};
};

// Keep serialized values for inspected nodes only. Snapshot queries do
// not subscribe the entire tree. One rebuild serves all clients that have
// expanded nodes in this document, and only while the document changes.
let axClients, axFrame, axVersion;
const updateAX = version => {
  if (version === axVersion) return;
  axVersion = version;
  let rootOnly = true;
  for (const seen of axClients.values()) {
    if (seen.size > 1 || !seen.has(axFrame.root)) { rootOnly = false; break; }
  }
  const current = readAccessibility({...axFrame, method:'updates', rootOnly});
  for (const [session, seen] of axClients) {
    const nodes = [];
    for (const [id, snapshot] of seen) {
      const node = current.get(id);
      if (!node) { seen.delete(id); continue; }
      const next = JSON.stringify(node);
      if (next !== snapshot) { seen.set(id, next); nodes.push(node); }
    }
    if (nodes.length) $.post('axNodes', JSON.stringify({session, base:axFrame.base, nodes}));
  }
};
forHost.accessibility = args => {
  const {method, frameId, base, offset, watch} = args;
  const result = readAccessibility({...args, rootOnly:method === 'getRootAXNode'});
  if (watch?.length) {
    if (!axClients) {
      axClients = new Map();
      axFrame = {frameId,base,offset,root:base + '.' + ($.backendId(document) + offset)};
      axVersion = $.renderVersion();
      K.updateAX = updateAX;
    }
    for (const session of watch) {
      let seen = axClients.get(session);
      if (!seen) axClients.set(session, seen = new Map());
      for (const node of result.nodes || [result.node]) seen.set(node.nodeId, JSON.stringify(node));
    }
  }
  return result;
};
forHost.releaseAX = session => {
  if (axClients?.delete(session) && axClients.size === 0)
    axClients = axFrame = K.updateAX = null;
};
hide(Document.prototype, K.ARIA_NOTIFY_IN, (target, announcement, priority) => {
  if (K.left) return;
  if ($.kind(target) === 1 && !$.connected(target)) return;
  if ($.kind(target) === 9 && (target !== document || docInfo(target))) return;
  $.post('ariaNotify', JSON.stringify({ backendId: $.backendId(target), announcement, priority }));
});
