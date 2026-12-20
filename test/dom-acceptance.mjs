// These controls use the same engines and loopback site as playwright-features.
import assert from 'node:assert/strict';

export function domAcceptance(base) {
  return {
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
        return {typeErrors, converted, before, after:[list.length, live.length, group.length,
          item.call(list, 0).ownerDocument === document, item.call(live, 0) === list[1], first === list[1]]};
      });
      console.log('collection receivers', JSON.stringify(result));
      assert.deepEqual(result, {typeErrors:Array(9).fill(true), converted:[],
                                before:[true,true,true,1], after:[2,2,1,true,true,true]});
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

    async templateChunkAdoption({page}) {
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
        return [parse([chunks.join('')]), parse(chunks)];
      });
      console.log('template chunk adoption', JSON.stringify(result));
      const expected = [['<b>A &amp; B</b><template><i>inside</i></template>',true,true],
                        [true,true,true,true], 'A & B',true,'inside',0];
      assert.deepEqual(result, [expected,expected]);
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

    async formattingEdge({page}) {
      await page.setContent('<!doctype html><div contenteditable></div>');
      const result = await page.evaluate(() => {
        const editor = document.querySelector('div'), sel = getSelection();
        const cases = [];
        for (const [a,ao,b,bo] of [[0,2,1,1],[1,2,2,1],[0,2,2,1],[1,0,1,2],[1,1,0,2]]) {
          editor.innerHTML = 'abc<span contenteditable="false">def</span>ghi';
          editor.focus();
          const protectedNode = editor.querySelector('span'), text = protectedNode.firstChild;
          const node = i => i === 1 ? text : editor.childNodes[i];
          sel.setBaseAndExtent(node(a),ao,node(b),bo);
          const enabled = document.queryCommandEnabled('bold');
          const ok = document.execCommand('bold');
          cases.push([enabled,ok,editor.innerHTML,protectedNode === editor.querySelector('span'),
            text === protectedNode.firstChild,sel.getRangeAt(0).toString(),
            sel.anchorOffset,sel.focusNode === protectedNode,sel.focusOffset]);
        }
        return cases;
      });
      console.log('formatting edges', JSON.stringify(result));
      const span = '<span contenteditable="false">def</span>', initial = 'abc'+span+'ghi';
      assert.deepEqual(result,[
        [true,true,'ab<b>c</b>'+span+'ghi',true,true,'c',0,true,0],
        [false,false,initial,true,true,'fg',2,false,1],
        [true,true,'ab<b>c</b>'+span+'<b>g</b>hi',true,true,'cdefg',0,false,1],
        [false,false,initial,true,true,'de',0,false,2],
        [false,false,initial,true,true,'cd',1,false,2],
      ]);
    },

    async formattingHistory({page}) {
      await page.setContent('<!doctype html><div contenteditable>abc<span contenteditable="false">def</span>ghi</div>');
      const result = await page.evaluate(() => {
        const editor = document.querySelector('div'), protectedNode = editor.querySelector('span');
        const selection = getSelection(), events = [];
        editor.focus();
        selection.setBaseAndExtent(editor.firstChild,2,protectedNode.firstChild,1);
        editor.addEventListener('input',e => events.push([e.inputType,e.target === editor]));
        const run = command => {
          const ok = document.execCommand(command);
          return [ok,editor.innerHTML,editor.querySelector('span') === protectedNode,
                  selection.getRangeAt(0).toString(),selection.anchorOffset,selection.focusOffset];
        };
        const edited = run('bold');
        protectedNode.setAttribute('title','kept');
        return [edited,run('undo'),run('redo'),events];
      });
      console.log('formatting history',JSON.stringify(result));
      const span = '<span contenteditable="false" title="kept">def</span>';
      assert.deepEqual(result,[
        [true,'ab<b>c</b><span contenteditable="false">def</span>ghi',true,'c',0,0],
        [true,'abc'+span+'ghi',true,'c',2,0],
        [true,'ab<b>c</b>'+span+'ghi',true,'c',0,0],
        [['formatBold',true],['historyUndo',true],['historyRedo',true]],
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
