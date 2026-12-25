// These controls use the same engines and loopback site as playwright-features.
import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

async function checkElementCreation(page) {
  const result = await page.evaluate(() => {
    const {createElement, createElementNS} = Document.prototype;
    const typeError = fn => {
      try { fn(); return false; } catch (e) { return e instanceof TypeError; }
    };
    const create = (...options) => {
      const html = document.createElement('DIV', ...options);
      const item = document.createElementNS('urn:test', 'p:item', ...options);
      return [html.localName, item.namespaceURI, item.prefix, item.localName];
    };
    return {
      methods: [createElement.name, createElement.length, createElementNS.name, createElementNS.length],
      missing: [typeError(() => document.createElement()), typeError(() => document.createElementNS(null))],
      elements: [create(), create(undefined), create({})],
    };
  });
  assert.deepEqual(result, {
    methods: ['createElement', 1, 'createElementNS', 2],
    missing: [true, true],
    elements: Array(3).fill(['div', 'urn:test', 'p', 'item']),
  });
}

async function checkChildren(page) {
  const results = await page.evaluate(() => {
    const parents = [new Document(), document.createDocumentFragment(), document.createElement('section')];
    const lists = parents.map(parent => parent.children);
    return [Document, DocumentFragment, Element].map((C, i) => {
      const parent = parents[i], doc = parent.ownerDocument || parent;
      const get = Object.getOwnPropertyDescriptor(C.prototype, 'children').get;
      const list = lists[i];
      parent.appendChild(doc.createComment('ignored'));
      const child = parent.appendChild(doc.createElement('item'));
      const added = list.length === 1 && list[0] === child && list === get.call(parent);
      parent.removeChild(child);
      const errors = [C.prototype, {}, ...parents.filter(p => p !== parent)].map(receiver => {
        try { get.call(receiver); return false; } catch (e) { return e instanceof TypeError; }
      });
      return {errors, added, removed:list.length === 0 && list === parent.children};
    });
  });
  assert.deepEqual(results, Array(3).fill({errors:[true,true,true,true], added:true, removed:true}));
}

async function checkMoveBefore(page) {
  const results = await page.evaluate(() => {
    const xml = document.implementation.createDocument(null, '', null);
    const parents = [new Document(), xml, document.createDocumentFragment(), xml.createElementNS(null, 'test')];
    const typeError = fn => {
      try { fn(); return false; } catch (e) { return e instanceof TypeError; }
    };
    return parents.map(parent => {
      // Documents can hold multiple comments, but only one root element.
      const child = name => parent.nodeType === 9 ? parent.createComment(name) : parent.ownerDocument.createElement(name);
      const a = parent.appendChild(child('a')), b = parent.appendChild(child('b'));
      const ordered = (first, last) => parent.firstChild === first && parent.lastChild === last && first.nextSibling === last;
      const empty = typeError(() => parent.moveBefore());
      const detached = typeError(() => parent.moveBefore(document.createTextNode('abc')));
      const missing = typeError(() => parent.moveBefore(a)) && ordered(a,b);
      const end = parent.moveBefore(a, null) === undefined && ordered(b,a);
      const before = parent.moveBefore(a, b) === undefined && ordered(a,b);
      return {arity:parent.moveBefore.length, empty, detached, missing, end, before};
    });
  });
  assert.deepEqual(results, Array(4).fill({arity:2, empty:true, detached:true, missing:true, end:true, before:true}));
}

async function checkTokenLists(page) {
  const result = await page.evaluate(() => {
    const el = frames[0].document.createElement('span'), list = el.classList;
    const {toggle, toString} = DOMTokenList.prototype;
    const {get, set} = Object.getOwnPropertyDescriptor(DOMTokenList.prototype, 'value');
    let conversions = 0;
    const token = {toString() { conversions++; return 'active'; }};
    const error = fn => { try { fn(); } catch (e) { return e.name; } };
    const errors = [
      error(() => toString.call({})), error(() => toString.call(null)),
      error(() => get.call(Object.create(list))), error(() => set.call({}, token)),
      error(() => toggle.call({}, token)), error(() => toggle.call(list)),
      error(() => toggle.call(list, '')), error(() => toggle.call(list, 'two words')),
    ];
    const empty = [toString.call(list), el.hasAttribute('class'), conversions];
    list.value = ' foo bar foo ';
    const assigned = [el.className, list.value, list.length];
    set.call(list, '  active active  ');
    const literal = [get.call(list), toString.call(list), list.length];
    const forced = [toggle.call(list, token, true), toggle.call(list, 'other', false), el.className];
    const changes = [toggle.call(list, 'active'), toggle.call(list, 'active', false),
                     toggle.call(list, 'active', true), toggle.call(list, 'active', undefined)];
    return {arity:toggle.length, errors, empty, assigned, literal, forced, changes, conversions,
            final:[list === el.classList, get.call(list), list.length, el.hasAttribute('class')]};
  });
  console.log('token lists', JSON.stringify(result));
  const raw = '  active active  ';
  assert.deepEqual(result, {
    arity:1, errors:[...Array(6).fill('TypeError'), 'SyntaxError', 'InvalidCharacterError'],
    empty:['',false,0], assigned:[' foo bar foo ',' foo bar foo ',2],
    literal:[raw,raw,1], forced:[true,false,raw],
    changes:[false,false,true,false], conversions:1, final:[true,'',0,true],
  });

  await page.setViewportSize({width:64, height:40});
  await page.setContent(`<!doctype html><style>
    body{margin:0;background:white} #card{width:48px;height:24px;background:red} #card.active{background:green}
  </style><div id="card"></div><span class="  active active  "></span>`);
  const copied = await page.evaluate(() => {
    const source = document.querySelector('span'), card = document.getElementById('card');
    let reads = 0;
    Object.defineProperty(source.classList, 'value', {get() { reads++; return 'paused'; }});
    card.className = String(source.classList);
    return [card.className, reads];
  });
  const rgb = colors(await page.screenshot(),64,40);
  const pixel = (x,y) => rgb.toString('hex',3*(64*y+x),3*(64*y+x+1));
  assert.deepEqual(copied, [raw,0]);
  assert.deepEqual([pixel(0,0),pixel(47,23),pixel(48,23),pixel(47,24)],
                   ['008000','008000','ffffff','ffffff']);
}

// Split writes, frames that are written instead of loaded, and scripts that
// a page adds itself.
async function writtenPages(page) {
  await page.setContent('<!doctype html><body></body>');
  const result = await page.evaluate(async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const doc = frame.contentDocument, loads = [];
    doc.open();
    for (const part of ['<!doctype html><html><p>a\r','\nb</p><b>on','e<p>two</b>','<table> <tr><td>x']) doc.write(part);
    const loaded = new Promise(resolve => { frame.contentWindow.onload = () => { loads.push('window'); resolve(); }; });
    doc.close();
    await loaded;
    const order = window.order = [];
    const scripts = ['one','two','three'].map(name => {
      const script = document.createElement('script');
      const forced = script.async;
      script.async = false;
      script.src = 'data:text/javascript,order.push("' + name + '")' + (name === 'one' ? '%2F%2F'.padEnd(200000,'x') : '');
      const done = new Promise(resolve => { script.onload = script.onerror = resolve; });
      document.head.append(script);
      return [forced,script.async,done];
    });
    // A module that cannot be fetched still gives its turn to the next script.
    const bad = document.createElement('script'), last = document.createElement('script');
    bad.type = 'module';
    bad.async = last.async = false;
    bad.src = 'http://[bad';
    last.src = 'data:text/javascript,order.push("last")';
    bad.onerror = () => order.push('bad');
    const ran = new Promise(resolve => { last.onload = resolve; });
    document.head.append(bad);
    document.head.append(last);
    await Promise.all([...scripts.map(s => s[2]),ran]);
    const controls = document.createElement('form');
    controls.innerHTML = ['text','hidden','range','color','submit','checkbox'].map(t => '<input required type=' + t + '>').join('') + '<select required></select>';
    const picker = attrs => {
      const input = Object.assign(document.createElement('input'),attrs);
      try { input.showPicker(); return 'shown'; } catch (e) { return e.name; }
    };
    const list = attrs => {
      const select = Object.assign(document.createElement('select'),attrs);
      try { select.showPicker(); return 'shown'; } catch (e) { return e.name; }
    };
    return {html: doc.body.innerHTML,loads,order,asyncs: scripts.map(s => s.slice(0,2)),
      required: Array.from(controls.querySelectorAll(':required'),n => n.type),
      optional: Array.from(controls.querySelectorAll(':optional'),n => n.type),
      pickers: [picker({type: 'date',disabled: true}),picker({type: 'date',readOnly: true}),list({disabled: true}),list({})]};
  });
  console.log('written pages',JSON.stringify(result));
  assert.deepEqual(result,{
    html: '<p>a\nb</p><b>one</b><p><b>two</b></p><table> <tbody><tr><td>x</td></tr></tbody></table>',
    loads: ['window'],
    order: ['one','two','three','bad','last'],
    asyncs: Array(3).fill([true,false]),
    required: ['text','checkbox','select-one'],
    optional: ['hidden','range','color','submit'],
    pickers: ['InvalidStateError','InvalidStateError','InvalidStateError','NotSupportedError'],
  });
}

export function domAcceptance(base) {
  return {
    writtenPages: ({page}) => writtenPages(page),
    // Methods called on something they aren't for throw, and the page lives on.
    async wrongReceivers({page}) {
      const thrown = await page.evaluate(() => {
        const pi = ProcessingInstruction.prototype, value = Object.getOwnPropertyDescriptor(Attr.prototype, 'value').set;
        const div = document.body.appendChild(document.createElement('div'));
        const kind = fn => { try { fn(); return 'none'; } catch (e) { return e.name; } };
        return [{}, null, pi, div, document.createTextNode('a'), document].map(it => [
          ...['getAttribute', 'hasAttribute', 'hasAttributes', 'getAttributeNames', 'removeAttribute'].map(name => kind(() => pi[name].call(it, 'a'))),
          kind(() => pi.setAttribute.call(it, 'a', 'b')), kind(() => value.call(it, 'a')),
        ]);
      });
      assert.deepEqual(thrown, Array(6).fill(Array(7).fill('TypeError')));
      assert.equal(await page.evaluate(() => document.body.lastChild.localName), 'div');
    },
    // Every way to look something up by its id, against a walk over the tree.
    async idLookups({page}) {
      await page.setContent('<!doctype html><body><section></section></body>');
      const wrong = await page.evaluate(() => {
        const section = document.querySelector('section'), wrong = [];
        const loose = document.createElement('div');
        const walk = root => { const all = []; (function go(n) { for (const c of n.children) { all.push(c); go(c); } })(root); return all; };
        const above = (e, id) => { for (e = e.parentElement; e; e = e.parentElement) if (e.id === id) return true; return false; };
        const check = step => {
          for (const root of [document, section, loose, host.shadowRoot]) for (const id of ['a', 'b', 'c', 'none']) {
            const all = walk(root), found = all.filter(e => e.id === id), below = all.filter(e => e.localName === 'i' && above(e, id));
            const same = (kind, got, want) => { if (got.length !== want.length || got.some((e, i) => e !== want[i])) wrong.push([step, root.nodeName, id, kind]); };
            same('all', [...root.querySelectorAll('#' + id)], found);
            same('first', [root.querySelector('#' + id)], [found[0] ?? null]);
            same('below', [...root.querySelectorAll('#' + id + ' i')], below);
            if (root.getElementById) same('getElementById', [root.getElementById(id)], [found[0] ?? null]);
          }
        };
        const host = document.body.appendChild(document.createElement('p'));
        host.attachShadow({mode: 'open'}).innerHTML = '<b id=a><i></i></b>';
        check('shadow root');
        section.innerHTML = '<b id=a><i id=b></i></b><u id=c></u>'; check('innerHTML');
        section.append(section.firstChild.cloneNode(true)); check('clone');
        section.firstChild.remove(); check('remove');
        section.lastChild.id = 'b'; check('id');
        section.firstChild.removeAttribute('id'); check('removeAttribute');
        const attr = document.createAttribute('id'); attr.value = 'c'; section.firstChild.setAttributeNode(attr); check('setAttributeNode');
        loose.append(section.lastChild); check('move out');
        section.prepend(loose.firstChild); check('move in');
        for (let i = 0; i < 40; i++) section.innerHTML = '<b id=a><i id=b></i></b>';
        check('many');
        section.innerHTML = '<b id=a></b>'.repeat(30) + '<b id=c><i></i></b>'; check('many alike');
        // A form owner is found by its id.
        section.innerHTML = '<form id=f></form><input form=f required>';
        const invalid = () => section.firstChild.matches(':invalid');
        const forms = [invalid()];
        section.firstChild.id = 'g'; forms.push(invalid());
        section.firstChild.id = 'f'; forms.push(invalid());
        section.insertAdjacentHTML('afterbegin', '<b id=f></b>'); forms.push(section.children[1].matches(':invalid'));
        if (forms.join() !== 'true,false,true,false') wrong.push(forms);
        return wrong;
      });
      assert.deepEqual(wrong, []);
    },
    async collapsedRanges({page}) {
      const positions = await page.evaluate(() => {
        const root = document.createElement('main');
        root.innerHTML = '<i></i><b>text</b><u></u>';
        const child = root.children[1];
        const a = new Range();
        a.selectNodeContents(child.firstChild);
        const b = a.cloneRange(), c = a.cloneRange(), d = a.cloneRange();
        Object.freeze(a);
        child.remove();
        root.prepend(document.createElement('br'));
        const snapshot = () => [a,b,c,d].map(r => [
          r.startContainer === root && r.startOffset, r.endContainer === root && r.endOffset,
        ]);
        const before = snapshot();
        b.setStart(root, 1);
        c.selectNode(root.lastChild);
        d.insertNode(document.createElement('hr'));
        root.firstChild.remove();
        return [before, snapshot()];
      });
      assert.deepEqual(positions, [
        [[2,2],[2,2],[2,2],[2,2]],
        [[1,1],[0,1],[1,3],[1,2]],
      ]);
    },
    async detachedObservations({page}) {
      const events = await page.evaluate(async () => {
        const root = document.createElement('main');
        root.innerHTML = '<div><span><b></b></span></div>';
        const branch = root.firstChild, child = branch.firstChild, leaf = child.firstChild;
        const seen = [];
        const observer = new MutationObserver(records => {
          for (const r of records) seen.push(r.attributeName || r.target.localName);
        });
        const options = {subtree:true, childList:true, attributes:true};
        observer.observe(root, options);
        branch.remove();
        leaf.id = 'detached';
        child.remove();
        leaf.title = 'nested';
        await Promise.resolve();
        leaf.lang = 'en';
        root.append(child);
        child.remove();
        observer.observe(root, options);
        leaf.dir = 'rtl';
        await Promise.resolve();
        observer.disconnect();
        return seen;
      });
      assert.deepEqual(events, ['main','id','div','title','main','main']);
    },
    async listenerIncumbent({page}) {
      await page.goto(base + '/frames');
      const result = await page.evaluate(async () => {
        const child = frames[0], body = child.document.body;
        const replies = [];
        const done = new Promise(resolve => {
          child.addEventListener('message', e => {
            replies.push([e.data, e.source === window ? 'parent' : e.source === child ? 'child' : 'other',
                          e.origin === location.origin]);
            if (replies.length === 5) resolve();
          });
        });
        const listener = child.postMessage.bind(child, 'bound', '*', undefined);
        body.addEventListener('click', listener);
        const fromChild = child.eval("postMessage.bind(window, 'child-bound', '*', undefined)");
        body.addEventListener('click', fromChild);
        body.addEventListener('click', () => child.postMessage('script', '*'));
        child.eval(`
          document.body.addEventListener('click', () => postMessage('own', '*'));
          document.body.click();
          postMessage('after', '*');
        `);
        await done;
        return replies;
      });
      console.log('listener incumbent', JSON.stringify(result));
      assert.deepEqual(result, [['bound','parent',true], ['child-bound','parent',true],
                                ['script','parent',true],
                                ['own','child',true], ['after','child',true]]);
    },

    async collectionReceivers({page}) {
      await page.goto(base + '/frames');
      const result = await page.evaluate(() => {
        const child = frames[0].document;
        child.body.innerHTML = '<form><input name=x><input name=x><select><option></select></form>';
        const group = child.forms[0].elements.namedItem('x');
        const list = child.querySelectorAll('input'), live = child.forms[0].childNodes;
        const item = NodeList.prototype.item, named = HTMLCollection.prototype.namedItem;
        const typeErrors = [], converted = [];
        for (const [fn, receiver] of [
          [item, {}], [item, Object.create(list)], [item, child.forms],
          [Object.getOwnPropertyDescriptor(NodeList.prototype, 'length').get, []],
          [named, list], [HTMLCollection.prototype.item, live],
          [Object.getOwnPropertyDescriptor(Document.prototype, 'implementation').get, child.body],
          [Document.prototype.getElementsByTagName, child.body],
          [DOMImplementation.prototype.createHTMLDocument, {}],
        ]) {
          try {
            fn.call(receiver, {toString() { converted.push(fn.name); return '0'; }});
            typeErrors.push(false);
          } catch (error) { typeErrors.push(error instanceof TypeError); }
        }
        const before = [item.call(list, 0) === item.call(group, 0), item.call(live, 1) === list[1],
                        named.call(child.forms[0].elements, 'x') === list[0], child.forms[0].lastChild.options.length];
        const children = child.forms[0].children;
        const first = HTMLCollection.prototype.item.call(children, {
          valueOf() { document.adoptNode(list[0]); return 0; }
        });
        const borrowed = [Node.prototype.getRootNode.call(child.body) === child,
                          Node.prototype.contains.call(child, child.body)];
        return {typeErrors, converted, borrowed, before, after:[list.length, live.length, group.length,
          item.call(list, 0).ownerDocument === document, item.call(live, 0) === list[1], first === list[1]]};
      });
      console.log('collection receivers', JSON.stringify(result));
      assert.deepEqual(result, {typeErrors:Array(9).fill(true), converted:[], borrowed:[true,true],
                                before:[true,true,true,1], after:[2,2,1,true,true,true]});

      await checkChildren(page);
      await checkMoveBefore(page);
      await checkTokenLists(page);

      // Web IDL converts the options before DOM looks up the node's root.
      await page.setViewportSize({width:96, height:48});
      await page.setContent('<!doctype html><style>body{margin:0;background:white}#card{width:64px;height:32px;background:red}</style><body></body>');
      const roots = await page.evaluate(() => {
        const proto = Node.prototype, children = Object.getOwnPropertyDescriptor(proto, 'childNodes').get;
        const fragment = document.createDocumentFragment(), card = document.createElement('div');
        card.id = 'card';
        const typeError = fn => {
          try { fn(); return false; } catch (e) { return e instanceof TypeError; }
        };
        const invalid = ['isEqualNode','isSameNode','contains','lookupPrefix'].map(
          name => typeError(() => proto[name].call(null, null)));
        invalid.push(typeError(() => proto.removeChild.call(null, card)),
                     typeError(() => children.call(proto)));
        fragment.appendChild(card);
        const live = children.call(fragment);
        let reads = 0;
        const options = {get composed() { reads++; document.body.appendChild(card); return false; }};
        invalid.push(typeError(() => proto.getRootNode.call({}, options)));
        for (const value of [false, 1, '']) invalid.push(typeError(() => card.getRootNode(value)));
        const before = [reads, live.length, live[0] === card, card.getRootNode(null) === fragment];
        const root = card.getRootNode(options);
        const found = root.querySelector('#card');
        if (found) found.style.backgroundColor = '#006644';
        const after = [reads, live === fragment.childNodes, live.length, root === document, found === card,
                       document.body.contains(card), card.isSameNode(card), card.isEqualNode(null), card.lookupPrefix(null)];
        return {arity:proto.getRootNode.length, invalid, before, after};
      });
      console.log('node roots', JSON.stringify(roots));
      const rgb = colors(await page.screenshot(),96,48);
      const pixel = (x,y) => rgb.toString('hex',3*(96*y+x),3*(96*y+x+1));
      assert.deepEqual(roots, {arity:0, invalid:Array(10).fill(true), before:[0,1,true,true],
                               after:[1,true,0,true,true,true,true,false,null]});
      assert.deepEqual([pixel(0,0),pixel(63,31),pixel(64,31),pixel(63,32)],
                       ['006644','006644','ffffff','ffffff']);
    },

    // Keep literal, empty and wildcard namespaces distinct through adoption.
    async namespaceCollections({page}) {
      await page.goto(base + '/frames');
      const result = await page.evaluate(() => {
        const frame = document.querySelector('iframe'), child = frame.contentDocument;
        const root = child.createElement('section');
        child.body.append(root);
        const make = (doc, ns, id) => {
          const el = doc.createElementNS(ns,'item');
          el.id = id;
          el.className = 'hit';
          return el;
        };
        const a = make(child,null,'a'), b = make(child,'null','b'), c = make(child,'urn:one|two','c');
        root.append(a,b,c);
        const plain = root.getElementsByTagNameNS(null,'item');
        const literal = root.getElementsByTagNameNS('null','item');
        const empty = root.getElementsByTagNameNS({toString:() => ''},'item');
        const custom = root.getElementsByTagNameNS('urn:one|two','item');
        const other = root.getElementsByTagNameNS('urn:one','two|item');
        const top = document.getElementsByTagNameNS('urn:one|two','item');
        const live = root.getElementsByClassName('hit'), snapshot = root.querySelectorAll('.hit');
        const ids = list => Array.from(list, el => el.id).join('');
        const read = () => [plain,literal,empty,custom,other,top,live,snapshot,root.querySelectorAll('.hit')].map(ids);
        const before = read();
        document.body.append(document.adoptNode(root));
        c.before(make(document,null,'d'));
        a.remove();
        const adopted = read();
        frame.remove();
        root.prepend(make(document,'null','e'));
        return [before,adopted,read(),root.ownerDocument === document];
      });
      console.log('namespace collections', JSON.stringify(result));
      assert.deepEqual(result, [
        ['a','b','a','c','','','abc','abc','abc'],
        ['d','b','d','c','','c','bdc','abc','bdc'],
        ['d','eb','d','c','','c','ebdc','abc','ebdc'],true,
      ]);
    },

    async namespaceReceivers({page}) {
      await page.goto(base + '/frames');
      await checkElementCreation(page);
      const result = await page.evaluate(() => {
        const doc = frames[0].document, root = doc.createElement('section');
        const child = doc.createElementNS('urn:child','p:item');
        root.append(child);
        const conversions = [];
        const arg = {toString() { conversions.push('converted'); return 'item'; }};
        const proto = Element.prototype;
        const errors = ['getElementsByTagName','getElementsByTagNameNS','getElementsByClassName'].map(name => {
          try { proto[name].call(doc,arg,arg); return false; }
          catch (e) { return e instanceof TypeError; }
        });
        const query = proto.getElementsByTagNameNS;
        const at = query.call(root,{toString(){ conversions.push('namespace'); return 'urn:child'; }},arg);
        const values = [];
        root.setAttributeNS({toString:() => ''},'data-part',{toString(){ values.push('set'); return 'value'; }});
        const attr = root.getAttributeNodeNS({toString(){ values.push('get'); return ''; }},'data-part');
        return {errors,conversions,found:at.item(0) === child,prefix:child.prefix,
                values,attribute:[root.dataset.part,attr?.value,attr?.namespaceURI === null]};
      });
      console.log('namespace receivers', JSON.stringify(result));
      assert.deepEqual(result,{errors:[true,true,true],conversions:['namespace','converted'],
        found:true,prefix:'p',values:['set','get'],attribute:['value','value',true]});
    },

    async adoptedTagQueries({page}) {
      await page.setContent('<!doctype html><section></section>');
      const result = await page.evaluate(() => {
        const doc = document.implementation.createDocument(null,'root'), root = document.querySelector('section');
        const ns = 'http://www.w3.org/1999/xhtml';
        root.append(document.createElementNS(ns,'a'), document.createElementNS(ns,'A'));
        const html = root.getElementsByTagName('A');
        const names = list => Array.from(list,e => e.localName).join('');
        const before = names(html);
        doc.documentElement.append(doc.adoptNode(root));
        const xml = root.getElementsByTagName('A');
        const during = [names(html),names(xml)];
        root.prepend(doc.createElementNS(ns,'A'));
        document.body.append(document.adoptNode(root));
        return [before,during,names(html),names(xml),names(root.getElementsByTagName('A'))];
      });
      assert.deepEqual(result,['a',['a','A'],'a','AA','a']);
    },

    async slottedTextChanges({page}) {
      await page.setContent('<!doctype html><div lang=en><span dir=auto>start</span></div>');
      const result = await page.evaluate(() => {
        const host = document.querySelector('div'), text = host.firstElementChild;
        host.attachShadow({mode:'open'}).innerHTML = '<slot></slot>';
        const read = () => [text.matches(':lang(en)'),text.matches(':lang(fr)'),getComputedStyle(text).direction,text.innerText];
        const before = read();
        host.lang = 'fr';
        text.firstChild.data = 'אבג';
        const edited = read();
        text.textContent = 'end';
        return [before,edited,read()];
      });
      assert.deepEqual(result,[[true,false,'ltr','start'],[false,true,'rtl','אבג'],[false,true,'ltr','end']]);
    },

    async emptyHtmlContext({page}) {
      const result = await page.evaluate(() => {
        const root = document.createElement('html');
        const reset = value => {
          root.innerHTML = '<title>old</title><p>old</p>';
          const old = root.lastChild;
          root.innerHTML = value;
          return [root.innerHTML,old.parentNode === null,root.firstChild?.ownerDocument === document];
        };
        const div = document.createElement('div');
        div.innerHTML = '<p>old</p>';
        div.innerHTML = '';
        const xml = new DOMParser().parseFromString('<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>', 'application/xhtml+xml');
        xml.documentElement.innerHTML = '';
        return [reset(''),reset(null),div.childNodes.length,xml.documentElement.childNodes.length];
      });
      console.log('empty html contexts',JSON.stringify(result));
      const expected = ['<head></head><body></body>',true,true];
      assert.deepEqual(result,[expected,expected,0,0]);
    },

    async parsedDocuments({page}) {
      await page.goto(base + '/two');
      const result = await page.evaluate(() => {
        const parser = new DOMParser();
        const markup = '<noscript><b>A &amp; B</b></noscript>';
        const doc = parser.parseFromString('<!doctype html><base href="/books/"><body>' + markup, 'text/html');
        const parsed = doc.body.firstChild;
        doc.body.insertAdjacentHTML('beforeend', markup);
        const frag = doc.body.lastChild;
        const active = document.createElement('div');
        active.innerHTML = markup;
        const mode = prefix => {
          const d = parser.parseFromString(prefix + '<body>', 'text/html');
          d.body.innerHTML = '<p>lead<table></table>end';
          const el = d.createElement('section');
          el.insertAdjacentHTML('afterbegin', '<p>lead<table></table>end');
          return [d.compatMode, d.body.innerHTML, el.innerHTML];
        };
        return [doc.URL, doc.documentURI, doc.baseURI, parsed.baseURI, frag.baseURI, doc.defaultView,
                parsed.firstChild.nodeName, parsed.innerHTML, frag.firstChild.nodeName, frag.innerHTML,
                active.firstChild.firstChild.nodeType, active.firstChild.textContent,
                mode(''), mode('<!doctype html>'), document.compatMode];
      });
      console.log('parsed documents', JSON.stringify(result));
      const url = base + '/two', books = base + '/books/', html = '<b>A &amp; B</b>';
      const quirks = '<p>lead<table></table>end</p>', standards = '<p>lead</p><table></table>end';
      assert.deepEqual(result, [url,url,books,books,books,null,'B',html,'B',html,3,html,
        ['BackCompat',quirks,quirks],['CSS1Compat',standards,standards],'CSS1Compat']);
    },

    async parsedNamespaces({page, reference}) {
      await page.goto(base + '/two');
      const result = await page.evaluate(() => {
        const parser = new DOMParser(), serializer = new XMLSerializer();
        const doc = parser.parseFromString('<r xmlns="urn:book" xmlns:e="urn:edit"><chapter/></r>', 'application/xml');
        const chapter = doc.documentElement.firstChild;
        chapter.innerHTML = '<e:note e:name="A &amp; &quot;B&quot;">&lt;first&gt;</e:note>';
        chapter.insertAdjacentHTML('beforeend', '<line>two &amp; three</line>');
        const note = chapter.firstChild;
        let error;
        try { chapter.innerHTML = '<line></chapter>'; } catch (e) { error = e.name; }
        const malformed = parser.parseFromString('<r></other>', 'text/xml');
        const xhtml = parser.parseFromString('<template xmlns="http://www.w3.org/1999/xhtml"><b>a</b></template>', 'application/xhtml+xml');
        const template = xhtml.documentElement;
        const first = template.innerHTML;
        template.innerHTML = '<i>B &amp; C</i>';
        return [doc.URL, doc.baseURI, doc.contentType, note.namespaceURI, note.prefix,
                note.getAttributeNS('urn:edit','name'), chapter.lastChild.namespaceURI,
                chapter.lastChild.ownerDocument === doc, serializer.serializeToString(doc), error,
                [...malformed.getElementsByTagName('parsererror')].map(n => n.namespaceURI),
                first, template.innerHTML, template.content.firstChild.textContent, serializer.serializeToString(template)];
      });
      console.log('parsed namespaces', JSON.stringify(result));
      const url = base + '/two', xmlns = 'xmlns="http://www.w3.org/1999/xhtml"';
      assert.deepEqual(result, [url,url,'application/xml','urn:edit','e','A & "B"','urn:book',true,
        '<r xmlns="urn:book" xmlns:e="urn:edit"><chapter><e:note e:name="A &amp; &quot;B&quot;">&lt;first&gt;</e:note><line>two &amp; three</line></chapter></r>',
        'SyntaxError',[reference ? 'http://www.w3.org/1999/xhtml' : 'http://www.mozilla.org/newlayout/xml/parsererror.xml'],
        `<b ${xmlns}>a</b>`,`<i ${xmlns}>B &amp; C</i>`,'B & C',`<template ${xmlns}><i>B &amp; C</i></template>`]);
    },

    async templateInstructions({page}) {
      await page.goto(base + '/frames');
      const result = await page.evaluate(() => {
        const doc = frames[0].document;
        const parts = ['<!doctype html><body><template><?no','te chapter?', '><?end><i>text</i></template>'];
        const read = chunks => {
          doc.open();
          for (const chunk of chunks) doc.write(chunk);
          doc.close();
          const t = doc.querySelector('template'), item = t.content.firstChild;
          return [t.content.nodeType, item.nodeType, item.target, item.data, item.ownerDocument === t.content.ownerDocument,
                  t.innerHTML, t.content.lastChild.textContent];
        };
        return [read([parts.join('')]),read(parts)];
      });
      console.log('template instructions', JSON.stringify(result));
      const expected = [11,7,'note','chapter',true,'<?note chapter?><?end ?><i>text</i>','text'];
      assert.deepEqual(result,[expected,expected]);
    },

    async templateChunkAdoption({page,reference}) {
      await page.goto(base + '/frames');
      const result = await page.evaluate(() => {
        const doc = frames[0].document, container = document.body.appendChild(document.createElement('main'));
        const chunks = ['<!doctype html><body><tem', 'plate><b>A &am', 'p; B</b><template>',
                        '<i>inside</i></template></tem', 'plate>'];
        const parse = parts => {
          doc.open();
          for (const chunk of parts) doc.write(chunk);
          doc.close();
          const template = doc.querySelector('template');
          const firstOwner = template.content.ownerDocument;
          const before = [template.innerHTML, firstOwner !== doc, template.content.firstChild.ownerDocument === firstOwner];
          document.adoptNode(template);
          const adopted = template.content.ownerDocument;
          const nested = template.content.lastElementChild;
          const moved = [template.ownerDocument === document, adopted !== document,
                         adopted !== firstOwner, nested.content.firstChild.ownerDocument === adopted];
          container.replaceChildren(template.content);
          return [before, moved, container.firstChild.textContent, container.firstChild.ownerDocument === document,
                  container.lastChild.content.firstChild.textContent, template.content.childNodes.length];
        };
        const source = chunks.join('');
        return [parse([source]), parse(chunks), parse(source.split(''))];
      });
      console.log('template chunk adoption', JSON.stringify(result));
      const expected = [['<b>A &amp; B</b><template><i>inside</i></template>',true,true],
                        [true,true,true,true], 'A & B',true,'inside',0];
      assert.deepEqual(result, [expected,expected,expected]);
      await templateText(page);
      await templateInline(page);
      await templateLabelPair(page);
    },

    async shadowSelectionSnapshot({page}) {
      await page.goto(base + '/two');
      const results = await page.evaluate(() => {
        const selection = getSelection();
        return ['open','closed'].map(mode => {
          const parent = document.createElement('section');
          const host = document.createElement('div');
          parent.append('left',host,'right');
          document.body.append(parent);
          const root = host.attachShadow({mode});
          root.textContent = 'abcd';
          const text = root.firstChild;
          selection.setBaseAndExtent(text,3,text,1);
          const options = {shadowRoots:[root]};
          const before = selection.getComposedRanges(options)[0];
          const direction = selection.direction;
          const hidden = selection.getComposedRanges()[0];
          host.remove();
          const after = selection.getComposedRanges(options)[0];
          const state = [direction,before.startContainer === text,before.startOffset,before.endOffset,
                         hidden.startContainer === parent,hidden.startOffset,hidden.endOffset,
                         after?.startContainer === parent,after?.startOffset,after?.collapsed];
          selection.removeAllRanges();
          parent.remove();
          return state;
        });
      });
      console.log('shadow selection snapshots', JSON.stringify(results));
      const expected = ['backward',true,1,3,true,1,2,true,1,true];
      assert.deepEqual(results,[expected,expected]);
    },

    async replacementValidation({page}) {
      await page.setContent('<!doctype html><form><input name=q value="seed" required></form>');
      const result = await page.evaluate(() => {
        const input = document.querySelector('input');
        const log = [];
        for (const type of ['beforeinput','input','change','invalid']) input.addEventListener(type, () => log.push(type));
        const read = () => [input.value, input.validity.valueMissing, input.matches(':invalid'),
                            input.matches(':user-invalid'), new FormData(input.form).get('q')];
        input.setSelectionRange(0,4);
        input.setRangeText('\r\n');
        const missing = read();
        input.setRangeText('ok',0,0,'end');
        const restored = read();
        input.form.reset();
        const reset = read();
        input.type = 'url';
        input.value = 'abc   def';
        input.setRangeText('',0,3,'start');
        const prefix = input.value;
        input.value = 'abc   def';
        input.setRangeText('',6,9,'end');
        return [missing, restored, reset, prefix, input.value, input.selectionEnd, log];
      });
      console.log('replacement validity', JSON.stringify(result));
      assert.deepEqual(result, [['',true,true,false,''],['ok',false,false,false,'ok'],
                               ['seed',false,false,false,'seed'],'def','abc',3,[]]);
    },

    async editingBoundarySelection({page}) {
      // The historical WPT clicks the midpoint of one italic glyph. Pin
      // the exact DOM offsets instead to isolate deletion from hit testing.
      for (const [start,offset] of [[3,2],[1,1]]) {
        await page.setContent('<!doctype html><div contenteditable><p>wor<i>l</i>d</p></div>');
        await page.evaluate(start => {
          const editor = document.querySelector('div'), text = editor.firstChild.firstChild;
          editor.focus();
          getSelection().setBaseAndExtent(text,3,text,start);
          window.trace = [];
          for (const type of ['beforeinput','input']) editor.addEventListener(type, event => {
            const [range] = event.getTargetRanges();
            trace.push([event.type,event.inputType,event.target === editor,
                        range ? [range.startOffset,range.endOffset] : null]);
          });
        },start);
        await page.keyboard.press('Backspace');
        const state = await page.evaluate(() => {
          const selection = getSelection();
          return [document.querySelector('div').innerHTML, selection.anchorOffset,
                  selection.focusOffset, selection.direction, trace];
        });
        console.log('inline boundary deletion', JSON.stringify(state));
        assert.deepEqual(state, [offset === 2 ? '<p>wo<i>l</i>d</p>' : '<p>w<i>l</i>d</p>',
          offset,offset,'none',[['beforeinput','deleteContentBackward',true,[offset,3]],
                                ['input','deleteContentBackward',true,null]]]);
      }
    },

    async textRangeArguments({page}) {
      const result = await page.evaluate(() => {
        const cases = [];
        for (const tag of ['input','textarea']) {
          const field = document.createElement(tag);
          const other = document.createElement(tag === 'input' ? 'textarea' : 'input');
          const check = run => {
            const row = [];
            const arg = (key, value, action) => ({toString() { row.push(key); action?.(); return value; }});
            field.value = 'abcdef';
            field.setSelectionRange(1,3);
            try { run(arg); row.push('ok'); } catch (error) { row.push(error.name); }
            cases.push([...row,field.value,field.selectionStart,field.selectionEnd]);
          };
          cases.push([field.setRangeText.length,field.setSelectionRange.length]);
          check(arg => field.setRangeText.call(other,arg('text','z')));
          check(arg => field.setRangeText(arg('text','z'),arg('start',0,() => field.setSelectionRange(4,5)),
                                           arg('end',1),arg('mode','preserve')));
          check(arg => field.setRangeText(arg('text','z'),arg('start',2),arg('end',1),arg('mode','oops')));
          if (tag === 'input') {
            check(arg => field.setRangeText(arg('text','123',() => field.type = 'number'),
                                             arg('start',0),arg('end',1),arg('mode','select')));
            field.type = 'text';
            check(arg => field.setSelectionRange(arg('start',0,() => field.type = 'number'),
                                                  arg('end',1),arg('dir','forward')));
          }
        }
        return cases;
      });
      console.log('range argument order', JSON.stringify(result));
      const common = [[1,2],['TypeError','abcdef',1,3],
        ['text','start','end','mode','ok','zbcdef',4,5],
        ['text','start','end','mode','TypeError','abcdef',1,3]];
      assert.deepEqual(result,[...common,
        ['text','start','end','mode','InvalidStateError','',null,null],
        ['start','end','dir','InvalidStateError','',null,null], ...common]);
    },

    async nestedListState({page}) {
      await page.setContent('<!doctype html><div contenteditable></div>');
      const result = await page.evaluate(() => {
        const editor = document.querySelector('div'), sel = getSelection();
        const results = [];
        for (const [from,command] of [['ul','insertOrderedList'],['ol','insertUnorderedList']]) {
          for (const end of ['<li>baz</li>','baz']) {
            const load = html => {
              editor.innerHTML = html;
              editor.focus();
              const [outer,inner] = editor.querySelectorAll('li');
              sel.setBaseAndExtent(outer.firstChild,0,inner.firstChild,3);
            };
            const state = () => [document.queryCommandState(command),document.queryCommandIndeterm(command),
              document.queryCommandValue(command),sel.anchorOffset,sel.focusOffset,sel.getRangeAt(0).toString()];
            load('<'+from+'><li>foo<'+from+'><li>bar</li></'+from+'>'+end+'</'+from+'>');
            const before = state();
            const ok = document.execCommand(command);
            const html = editor.innerHTML, after = state();
            load(html);
            results.push([before,ok,after,html,state()]);
          }
        }
        return results;
      });
      console.log('nested list states', JSON.stringify(result));
      // Pinned fixtures disagree about the state of the same nested
      // markup before and after a command. Require consistent answers.
      for (const [i,[before,ok,after,html,reparsed]] of result.entries()) {
        const tag = i < 2 ? 'ol' : 'ul', old = i < 2 ? 'ul' : 'ol';
        const tail = i % 2 ? 'baz</li></'+tag+'>' :
          '</li></'+tag+'><'+old+'><li>baz</li></'+old+'>';
        assert.equal(ok,true);
        assert.equal(html,'<'+tag+'><li>foo<'+tag+'><li>bar</li></'+tag+'>'+tail);
        assert.deepEqual(before,[false,false,'false',0,3,'foobar']);
        assert.deepEqual(after,[after[0],false,String(after[0]),0,3,'foobar']);
        assert.deepEqual(after,reparsed);
      }
    },

    async validationFocus({page}) {
      await page.setContent('<!doctype html><button id=prior>Start</button><form><input id=a required><input id=b required><button>Go</button></form>');
      const rows = await page.evaluate(() => {
        const f = document.forms[0], [a,b,go] = f.elements, prior = document.querySelector('#prior');
        const events = [];
        let cancel, remove;
        f.addEventListener('invalid', e => {
          events.push('invalid-' + e.target.id);
          if (cancel.includes(e.target.id)) e.preventDefault();
          if (remove && e.target === a) a.remove();
        }, true);
        f.addEventListener('focus', e => events.push('focus-' + e.target.id), true);
        f.addEventListener('submit', e => { events.push('submit'); e.preventDefault(); });
        const run = (action, canceled = '', detach = false) => {
          prior.focus();
          cancel = canceled;
          remove = detach;
          const result = action() ?? null;
          return [result, ...events.splice(0), document.activeElement.id, f.matches(':has(:user-invalid)')];
        };
        const rows = [
          run(() => a.reportValidity(), 'a'),
          run(() => f.checkValidity()),
          run(() => f.reportValidity(), 'a'),
          run(() => f.reportValidity(), 'ab'),
          run(() => f.requestSubmit(go), 'a'),
          run(() => f.requestSubmit(go), 'ab'),
          run(() => f.requestSubmit(go), '', true),
        ];
        customElements.define('test-value', class extends HTMLElement {
          static formAssociated = true;
          constructor() { super(); this.internals = this.attachInternals(); }
        });
        f.innerHTML = '<test-value id=c><input id=anchor></test-value>';
        const internals = f.firstElementChild.internals;
        internals.setValidity({valueMissing:true}, 'Required', f.querySelector('input'));
        rows.push(run(() => internals.reportValidity(), 'c'), run(() => f.reportValidity()));
        return rows;
      });
      const both = ['invalid-a','invalid-b'];
      assert.deepEqual(rows, [
        [false,'invalid-a','prior',false],
        [false,...both,'prior',false],
        [false,...both,'focus-b','b',false],
        [false,...both,'prior',false],
        [null,...both,'focus-b','b',true],
        [null,...both,'prior',true],
        [null,...both,'focus-b','b',true],
        [false,'invalid-c','prior',false],
        [false,'invalid-c','focus-anchor','anchor',false],
      ]);
    },

    async submissionOrder({page}) {
      await page.goto(base + '/form');
      await page.setContent(`<!doctype html><form action="/unused" accept-charset="UTF-8">
        <fieldset disabled><legend><input name=keep value=legend></legend><input name=skip required></fieldset>
        <input type=checkbox name=flag required><input name=q value="a +&amp;=é">
        <button name=save value=yes formmethod=post formaction="/echo">Send</button>
      </form>`);
      await page.evaluate(() => {
        const f = document.forms[0], events = [];
        for (const type of ['invalid','input','change','submit','formdata']) {
          f.addEventListener(type, e => {
            events.push(e.type);
            if (e.type === 'formdata') e.formData.append('order', events.join('-'));
          }, true);
        }
        f.requestSubmit(f.querySelector('button'));
      });
      await page.locator('input[type=checkbox]').check();
      await page.locator('button').click();
      await page.waitForURL(base + '/echo');
      assert.equal(await page.textContent('#o'), 'POST application/x-www-form-urlencoded\n' +
        'keep=legend&flag=on&q=a+%2B%26%3D%C3%A9&save=yes&order=invalid-input-change-submit-formdata');
    },

    async formStateAndReset({page}) {
      await page.setContent(`<!doctype html><label for=mail>Email</label>
        <form><fieldset disabled><legend><input id=mail type=email name=email required></legend>
          <input name=skip required></fieldset><input name=q value=abc></form>`);
      const result = await page.evaluate(() => {
        const f = document.forms[0], [group, mail, skip, q] = f.elements;
        const label = document.querySelector('label');
        const read = () => [
          label.control === mail && mail.labels[0] === label, mail.willValidate, mail.validity.valueMissing,
          mail.validity.typeMismatch, skip.matches(':disabled'), skip.willValidate,
          q.selectionStart, q.selectionEnd, [...new FormData(f)],
        ];
        const before = read();
        group.disabled = false;
        mail.value = 'bad';
        q.setSelectionRange(1,3);
        const editing = read();
        group.disabled = true;
        mail.value = '  a@b.test  ';
        q.setRangeText('X',1,3,'select');
        const edited = read();
        f.reset();
        return [before, editing, edited, read()];
      });
      const entries = [['email',''],['q','abc']];
      assert.deepEqual(result, [
        [true,true,true,false,true,false,0,0,entries],
        [true,true,false,true,false,true,1,3,[['email','bad'],['skip',''],['q','abc']]],
        [true,true,false,false,true,false,1,2,[['email','a@b.test'],['q','aX']]],
        [true,true,true,false,true,false,3,3,entries],
      ]);
    },

    async resetTextSelection({page}) {
      await page.setContent('<!doctype html><form><input value=seed><textarea>seed</textarea></form>');
      const rows = await page.evaluate(() => {
        const f = document.forms[0];
        return [...f.elements].map(c => {
          const read = () => [c.value, c.selectionStart, c.selectionEnd, c.selectionDirection === 'backward'];
          c.value = 'seed';
          c.setSelectionRange(1,3,'backward');
          f.reset();
          const same = read();
          c.value = 'edit';
          c.setSelectionRange(1,3,'backward');
          f.reset();
          return [same, read()];
        });
      });
      const expected = [['seed',1,3,true],['seed',4,4,false]];
      assert.deepEqual(rows,[expected,expected]);
    },

    async listboxDefaults({page}) {
      await page.setContent('<!doctype html><select style="width:100px"><option></option></select>');
      const rows = await page.evaluate(() => {
        const s = document.querySelector('select');
        const read = () => {
          const css = getComputedStyle(s), box = s.getBoundingClientRect();
          return [box.width, box.height, s.clientWidth, s.clientHeight,
                  css.whiteSpace, css.backgroundColor, css.borderTopLeftRadius, css.verticalAlign];
        };
        const results = [read()];
        s.multiple = true;
        results.push(read());
        s.size = 1;
        results.push(read());
        s.size = 2;
        results.push(read());
        s.multiple = false;
        results.push(read());
        s.size = 0;
        results.push(read());
        s.setAttribute('size','003');
        results.push(read());
        s.style.cssText = 'width:100px;border-radius:0;background-color:red;white-space:pre-wrap';
        results.push(read());
        return results;
      });
      console.log('listbox defaults', JSON.stringify(rows));
      const menu = [100,19,98,17,'pre','rgb(239, 239, 239)','0px','baseline'];
      const list = height => [100,height,98,height-2,'nowrap','rgb(255, 255, 255)','2px','text-bottom'];
      assert.deepEqual(rows,[menu,list(70),menu,list(36),list(36),menu,list(53),
                             [100,53,98,51,'pre-wrap','rgb(255, 0, 0)','0px','text-bottom']]);
    },

    async listboxCorners({page}) {
      // The backing color exposes coverage at the same integer-aligned corner
      // on a default listbox, two explicit radii and an ordinary rounded box.
      await page.setViewportSize({width:128,height:32});
      await page.setContent(`<!doctype html><style>
        body{margin:0;background:#325675}
        select,div{position:absolute;top:4px;width:24px;height:24px;box-sizing:border-box}
        div{left:100px;border:1px solid #767676;border-radius:2px;background:white}
      </style><select multiple style="left:4px"></select>
      <select multiple style="left:36px;border-radius:2px"></select>
      <select multiple style="left:68px;border-radius:0"></select><div></div>`);
      const rgb = colors(await page.screenshot(),128,32);
      const pixel = (x,y) => rgb.toString('hex',3*(128*y+x),3*(128*y+x+1));
      const corners = [4,36,68,100].map(x => Array.from({length:9},(_,i) => pixel(x+i%3,4+Math.floor(i/3))));
      console.log('listbox corners', JSON.stringify(corners));
      assert.equal(pixel(0,0),'325675');
      assert.equal(pixel(16,16),'ffffff');
      assert.equal(corners[2][0],'767676');
      assert.deepEqual(corners[0],corners[1]);
      assert.notDeepEqual(corners[0],corners[2]);
      assert.deepEqual(corners[0],corners[3]);
      // Compare every pixel of the three rounded boxes within each engine.
      // A difference shared with the plain block belongs to border painting.
      for (let y=4; y<28; y++) {
        const row = x => rgb.subarray(3*(128*y+x),3*(128*y+x+24));
        assert.deepEqual(row(4),row(36));
        assert.deepEqual(row(4),row(100));
      }
      const arcs = [4,5,26,27].map(y => [4,5,26,27].map(x => pixel(x,y)));
      console.log('listbox and block arcs',JSON.stringify(arcs));
    },

    async roundedBorderCoverage({page,reference}) {
      // The sampled pixels lie outside the padding box. An opaque border
      // must hide the fill there, including at a partially covered pixel.
      await page.setViewportSize({width:192,height:64});
      let html = '';
      for (const [row,tag] of ['select','div'].entries()) {
        for (let i=0; i<6; ++i) {
          const width = i<2 ? 1 : 2, color = i<4 ? '#767676' : '#76767680';
          html += `<${tag} ${row ? '' : 'multiple'} style="left:${4+32*i}px;top:${4+32*row}px;
            background:${i%2 ? 'black' : 'white'};border:${width}px solid ${color};
            border-radius:${width*2}px"></${tag}>`;
        }
      }
      await page.setContent(`<!doctype html><style>body{margin:0;background:#325675}
        select,div{position:absolute;width:24px;height:24px;box-sizing:border-box}</style>${html}`);
      const rgb = colors(await page.screenshot(),192,64);
      const pixel = (x,y) => rgb.toString('hex',3*(192*y+x),3*(192*y+x+1));
      for (const y of [4,36]) {
        const edges = Array.from({length:6},(_,i) => {
          const x = 4+32*i, d = i<2 ? 0 : 1;
          assert.equal(pixel(x+12,y+12),i%2 ? '000000' : 'ffffff');
          return [pixel(x+d,y),pixel(x+23-d,y),pixel(x+d,y+23),pixel(x+23-d,y+23)];
        });
        console.log('rounded border coverage',y,JSON.stringify(edges));
        // Chromium 159 also picks up some fill at the two lower corners
        // of the 1px border. Keep all four samples visible and gate Goose
        // on the same fill independence at the bottom as at the top.
        assert.deepEqual(edges[0].slice(0,2),edges[1].slice(0,2));
        if (!reference) assert.deepEqual(edges[0],edges[1]);
        assert.deepEqual(edges[2],edges[3]);
        assert.notDeepEqual(edges[4],edges[5]);
      }
    },

    async formControlBoxes({page}) {
      // Empty content isolates the UA borders and padding from font glyph widths.
      await page.setContent(`<!doctype html><fieldset style="width:200px;font-size:20px"><legend></legend></fieldset>
        <button></button><select multiple style="width:100px"><option></option></select>`);
      const boxes = await page.evaluate(() => [...document.querySelectorAll('fieldset,legend,button,select')].map(e => {
        const r = e.getBoundingClientRect(), s = getComputedStyle(e);
        return [e.localName, r.width, r.height, s.boxSizing, s.borderTopWidth, s.paddingTop, s.paddingLeft];
      }));
      assert.deepEqual(boxes, [
        ['fieldset',234,23.5,'content-box','2px','7px','15px'],
        ['legend',4,0,'content-box','0px','0px','2px'],
        ['button',16,6,'border-box','2px','1px','6px'],
        ['select',100,70,'border-box','1px','0px','0px'],
      ]);
    },

    async singleLineReplacement({page}) {
      await page.setContent('<!doctype html><form><input name=q></form>');
      const rows = await page.evaluate(() => {
        const input = document.querySelector('input'), rows = [];
        for (const type of ['text','search','tel','url','password']) {
          input.type = type;
          for (const mode of ['select','end','preserve']) {
            input.value = 'abcdefghi';
            input.setSelectionRange(4,5);
            input.setRangeText('X\r\nY\n', 1, 3, mode);
            rows.push([type, mode, input.value, input.selectionStart, input.selectionEnd,
                       new FormData(input.form).get('q')]);
          }
        }
        return rows;
      });
      console.log('single-line replacement', JSON.stringify(rows));
      for (const [type, mode, ...values] of rows) {
        const offsets = {select:[1,6],end:[6,6],preserve:[7,8]};
        assert.deepEqual(values, ['aXYdefghi', ...offsets[mode], 'aXYdefghi'], type + ' ' + mode);
      }
    },
  };
}

// Use a plain, pre-styled page as the image oracle in each engine. Only the
// final, application-ready state is sampled, after all templates have closed.
async function templateText(page) {
  await page.setViewportSize({width:192,height:64});
  const results = [];
  let reference;
  for (const delivery of ['static','complete','chunks']) {
    const state = await page.evaluate(mode => {
      const frame = document.querySelector('iframe');
      document.body.style.margin = '0';
      frame.style.cssText = 'display:block;border:0;width:192px;height:64px';
      const doc = frame.contentDocument;
      const start = '<!doctype html><style>body{margin:0}#card{width:100px;height:40px;color:white;background:red;font:18px/40px sans-serif}#card.ready{width:160px;background:#064}</style><body>';
      const parts = [
        '<div id="card"><?sta','rt name="item"?>Loading...<?end?></div>',
        '<tem','plate for="item">A &am','p; <?marker name="item"?></tem','plate>',
        '<template for="item">B</template>'
      ];
      doc.open();
      doc.write(start);
      if (mode === 'static') doc.write('<div id="card">A &amp; B</div>');
      else if (mode === 'complete') doc.write(parts.join(''));
      else for (const part of parts) doc.write(part);
      // The second update consumes the point marker. An unmatched template
      // must stay inert, even when it uses the same name again.
      doc.write('<template for="item">unused</template>');
      doc.close();
      const card = doc.getElementById('card');
      if (card.textContent === 'A & B') card.className = 'ready';
      return [card.textContent,Array.from(doc.querySelectorAll('template'),t => t.content.textContent),
        Array.from(card.childNodes,n => n.nodeType),doc.defaultView.getComputedStyle(card).backgroundColor,
        card.getBoundingClientRect().width];
    },delivery);
    const rgb = colors(await page.screenshot(),192,64);
    if (!reference) reference = rgb;
    results.push([delivery,state,rgb.equals(reference),rgb.toString('hex',3*150,3*151)]);
  }
  console.log('template text',JSON.stringify(results));
  for (const [mode,[text,templates,types,color,width],match,pixel] of results) {
    assert.deepEqual([text,templates,types,color,width,match,pixel],
      ['A & B',['unused'],[3],'rgb(0, 102, 68)',160,true,'006644'],mode);
  }
}

// Same frame and viewport as templateText. The page's existing CSS alone
// distinguishes the finished label from the red loading placeholder.
async function templateInline(page) {
  let reference;
  const results = [];
  for (const marker of ['range','point']) {
    for (const mode of ['static','complete','chunks']) {
      const state = await page.evaluate(([marker,mode]) => {
        const doc = document.querySelector('iframe').contentDocument;
        const range = marker === 'range';
        const parts = ['<div id="card"><?',range ? 'start' : 'marker',' name="it','em"?>',
          range ? 'Loading...<?end?>' : '', '</div><tem','plate for="item">',range ? ' ' : '',
          '<sp','an>Ready &am','p; set</sp','an></tem','plate>'];
        doc.open();
        doc.write('<!doctype html><style>body{margin:0}#card{width:160px;height:40px;background:red;color:white;font:18px/40px sans-serif}#card>span{display:block;background:#064}</style><body>');
        if (mode === 'static') doc.write('<div id="card">' + (range ? ' ' : '') + '<span>Ready &amp; set</span></div>');
        else if (mode === 'complete') doc.write(parts.join(''));
        else for (const part of parts) doc.write(part);
        doc.close();
        const card = doc.getElementById('card'), label = card.querySelector('span');
        const rect = label && label.getBoundingClientRect();
        return [card.textContent,Array.from(card.childNodes,n => n.nodeType),
          doc.querySelectorAll('template').length,label && label.ownerDocument === doc,
          label && doc.defaultView.getComputedStyle(label).backgroundColor,
          rect && [rect.x,rect.y,rect.width,rect.height]];
      },[marker,mode]);
      const rgb = colors(await page.screenshot(),192,64);
      if (mode === 'static') reference = rgb;
      results.push([marker,mode,state,rgb.equals(reference),rgb.toString('hex',3*150,3*151)]);
    }
  }
  console.log('template inline',JSON.stringify(results));
  for (const [marker,mode,state,match,pixel] of results) {
    const range = marker === 'range';
    assert.deepEqual([state,match,pixel],[[range ? ' Ready & set' : 'Ready & set',range ? [3,1] : [1],
      0,true,'rgb(0, 102, 68)',[0,0,160,40]],true,'006644'],marker + ' ' + mode);
  }
  // Content of any shape takes the place of what was there.
  const shapes = await page.evaluate(() => {
    const doc = document.querySelector('iframe').contentDocument;
    return ['<span class="label">Ready</span>','<span>Ready</span><span>!</span>',
      '<span><em>Ready</em></span>'].map(content => {
      doc.open();
      doc.write('<!doctype html><body><div id="card"><?start name="item"?>Loading...<?end?></div>' +
        '<template for="item">New ' + content + '</template>');
      doc.close();
      return [doc.getElementById('card').innerHTML === 'New ' + content,doc.querySelectorAll('template').length];
    });
  });
  assert.deepEqual(shapes,Array(3).fill([true,0]));
}

// Use the same frame and viewport as the single-label check. Distinct fills
// and text make a missing, merged or reordered sibling visible.
async function templateLabelPair(page) {
  let reference;
  const results = [];
  for (const mode of ['static','complete','chunks']) {
    const state = await page.evaluate(mode => {
      const doc = document.querySelector('iframe').contentDocument;
      const parts = ['<div id="card"><?start name="item"?>Loading...<?end?></div>',
        '<template for="item"><span>Ready &am','p;</span><sp','an>Set</span></tem','plate>'];
      doc.open();
      doc.write('<!doctype html><style>body{margin:0}#card{width:160px;height:48px;background:red;color:white;font:16px/24px sans-serif}#card>span{display:block;background:#064}#card>span+span{background:#246}</style><body>');
      if (mode === 'static') doc.write('<div id="card"><span>Ready &amp;</span><span>Set</span></div>');
      else if (mode === 'complete') doc.write(parts.join(''));
      else for (const part of parts) doc.write(part);
      doc.close();
      const card = doc.getElementById('card');
      return [card.childNodes.length,doc.querySelectorAll('template').length,Array.from(card.children,n => {
        const {x,y,width,height} = n.getBoundingClientRect();
        return [n.tagName,n.textContent,n.ownerDocument === doc,doc.defaultView.getComputedStyle(n).backgroundColor,
          x,y,width,height];
      })];
    },mode);
    const rgb = colors(await page.screenshot(),192,64);
    if (mode === 'static') reference = rgb;
    results.push([mode,state,rgb.equals(reference),[12,36].map(y=>rgb.readUIntBE((192*y+150)*3,3))]);
  }
  console.log('template label pair',JSON.stringify(results));
  for (const [mode,state,match,pixels] of results) {
    assert.deepEqual(state,[2,0,[['SPAN','Ready &',true,'rgb(0, 102, 68)',0,0,160,24],
      ['SPAN','Set',true,'rgb(34, 68, 102)',0,24,160,24]]],mode);
    assert.deepEqual([match,pixels],[true,[0x006644,0x224466]],mode);
  }
  const shapes = await page.evaluate(() => {
    const doc = document.querySelector('iframe').contentDocument;
    return ['<span class="label">Set</span>','<span><em>Set</em></span>','<span></span>',
      '<span>Set</span><span>Go</span>','<span>Set</span>!'].map(tail => {
      doc.open();
      doc.write('<!doctype html><body><div id="card"><?start name="item"?>Loading...<?end?></div>' +
        '<template for="item"><span>Ready</span>');
      doc.write(tail + '</template>');
      doc.close();
      return [doc.getElementById('card').innerHTML === '<span>Ready</span>' + tail,doc.querySelectorAll('template').length];
    });
  });
  assert.deepEqual(shapes,Array(5).fill([true,0]));
}
