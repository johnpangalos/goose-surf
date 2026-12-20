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
            if (replies.length === 4) resolve();
          });
        });
        const listener = child.postMessage.bind(child, 'bound', '*', undefined);
        body.addEventListener('click', listener);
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
      assert.deepEqual(result, [['bound','parent',true], ['script','parent',true],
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
        document.adoptNode(list[0]);
        return {typeErrors, converted, before, after:[list.length, live.length, group.length,
          item.call(list, 0).ownerDocument === document, item.call(live, 0) === list[1]]};
      });
      console.log('collection receivers', JSON.stringify(result));
      assert.deepEqual(result, {typeErrors:Array(9).fill(true), converted:[],
                                before:[true,true,true,1], after:[2,2,1,true,true]});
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
