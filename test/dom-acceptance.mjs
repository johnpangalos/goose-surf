// These controls use the same engines and loopback site as playwright-features.
import assert from 'node:assert/strict';

export function domAcceptance(base) {
  return {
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
