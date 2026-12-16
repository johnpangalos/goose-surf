// Exercise real CDP keystrokes, including the ranges seen by beforeinput.
// Set CHROMIUM to the reference binary and KITESURF_TEST_DEPS to Playwright's prefix.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual } from 'node:util';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
if (!process.env.CHROMIUM) throw Error('Set CHROMIUM to the reference browser executable');

const samples = [
  'a' + '\u0301'.repeat(45), '🇳🇿'.repeat(12),
  'x', '😀', 'e\u0301', '👩🏽‍🚀', '🇵🇱', 'क्\u200dष', '1️⃣', '✌️', 'صَ', '가',
  'क्ष', 'க்க', 'ක්ක', 'ക്ക', 'ಕ್\u200dಕ', 'က္က', '👁️‍🗨️', '한',
];

async function check(browser, name) {
  const results = [];
  try {
    const page = await browser.newPage();
    for (const host of ['true', 'plaintext-only', 'input', 'textarea']) {
      const control = host === 'input' || host === 'textarea';
      await page.setContent(control ? `<${host} id="editor"></${host}>`
        : `<div id="editor" contenteditable="${host}"></div>`);
      await page.evaluate(() => {
        document.querySelector('#editor').onbeforeinput = event => {
          window.before = [event.inputType, event.getTargetRanges().map(r => [r.startOffset, r.endOffset])];
        };
      });
      for (const sample of samples) {
        for (const key of ['Delete', 'Backspace', 'ArrowRight', 'ArrowLeft']) {
          await page.evaluate(({ sample, key }) => {
            const node = document.querySelector('#editor');
            const value = 'a' + sample + 'z';
            const offset = key === 'Delete' || key === 'ArrowRight' ? 1 : value.length - 1;
            node.focus();
            if ('value' in node) {
              node.value = value;
              node.setSelectionRange(offset, offset);
            } else {
              node.textContent = value;
              getSelection().collapse(node.firstChild, offset);
            }
            window.before = null;
          }, { sample, key });
          await page.keyboard.press(key);
          const state = await page.evaluate(() => {
            const node = document.querySelector('#editor');
            return 'value' in node ? [node.value, node.selectionStart, node.selectionEnd, window.before]
              : [node.textContent, getSelection().anchorOffset, getSelection().focusOffset, window.before];
          });
          results.push({ host, sample, key, state });
        }
      }
    }
    // At a boundary, editors use input to decide whether to save. Check
    // both notifications and the exact caret position, including the
    // formatting that would apply to the next typed character.
    for (const host of ['true', 'plaintext-only']) {
      await page.setContent(`<div id="editor" contenteditable="${host}"></div>`);
      for (const key of ['Backspace', 'Delete', 'Control+Backspace', 'Control+Delete',
                         'Alt+Backspace', 'Alt+Delete', 'Meta+Backspace', 'Meta+Delete']) {
        for (const html of ['abc', '<p><b>abc</b></p>', '<div>אבג</div>']) {
          await page.evaluate(({ html, key }) => {
            const field = document.querySelector('#editor');
            field.innerHTML = html;
            field.focus();
            const text = document.createTreeWalker(field, NodeFilter.SHOW_TEXT).nextNode();
            getSelection().collapse(text, /^(Alt|Meta)/.test(key) ? 1 : key.endsWith('Delete') ? text.length : 0);
            window.events = [];
            field.onbeforeinput = field.oninput = e => events.push([e.type, e.inputType,
              e.getTargetRanges().map(r => [r.startContainer === text, r.startOffset, r.endContainer === text, r.endOffset])]);
          }, { html, key });
          await page.keyboard.press(key);
          const state = await page.evaluate(() => {
            const sel = getSelection();
            return [events, document.querySelector('#editor').innerHTML, sel.anchorNode.nodeName, sel.anchorOffset];
          });
          results.push({ host, key, html, state });
        }
      }
    }
    // Deleting across inline formatting must target the neighboring text
    // run, including when removing its only character detaches the node.
    await page.setContent('<div id="editor" contenteditable></div>');
    for (const html of ['a<i>bc</i>def', 'ab<i>c</i>d', 'a<i>bc</i><u>def</u>', 'a<b>x<i>b</i></b>def']) {
      for (const key of ['Delete', 'Backspace']) for (const cancel of [true, false]) {
        await page.evaluate(({ html, key, cancel }) => {
          const field = document.querySelector('#editor');
          field.innerHTML = html;
          field.focus();
          const text = field.querySelector('i').firstChild;
          getSelection().collapse(text, key === 'Delete' ? text.length : 0);
          window.events = [];
          field.onbeforeinput = e => {
            if (cancel) e.preventDefault();
            events.push(e.getTargetRanges().map(r => [r.startContainer.data, r.startOffset, r.endContainer.data, r.endOffset]));
          };
          field.oninput = e => events.push(e.inputType);
        }, { html, key, cancel });
        await page.keyboard.press(key);
        const state = await page.evaluate(() => {
          const field = document.querySelector('#editor'), sel = getSelection();
          field.onbeforeinput = field.oninput = null;
          const state = [events, field.innerHTML, sel.anchorNode.nodeName, sel.anchorNode.parentNode.nodeName, sel.anchorOffset];
          if (events.length === 2) state.push(document.execCommand('undo'), field.innerHTML, document.execCommand('redo'), field.innerHTML);
          return state;
        });
        results.push({ html, key, cancel, state });
      }
    }
    // The target range describes one rendered unit. Deleting it also
    // consumes any whitespace collapsed into that unit by CSS.
    await page.setContent('<div id="editor" contenteditable><div></div></div>');
    await page.evaluate(() => {
      const field = document.querySelector('#editor');
      field.onbeforeinput = e => {
        window.before = e.getTargetRanges().map(r => [r.startOffset, r.endOffset]);
      };
    });
    for (const ws of ['pre', 'pre-wrap', 'break-spaces', 'pre-line', 'normal', 'nowrap']) {
      for (const key of ['Backspace', 'Delete']) {
        for (const text of [' \n', '\n ', '\n\n', '\t ', ' \t', '  ', ' \n  ', '\t\n\t', '\n\n\n', '\n  \n']) {
          await page.evaluate(({ ws, key, text }) => {
            const field = document.querySelector('#editor');
            field.focus();
            const line = field.firstChild;
            line.style.whiteSpace = ws;
            line.textContent = 'x' + text + 'y';
            getSelection().collapse(line.firstChild, key === 'Backspace' ? 1 + text.length : 1);
            window.before = null;
          }, { ws, key, text });
          await page.keyboard.press(key);
          const state = await page.evaluate(() => [
            document.querySelector('#editor').innerHTML, getSelection().anchorOffset, window.before,
          ]);
          results.push({ ws, key, text, state });
        }
      }
    }
    // A block boundary can span several siblings. Check what the editor
    // sees before deletion and where the next character will be inserted.
    for (const html of [
      '<p>abc</p><ul contenteditable="false"><li>def</li></ul><p>ghi</p>',
      '<p>abc</p><ul><li contenteditable="false">def</li><li>ghi</li></ul>',
      '<ul><li>abc</li><li contenteditable="false">def</li><li>ghi</li></ul>',
      '<ul><li>abc</li><li contenteditable="false">def</li></ul><p>ghi</p>',
      '<ul><li>abc</li></ul><p contenteditable="false">def</p><ul><li>ghi</li></ul>',
      '<div><div><p>abc</p></div></div><div></div><div><div>ghi</div></div>',
      '<p><i>abc</i></p><ol contenteditable="false"><li>def</li></ol><p><b>ghi</b></p>',
    ]) {
      for (const key of ['Delete', 'Backspace']) {
        for (const cancel of [true, false]) {
          await page.evaluate(({ html, key, cancel }) => {
            const field = document.querySelector('#editor');
            field.innerHTML = html;
            field.focus();
            const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
            const back = key === 'Backspace';
            while (walker.nextNode().data !== (back ? 'ghi' : 'abc')) {}
            getSelection().collapse(walker.currentNode, back ? 0 : walker.currentNode.length);
            window.before = null;
            field.onbeforeinput = event => {
              if (cancel) event.preventDefault();
              const point = (node, offset) => [node.nodeName, node.textContent, offset];
              window.before = [event.inputType, event.getTargetRanges().map(r => [
                point(r.startContainer, r.startOffset), point(r.endContainer, r.endOffset),
              ])];
            };
          }, { html, key, cancel });
          await page.keyboard.press(key);
          const state = await page.evaluate(() => {
            const field = document.querySelector('#editor');
            const sel = getSelection();
            const result = [window.before, field.innerHTML, sel.anchorNode.parentNode.localName,
              sel.anchorNode.nodeName, sel.anchorOffset];
            field.onbeforeinput = null;
            document.execCommand('insertText', false, 'Z');
            return [...result, field.innerHTML];
          });
          results.push({ html, key, cancel, state });
        }
      }
    }
    // Selecting a block by its parent offsets should leave an editable
    // paragraph. Compare the range seen by the page before it can cancel,
    // the surviving markup and where the next keystroke lands.
    for (const [html, parent] of [
      ['<p>abc</p>', '#editor'],
      ['<ul><li>abc</li></ul>', 'ul'],
      ['<ol><li>first</li><li>abc</li></ol>', 'ol'],
      ['<div><ul><li>abc</li></ul></div>', '#editor > div'],
      ['<div class="styled"><ul><li>abc</li></ul></div>', '#editor > div'],
      ['<p><b>abc</b><i>def</i></p>', '#editor'],
    ]) {
      for (const key of ['Delete', 'Backspace']) {
        for (const cancel of [true, false]) {
          await page.evaluate(({ html, parent, cancel }) => {
            const field = document.querySelector('#editor');
            field.innerHTML = html;
            field.focus();
            const node = document.querySelector(parent), i = node.childNodes.length;
            getSelection().setBaseAndExtent(node, i, node, i - 1);
            window.before = null;
            field.onbeforeinput = event => {
              if (cancel) event.preventDefault();
              const point = (n, offset) => [n.nodeName, n.textContent, offset];
              window.before = event.getTargetRanges().map(r => [
                point(r.startContainer, r.startOffset), point(r.endContainer, r.endOffset),
              ]);
            };
          }, { html, parent, cancel });
          await page.keyboard.press(key);
          const state = await page.evaluate(() => {
            const field = document.querySelector('#editor');
            field.onbeforeinput = null;
            const markup = field.innerHTML;
            if (getSelection().isCollapsed) document.execCommand('insertText', false, 'Z');
            return [window.before, markup, field.innerHTML];
          });
          results.push({ html, parent, key, cancel, state });
        }
      }
    }
    // Deleting toward a deeper list and joining two items with a line
    // break preserve different subtrees. Undo must restore the original.
    for (const [html, select, fixture] of [
      ['<ul><li>abc</li><li>def<br>ghi</li></ul>', false],
      ['<dl><dt>abc</dt><dd>def</dd></dl>', false],
      ['<ol><li>abc</li></ol><ul><li><ul><li>def</li></ul></li></ul>', true],
      // The pinned input-events list fixture and Chromium 159 disagree
      // when the nested list has the same type as the deleted list.
      ['<ol><li>abc</li></ol><ul><li><ol><li>def</li></ol></li></ul>', true,
        '<ul><li><ol><li>def</li></ol></li></ul>'],
      ['<dl><dt>term</dt><dt>abc</dt></dl><ul><li>def</li></ul>', true],
    ]) {
      for (const key of ['Delete', 'Backspace']) {
        await page.evaluate(({ html, select, key }) => {
          const field = document.querySelector('#editor');
          field.innerHTML = html;
          field.focus();
          const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
          while (walker.nextNode().data !== 'abc') {}
          const left = walker.currentNode, right = walker.nextNode();
          if (select) getSelection().setBaseAndExtent(left, 0, right.parentNode, 0);
          else if (key === 'Delete') getSelection().collapse(left, left.length);
          else getSelection().collapse(right, 0);
        }, { html, select, key });
        await page.keyboard.press(key);
        const state = await page.evaluate(() => {
          const field = document.querySelector('#editor');
          const markup = field.innerHTML;
          const undone = document.execCommand('undo');
          return [markup, undone, field.innerHTML];
        });
        if (fixture) {
          const pass = isDeepStrictEqual(state, [fixture, true, html]);
          console.log(name, key, 'nested list fixture', pass ? 'PASS' : 'FAIL', state[0]);
          if (name === 'Goose' && !pass) process.exitCode = 1;
        } else {
          results.push({ html, select, key, state });
        }
      }
    }
    // Forward Delete can join the next line, but a placeholder at the
    // end of the editor has no next line. Exercise both live and canceled
    // edits and observe the boundary before the DOM can change.
    for (const [html, selector, offset] of [
      ['<p>abc<br></p>', 'p', 3],
      ['<p>abc<br>  </p>', 'p', 3],
      ['<p><b>abc</b><br></p>', 'b', 3],
      ['<p><img><br></p>', 'p', 1],
      ['<p><br></p>', 'p', 0],
      ['<p>abc<br>    def</p>', 'p', 3],
      ['<pre>abc<br> def</pre>', 'pre', 3],
    ]) {
      for (const cancel of [true, false]) {
        await page.evaluate(({ html, selector, offset, cancel }) => {
          const field = document.querySelector('#editor');
          field.innerHTML = html;
          field.focus();
          const block = field.querySelector(selector);
          const node = block.firstChild.nodeType === 3 ? block.firstChild : block;
          getSelection().collapse(node, offset);
          window.events = [];
          field.onbeforeinput = event => {
            if (cancel) event.preventDefault();
            events.push(event.getTargetRanges().map(r => [
              r.startContainer.nodeName, r.startOffset, r.endContainer.nodeName, r.endOffset,
            ]));
          };
          field.oninput = e => events.push(e.inputType);
        }, { html, selector, offset, cancel });
        await page.keyboard.press('Delete');
        const state = await page.evaluate(() => {
          const field = document.querySelector('#editor'), sel = getSelection();
          field.onbeforeinput = field.oninput = null;
          const state = [events, field.innerHTML, sel.anchorNode.nodeName, sel.anchorOffset];
          if (events.includes('deleteContentForward')) state.push(document.execCommand('undo'), field.innerHTML);
          return state;
        });
        results.push({ html, cancel, state });
      }
    }
    // A listener can move the caret away from the original placeholder.
    // The target range describes the old position, the edit uses the new one.
    await page.evaluate(() => {
      const field = document.querySelector('#editor');
      field.innerHTML = '<p>abc<br></p>';
      field.focus();
      getSelection().collapse(field.firstChild.firstChild, 3);
      field.onbeforeinput = e => {
        const [range] = e.getTargetRanges();
        window.before = [range.startOffset, range.endOffset];
        getSelection().collapse(field.firstChild.firstChild, 1);
      };
    });
    await page.keyboard.press('Delete');
    results.push({ moved: await page.evaluate(() => {
      const field = document.querySelector('#editor');
      field.onbeforeinput = null;
      return [window.before, field.innerHTML, getSelection().anchorOffset];
    }) });
    // The pinned list fixture requires Delete to outdent the sole empty
    // marker. Chromium can leave it in place, so report this separately
    // from the direct comparisons. History must retain the original nodes.
    let markers = 0;
    for (const nested of [true, false]) for (const cancel of [true, false]) {
      await page.evaluate(({ nested, cancel }) => {
        const field = document.querySelector('#editor');
        const sub = '<ol><li><br></li></ol>';
        field.innerHTML = '<ul>' + (nested ? '<li>' + sub + '</li>' : sub) + '<li>next</li></ul>';
        field.focus();
        const list = field.querySelector('ol'), item = list.firstChild, br = item.firstChild;
        const parent = list.parentNode, original = field.innerHTML;
        getSelection().collapse(item, 0);
        const events = [];
        field.onbeforeinput = e => {
          const [r] = e.getTargetRanges();
          events.push(r.startContainer === parent && r.startOffset === 0 && r.endContainer === parent && r.endOffset === 1);
          if (cancel) e.preventDefault();
        };
        field.oninput = e => events.push(e.inputType);
        window.checkMarker = () => {
          field.onbeforeinput = field.oninput = null;
          const intact = () => field.innerHTML === original && list.parentNode === parent && item.firstChild === br;
          const promoted = () => field.innerHTML === '<ul><li><br></li><li>next</li></ul>' &&
            field.firstChild.firstChild.firstChild === br;
          if (cancel) return events.length === 1 && events[0] && intact();
          return events.length === 2 && events[0] && events[1] === 'deleteContentForward' && promoted() &&
            document.execCommand('undo') && intact() && document.execCommand('redo') && promoted();
        };
      }, { nested, cancel });
      await page.keyboard.press('Delete');
      if (await page.evaluate(() => checkMarker())) markers++;
      else if (name === 'Goose') {
        console.error('Empty marker fixture failed', {nested, cancel});
        process.exitCode = 1;
      }
    }
    console.log(name, markers + '/4 empty marker fixture checks');
    // These edits have the same visible result even where the pinned
    // input-events fixtures and Chromium use different range containers.
    for (const [html, selector, key, select] of [
      ['<ul><li><ol><li><br></li></ol></li><li>abc</li></ul>', 'ol li', 'Backspace'],
      ['<ol><li><ul><li><br></li><li>abc</li></ul></li></ol>', 'ul li', 'Backspace'],
      ['<div><ul><li><br></li><li contenteditable="false">x</li><li><br></li></ul></div>', 'ul', 'Delete', true],
      ['<div><ol><li><br></li><li><br></li></ol></div>', 'ol', 'Backspace', true],
      ['<p>abc<br><br></p><p>def</p>', 'p', 'Delete'],
      ['<p>abc</p><p><span></span><br></p>', 'span', 'Backspace'],
      ['<p>abc</p><pre>   def</pre>', 'pre', 'Backspace'],
      ['<p>abc</p><pre>    def</pre>', 'pre', 'Backspace'],
    ]) {
      await page.evaluate(({ html, selector, select }) => {
        const field = document.querySelector('#editor');
        field.innerHTML = html;
        field.focus();
        const node = field.querySelector(selector);
        if (select) getSelection().selectAllChildren(node.parentNode);
        else if (node.localName === 'pre') getSelection().collapse(node.firstChild, 0);
        else getSelection().collapse(node, node.localName === 'p' ? 2 : 0);
      }, { html, selector, select });
      await page.keyboard.press(key);
      const state = await page.evaluate(() => {
        const field = document.querySelector('#editor');
        const markup = field.innerHTML;
        const undone = document.execCommand('undo');
        return [markup, undone, field.innerHTML];
      });
      results.push({ html, key, state });
    }
    // Same-size replacement text, soft and hard breaks, width and type
    // changes must invalidate the wrapped rows used for caret placement.
    await page.setContent('<textarea style="padding:0;border:0;height:40px;font:16px/20px monospace"></textarea>');
    const wrapping = await page.evaluate(() => {
      const field = document.querySelector('textarea');
      const heights = [];
      const measure = () => heights.push(field.scrollHeight);
      field.style.width = '200px';
      field.value = 'a'.repeat(600);
      measure();
      field.value = ('b'.repeat(11) + '\n').repeat(50);
      measure();
      field.value = 'a'.repeat(600);
      measure();
      field.style.width = '100px';
      measure();
      field.style.letterSpacing = '3px';
      measure();
      field.style.fontSize = '20px';
      measure();
      field.wrap = 'off';
      measure();
      field.wrap = 'soft';
      measure();
      field.style.lineHeight = '24px';
      measure();
      return heights;
    });
    results.push({ wrapping });
    const atoms = await page.evaluate(() => {
      const rows = [];
      const editor = document.createElement('div');
      editor.contentEditable = 'true';
      document.body.appendChild(editor);
      editor.focus();
      for (const html of ['<meter>abc</meter>', '<video>abc</video>', '<textarea>abc</textarea>',
        '<span contenteditable="false">abc</span>', '<span><span contenteditable="false">abc</span></span>']) {
        for (const command of ['delete', 'forwardDelete']) {
          editor.innerHTML = 'xyz' + html + 'def';
          if (command === 'delete') getSelection().collapse(editor.lastChild, 0);
          else getSelection().collapse(editor.firstChild, 3);
          rows.push({ html, command, ok: document.execCommand(command), result: editor.innerHTML });
        }
      }
      return rows;
    });
    // Exercise a second edit at the caret left by the first command.
    const formatting = await page.evaluate(() => {
      const field = document.createElement('div');
      field.contentEditable = 'true';
      document.body.appendChild(field);
      field.focus();
      const rows = [];
      const sel = getSelection();
      function run(label, command, argument = '') {
        const ok = document.execCommand(command, false, argument);
        const selected = sel.toString();
        const typed = document.execCommand('insertText', false, 'Z');
        rows.push({ label, command, ok, selected, typed, html: field.innerHTML });
      }
      for (const ws of ['pre', 'pre-wrap', 'pre-line', 'break-spaces']) {
        for (const command of ['delete', 'forwardDelete']) {
          field.innerHTML = '<div style="white-space:' + ws + '">foo\nb</div>';
          sel.collapse(field.firstChild.firstChild, command === 'delete' ? 5 : 4);
          const ok = document.execCommand(command);
          const deleted = field.innerHTML;
          const caret = [sel.anchorNode.nodeName, sel.anchorOffset];
          document.execCommand('insertText', false, 'Z');
          rows.push({ ws, command, ok, deleted, caret, html: field.innerHTML });
        }
      }
      // A host can place a caret in itself or a child with a line box.
      // An empty text node alone in a zero-height block has no line.
      for (const markup of ['', '<div></div>', '<div style="height:20px"></div>', '<div><br></div>']) {
        for (const command of ['insertText', 'insertLineBreak']) {
          field.innerHTML = markup;
          const parent = field.firstChild ?? field;
          const empty = document.createTextNode('');
          parent.insertBefore(empty, parent.firstChild);
          sel.collapse(empty, 0);
          const enabled = document.queryCommandEnabled(command);
          const ok = document.execCommand(command, false, 'Z');
          rows.push({ markup, command, enabled, ok, html: field.innerHTML });
        }
      }
      // Compare the DOM and the next insertion, including text-node
      // boundaries that are invisible in serialized HTML.
      for (const ws of ['pre', 'pre-wrap', 'pre-line', 'break-spaces', 'normal', 'nowrap']) {
        for (const display of ['block', 'inline', 'flex', 'inline-flex', 'grid', 'inline-grid']) {
          for (const [markup, offset] of [
            ['abc', 0], ['abc', 1], ['abc', 3], ['abc\n', 4], ['<span>abc</span>', 0],
            ['<span>a b</span>', 1], ['<span>abc</span>', 3], ['<i><b>abc</b></i>', 1],
            ['<span>a</span><em>b</em>', 1],
          ]) {
            field.innerHTML = '<div style="display:' + display + ';white-space:' + ws + '">' + markup + '</div>';
            const text = document.createTreeWalker(field, NodeFilter.SHOW_TEXT).nextNode();
            sel.collapse(text, offset);
            const ok = document.execCommand('insertLineBreak');
            const split = field.innerHTML;
            const anchor = sel.anchorNode;
            const caret = [anchor.nodeName, sel.anchorOffset,
              Array.from(anchor.parentNode.childNodes, n => n.nodeValue ?? n.nodeName)];
            document.execCommand('insertText', false, 'Z');
            rows.push({ ws, display, markup, offset, ok, split, caret, html: field.innerHTML });
          }
        }
      }
      for (const prefix of ['', '<img>']) {
        for (const command of ['delete', 'forwardDelete', 'insertParagraph', 'insertLineBreak', 'insertText']) {
          for (const length of [2, 3]) {
            field.innerHTML = '<div>abc<b><i>' + prefix + 'def</i></b>ghi</div>';
            sel.setBaseAndExtent(field.firstChild.firstChild, 3, field.querySelector('i').lastChild, length);
            run([prefix, length], command, command === 'insertText' ? 'Q' : '');
          }
        }
      }
      for (const [command, attr, argument] of [
        ['fontSize', 'size="2"', '5'], ['foreColor', 'color="red"', '#0000ff'],
        ['fontName', 'face="monospace"', 'sans-serif'],
      ]) {
        for (const [start, end] of [[0, 3], [3, 6], [6, 9]]) {
          field.innerHTML = '<font ' + attr + '>abcdefghi</font>';
          const text = field.firstChild.firstChild;
          sel.setBaseAndExtent(text, start, text, end);
          run([attr, start, end], command, argument);
        }
      }
      for (const text of ['https://example.org', 'name@example.org']) {
        field.textContent = text;
        sel.collapse(field.firstChild, text.length);
        run(text, 'insertText', ' ');
      }
      for (const tag of ['b', 'i', 'strong', 'span', 'span style="color:red"', 'em', 'u', 'sub',
        'font size="3"', 'span class="test"', 'span id="s"', 'code', 'a href="/abc"']) {
        field.innerHTML = 'x<' + tag + '>abc</' + tag.split(' ')[0] + '>y';
        sel.collapse(field.firstElementChild.firstChild, 1);
        run(tag, 'insertImage', 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==');
      }
      for (const css of ['false', 'true']) {
        document.execCommand('styleWithCSS', false, css);
        for (const attrs of ['class="label"', 'style="font-weight:bold"', 'style="background-color:yellow"',
          'style="font-weight:700;color:red;font-style:italic"']) {
          field.innerHTML = 'x<a href="/abc" ' + attrs + '>abc</a>y';
          const text = field.firstElementChild.firstChild;
          sel.setBaseAndExtent(text, 0, text, 3);
          run([css, attrs], 'unlink');
        }
      }
      // A type switch moves the parent item. It can also convert just
      // the selected prefix of a nested list. Compare the resulting tree
      // and the live selection in both directions.
      for (const tag of ['ol', 'ul']) {
        const command = tag === 'ol' ? 'insertUnorderedList' : 'insertOrderedList';
        for (const tail of ['</li><li>next', 'suffix']) {
          for (const depth of [0, 1, 2]) {
            field.innerHTML = '<' + tag + '><li>top<' + tag + '><li>one</li><li>two</li></' + tag +
              '>' + tail + '</li></' + tag + '>';
            const items = field.querySelectorAll('li');
            sel.setBaseAndExtent(items[0].firstChild, 0, items[depth].firstChild, 3);
            const ok = document.execCommand(command);
            rows.push({ command, tail, depth, ok, html: field.innerHTML, selected: sel.toString() });
          }
        }
      }
      for (const [markup, tag] of [
        ['<div><ol><li>abc</li></ol></div>', 'div'],
        ['<section><hgroup><h1>abc</h1><h2>next</h2></hgroup></section>', 'blockquote'],
        ['<div id="a" class="label" style="color:red">abc</div>', 'h1'],
        ['<p dir="rtl" style="color:red">abc</p>', 'div'],
        ['<p style="color:blue">abc</p>', 'h2'],
        ['<p class="label">abc</p>', 'p'],
        ['<p id="a">abc</p>', 'h1'],
        ['<p style="color:red">abc<br>def</p>', 'h1'],
      ]) {
        field.innerHTML = markup;
        const text = document.createTreeWalker(field, NodeFilter.SHOW_TEXT).nextNode();
        const end = field.querySelector('br')?.nextSibling || text;
        sel.setBaseAndExtent(text, 0, end, end.length);
        const state = () => [document.queryCommandValue('formatBlock'), document.queryCommandIndeterm('formatBlock')];
        const before = state();
        const ok = document.execCommand('formatBlock', false, tag);
        rows.push({ markup, tag, before, ok, after: state(), html: field.innerHTML, selected: sel.toString() });
      }
      for (const css of ['false', 'true']) {
        document.execCommand('styleWithCSS', false, css);
        for (const decoration of ['underline', 'overline']) {
          for (const offset of [0, 1]) {
            field.innerHTML = 'x<s style="text-decoration:' + decoration + '">abc</s>y';
            const text = field.firstElementChild.firstChild;
            sel.setBaseAndExtent(text, offset, text, 3 - offset);
            const before = document.queryCommandState('strikeThrough');
            const ok = document.execCommand('strikeThrough');
            rows.push({ css, decoration, offset, before, ok, after: document.queryCommandState('strikeThrough'),
              html: field.innerHTML, selected: sel.toString() });
          }
        }
      }
      for (const command of ['strikeThrough', 'underline']) {
        for (const lines of ['underline line-through', command === 'underline' ? 'line-through' : 'underline']) {
          field.innerHTML = 'x<span style="text-decoration:' + lines + ' dotted blue">abc</span>y';
          const text = field.firstElementChild.firstChild;
          sel.setBaseAndExtent(text, 0, text, 3);
          const states = [];
          for (let i = 0; i < 2; i++) {
            const ok = document.execCommand(command);
            states.push([ok, document.queryCommandState(command), field.innerHTML, sel.toString()]);
          }
          rows.push({ command, lines, states });
        }
      }
      document.execCommand('styleWithCSS', false, 'false');
      for (const tag of ['i', 'em', 'strong', 'u', 'span class="test"']) {
        field.innerHTML = 'x<' + tag + '>abc</' + tag.split(' ')[0] + '>y';
        const text = field.firstElementChild.firstChild;
        sel.setBaseAndExtent(text, 0, text, 3);
        const command = tag === 'strong' ? 'italic' : 'bold';
        const ok = document.execCommand(command);
        rows.push({ tag, command, ok, html: field.innerHTML, selected: sel.toString() });
      }
      // The next insertion must use the live caret after the pasted
      // fragment, even when the command split a text node.
      for (const [markup, offset, first] of [
        ['<div>abcd</div>', 2, 'X'],
        ['<div>abcd</div>', 2, '<i>X</i>'],
        ['<div style="white-space:pre">abc \n</div>', 4, 'X'],
        ['<div style="white-space:pre-line">abc \n</div>', 4, 'X'],
      ]) {
        field.innerHTML = markup;
        sel.collapse(field.firstChild.firstChild, offset);
        const ok = document.execCommand('insertHTML', false, first);
        const second = document.execCommand('insertHTML', false, 'Y');
        rows.push({ markup, offset, first, ok, second, html: field.innerHTML, collapsed: sel.isCollapsed });
      }
      for (const destination of ['ol', 'ul']) {
        for (const source of ['ol', 'ul']) {
          field.innerHTML = '<' + destination + ' id="old"><li><br></li><li>next</li></' + destination + '>';
          sel.collapse(field.firstChild.firstChild, 0);
          run([destination, source], 'insertHTML', '<' + source + '><li id="one">a</li><li>b</li></' + source + '>');
        }
      }
      for (const after of [true, false]) {
        const atom = '<span contenteditable="false">stay</span>';
        field.innerHTML = '<p><b>' + (after ? atom + 'x' : 'x' + atom) + '</b><i>tail</i></p>';
        const bold = field.firstChild.firstChild;
        const text = after ? bold.lastChild : bold.firstChild;
        sel.setBaseAndExtent(text, 0, text, 1);
        const ok = document.execCommand('insertHTML', false, '<i>Z</i>');
        rows.push({ after, ok, html: field.innerHTML, collapsed: sel.isCollapsed });
      }
      for (const [markup, offset, value] of [
        ['<div>abc<br><br></div>', 2, 'X'],
        ['<div><span contenteditable="false">abc</span><br></div>', 2, 'X'],
        ['<div>abc<br><span></span><p>tail</p></div>', 2, 'X'],
        ['<div style="white-space:pre">\n</div>', 0, 'X'],
        ['<div style="white-space:pre-line">abc \n</div>', 4, 'X'],
        ['<div style="white-space:nowrap">abcdef</div>', 3, '    '],
      ]) {
        field.innerHTML = markup;
        const block = field.firstChild;
        sel.collapse(block.childNodes.length === 1 ? block.firstChild : block, offset);
        const ok = document.execCommand('insertText', false, value);
        rows.push({ markup, offset, ok, html: field.innerHTML, collapsed: sel.isCollapsed });
      }
      for (const outside of [true, false]) {
        field.innerHTML = 'x<u><a href="/abc">abc</a></u>end';
        const text = field.querySelector('a').firstChild;
        sel.setBaseAndExtent(text, 0, outside ? field.lastChild : text, 3);
        const ok = document.execCommand('insertText', false, 'Z');
        rows.push({ outside, ok, html: field.innerHTML, collapsed: sel.isCollapsed });
      }
      return rows;
    });
    // Keep references through edits. Serializing the editor can produce
    // correct markup while breaking references, listeners and selection.
    await page.setContent('<main></main>');
    const history = await page.evaluate(() => {
      const rows = [], main = document.querySelector('main'), sel = getSelection();
      const exec = (command, value) => document.execCommand(command, false, value);
      for (const command of ['insertLineBreak', 'insertText', 'bold', 'delete', 'insertParagraph', 'insertHTML', 'foreColor']) {
        for (const action of ['none', 'removeBefore', 'appendBefore', 'remove', 'append', 'prepend', 'text', 'clear', 'moved', 'twice']) {
          main.innerHTML = '<div contenteditable><i>A</i><p>abc</p><u>Z</u></div>';
          const field = main.firstChild, para = field.querySelector('p'), text = para.firstChild, tail = field.lastChild;
          let heard = false;
          tail.addEventListener('probe', () => { heard = true; });
          field.focus();
          if (['bold', 'delete', 'foreColor'].includes(command)) sel.setBaseAndExtent(text, 2, text, 0);
          else sel.collapse(text, 3);
          const edited = exec(command, command === 'foreColor' ? 'red' : command === 'insertHTML' ? '<i>X</i>' : 'X');
          const html = field.innerHTML;
          if (action === 'removeBefore') field.firstChild.remove();
          if (action === 'appendBefore') field.append('B');
          const undone = exec('undo'), undo = field.innerHTML;
          const identity = [para, text, tail].map(node => field.contains(node));
          field.querySelector('u')?.dispatchEvent(new Event('probe'));
          const selection = [sel.toString(), sel.anchorNode === text, sel.anchorOffset, sel.focusNode === text, sel.focusOffset];
          const p = field.querySelector('p');
          if (action === 'remove') field.firstChild.remove();
          if (action === 'append') field.append('B');
          if (action === 'prepend') field.prepend('B');
          if (action === 'text') p.firstChild.appendData('B');
          if (action === 'clear') p.remove();
          if (action === 'moved') main.appendChild(p);
          const redone = exec('redo'), redo = field.innerHTML;
          if (action === 'twice') { exec('undo'); exec('redo'); }
          rows.push({command, action, edited, html, undone, undo, identity, heard, selection, redone, redo, final: field.innerHTML});
        }
      }
      // At either end of a block, equivalent boundary points can be
      // outside the editing host. The wrapper must stay intact.
      for (const command of ['insertParagraph', 'insertHorizontalRule']) {
        for (const caret of [0, 1, 3]) {
          main.innerHTML = '<div contenteditable>abc</div>';
          const field = main.firstChild;
          field.focus();
          sel.collapse(field.firstChild, caret);
          const ok = exec(command);
          const intact = main.parentNode === document.body && main.childNodes.length === 1 && main.firstChild === field;
          const active = field === document.activeElement;
          const inserted = !!field.querySelector(command === 'insertParagraph' ? 'div' : 'hr');
          const undo = exec('undo');
          rows.push({command, caret, ok, intact, active, inserted, undo, html: field.innerHTML});
        }
      }
      return rows;
    });
    // Deleting a list joins visible lines. Compare the caret as a path
    // within the editor so that equivalent text in a different item fails.
    const deletion = await page.evaluate(() => {
      const rows = [], main = document.querySelector('main'), sel = getSelection();
      for (const command of ['delete', 'forwardDelete']) {
        const run = (markup, select) => {
          main.innerHTML = '<div contenteditable>' + markup + '</div>';
          const field = main.firstChild, range = document.createRange();
          field.focus();
          select(field, range);
          sel.removeAllRanges();
          sel.addRange(range);
          const before = main.innerHTML, ok = document.execCommand(command);
          const after = main.innerHTML, path = [sel.anchorOffset];
          for (let n = sel.anchorNode; n && n !== main && n.parentNode; n = n.parentNode)
            path.unshift([...n.parentNode.childNodes].indexOf(n));
          const undo = document.execCommand('undo') && main.innerHTML === before;
          const redo = document.execCommand('redo') && main.innerHTML === after;
          rows.push({command, markup, ok, after, path, undo, redo});
        };
        for (const tag of ['ol', 'ul']) {
          const list = '<' + tag + ' id="items"><li class="lead">abc</li><li>def</li></' + tag + '>';
          for (const [left, right] of [
            ['', ''], ['abc', ''], ['', 'xyz'], ['<p>abc</p>', '<div>xyz</div>'],
            ['abc<br>', '<p contenteditable="false">xyz</p>'], ['', '<ul><li>xyz</li></ul>'],
          ]) run(left + list + right, (field, range) => range.selectNode(field.querySelector('#items')));
          for (const line of ['abc', '<div><b>abc</b></div>']) {
            run('<p>foo</p>' + line + list, (field, range) => {
              const item = field.querySelector('#items');
              const start = field.querySelector('b')?.firstChild || item.previousSibling;
              range.setStart(start, 0);
              range.setEnd(item.firstChild.firstChild, 0);
            });
          }
        }
        for (const left of ['foo', '<table><tr><td>abc</td></tr></table>']) {
          run('<span>' + left + '<br><br>bar</span>', (field, range) => {
            range.setStart(field.firstChild, command === 'delete' ? 2 : 1);
            range.collapse(true);
          });
        }
        if (command === 'forwardDelete') {
          // A terminal placeholder is not a character to delete.
          // Include a second editor in the result to catch cross-host edits.
          for (const tag of ['span', 'p', 'div']) {
            for (const count of [0, 1, 2]) {
              run('<' + tag + '>abc' + '<br>'.repeat(count) + '</' + tag + '>', (field, range) => {
                field.insertAdjacentHTML('afterend', '<div contenteditable>other</div>');
                range.setStart(field.firstChild, count || 1);
                range.collapse(true);
              });
            }
          }
          for (const display of ['flex', 'inline-flex', 'inline-grid']) {
            run('<div style="display:' + display + '"><span><br></span></div><p>abc</p>', (field, range) => {
              range.setStart(field.querySelector('span'), 0);
              range.collapse(true);
            });
          }
          for (const next of ['<br>', 'def']) {
            run('<p>abc<br> </p> <p>' + next + '</p>', (field, range) => {
              range.setStart(field.firstChild, 1);
              range.collapse(true);
            });
          }
        }
        if (command === 'delete') {
          for (const text of [' x', '&nbsp;x']) {
            for (const line of ['<br>' + text, '<div>' + text + '</div>']) {
              run('<span contenteditable="false">A</span>' + line, (field, range) => {
                range.setStart(field.lastChild.firstChild || field.lastChild, 0);
                range.collapse(true);
              });
            }
          }
          run('<div><div><br></div></div>', (field, range) => {
            range.setStart(field.querySelector('br').parentNode, 0);
            range.collapse(true);
          });
          run('foo<br><br><p>bar</p>', (field, range) => {
            range.setStart(field, 3);
            range.setEnd(field.lastChild.firstChild, 0);
          });
        }
      }
      return rows;
    });
    const lists = await page.evaluate(() => {
      const rows = [], main = document.querySelector('main'), sel = getSelection();
      for (const command of ['insertUnorderedList', 'insertOrderedList']) {
        for (const markup of ['', '<br>', '<div><br></div>', '<div dir="rtl"><br></div>',
          '<table><tr><td></td></tr></table>', '<table><tr><th></th></tr></table>']) {
          main.innerHTML = '<div contenteditable>' + markup + '</div>';
          const field = main.firstChild;
          field.focus();
          sel.collapse(field.querySelector('div,td,th') || field, 0);
          const enabled = document.execCommand(command);
          const state = document.queryCommandState(command);
          const before = field.innerHTML;
          document.execCommand('insertText', false, 'abc');
          const typed = field.innerHTML;
          const disabled = document.execCommand(command);
          rows.push({command, markup, enabled, state, before, typed, disabled, after: field.innerHTML});
        }
        // The first block determines marker direction. A selection ending
        // at offset zero in the next block leaves that line outside the list.
        for (const [markup, end] of [
          ['<div dir="rtl">abc</div><div dir="ltr">def</div>', 2],
          ['<div dir="ltr">abc</div><div dir="rtl">def</div>', 2],
          ['<div>abc</div><div>def</div><div>ghi</div>', 0],
          ['<div>abc</div><div>def</div><div><br></div>', 0],
        ]) {
          main.innerHTML = '<div contenteditable>' + markup + '</div>';
          const field = main.firstChild;
          field.focus();
          const last = field.lastChild.firstChild;
          sel.setBaseAndExtent(field.firstChild.firstChild, end ? 1 : 0,
            last.nodeType === 3 ? last : field.lastChild, end);
          const ok = document.execCommand(command);
          const edited = field.innerHTML, selected = sel.toString(), state = document.queryCommandState(command);
          const undo = document.execCommand('undo') && field.innerHTML === markup;
          const redo = document.execCommand('redo') && field.innerHTML === edited;
          rows.push({command, markup, ok, edited, selected, state, undo, redo});
        }
        // Selecting cells by their row boundaries creates separate lists.
        main.innerHTML = '<div contenteditable><table><tr><td>foo</td><td>bar</td></tr></table></div>';
        const field = main.firstChild;
        field.focus();
        const row = field.querySelector('tr');
        sel.setBaseAndExtent(row, 0, row, 2);
        const ok = document.execCommand(command);
        rows.push({command, ok, html: field.innerHTML, state: document.queryCommandState(command)});
      }
      return rows;
    });
    // The simple text path must use UTF-16 offsets and leave pending
    // formatting, whitespace normalization and undo to the right path.
    const typing = await page.evaluate(() => {
      const rows = [], main = document.querySelector('main'), sel = getSelection();
      for (const markup of ['<p>abc</p>', '<div>abc</div>', '<p>ab c</p>', '<p><b>abc</b></p>']) {
        for (const at of [1, 3]) for (const value of ['x', '汉字', '🤔', 'z B', 'a\u0301']) for (const bold of [false, true]) {
          main.innerHTML = '<div contenteditable>' + markup + '</div>';
          const field = main.firstChild;
          field.focus();
          sel.collapse(field.querySelector('b')?.firstChild || field.firstChild.firstChild, at);
          if (bold) document.execCommand('bold');
          const ok = document.execCommand('insertText', false, value);
          const typed = field.innerHTML, caret = sel.anchorOffset, active = document.queryCommandState('bold');
          const undo = document.execCommand('undo');
          rows.push({markup, at, value, bold, ok, typed, caret, active, undo, restored: field.innerHTML});
        }
      }
      return rows;
    });
    const runs = await page.evaluate(() => {
      const rows = [], main = document.querySelector('main'), sel = getSelection();
      // Compare both CSS modes for highlights and semantic emphasis. The
      // pinned sub/sup tests require tags even in CSS mode, where Chromium
      // writes a styled span. Compare their markup in tag mode.
      for (const [command, open, modes] of [
        ['italic', '<em>', [false, true]], ['bold', '<strong>', [false, true]],
        ['hiliteColor', '<font size="6">', [false, true]],
        ['hiliteColor', '<span style="font-size:xx-large">', [false, true]],
        ['subscript', '<span style="vertical-align: super;">', [false]],
        ['subscript', '<span style="vertical-align: top;">', [false]],
        ['superscript', '<span style="vertical-align: sub;">', [false]],
        ['superscript', '<span style="vertical-align: bottom;">', [false]],
      ]) {
        const tag = open.split(/[ >]/)[0].slice(1);
        for (const css of modes) for (const [start, end] of [[0, 3], [1, 2], [0, 2], [1, 3]]) {
          main.innerHTML = '<div contenteditable>x' + open + 'abc</' + tag + '>y</div>';
          const field = main.firstChild, text = field.firstElementChild.firstChild;
          field.focus();
          sel.setBaseAndExtent(text, start, text, end);
          document.execCommand('styleWithCSS', false, String(css));
          const ok = document.execCommand(command, false, '#00ffff');
          const html = field.innerHTML, selected = sel.toString(), active = document.queryCommandState(command);
          document.execCommand('undo');
          const undo = field.innerHTML;
          document.execCommand('redo');
          rows.push({command, open, css, start, end, ok, html, selected, active, undo, redo: field.innerHTML});
        }
      }
      return rows;
    });
    return results.concat(atoms, formatting, history, lists, deletion, typing, runs);
  } finally { await browser.close(); }
}

async function timeArrows(browser, name) {
  try {
    const page = await browser.newPage();
    await page.setContent('<textarea></textarea>');
    for (const letter of ['a', 'あ', 'आ']) {
      await page.evaluate(letter => {
        const field = document.querySelector('textarea');
        field.value = letter.repeat(32000);
        field.focus();
        field.setSelectionRange(16000, 16000);
      }, letter);
      await page.keyboard.press('ArrowRight');
      const start = performance.now();
      for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
      const elapsed = performance.now() - start;
      const offset = await page.evaluate(() => document.querySelector('textarea').selectionStart);
      if (offset !== 16021) throw Error(`${name} ended at ${offset} for ${letter}`);
      console.log(name, letter, elapsed.toFixed(1), 'ms for 20 caret moves');
    }
  } finally { await browser.close(); }
}

async function timeHistory(browser, name) {
  try {
    const page = await browser.newPage();
    await page.setContent('<main></main>');
    const times = await page.evaluate(() => {
      const main = document.querySelector('main'), sel = getSelection();
      return [0, 500, 2000].map(rows => {
        main.innerHTML = '<div contenteditable>' + '<p><b>Example</b> data 1234</p>'.repeat(rows) + '<p>abc</p></div>';
        const field = main.firstChild;
        field.focus();
        const typing = [], undo = [];
        for (let trial = 0; trial < 6; trial++) {
          sel.collapse(field.lastChild.firstChild, 3);
          const start = performance.now();
          for (let i = 0; i < 24; i++) document.execCommand('insertText', false, 'x');
          void field.offsetHeight; // Include any deferred layout in the typing time.
          const mid = performance.now();
          const restored = document.execCommand('undo');
          const end = performance.now();
          if (!restored || field.lastChild.textContent !== 'abc' || field.childNodes.length !== rows + 1)
            throw Error('Undo did not restore the last paragraph');
          if (trial) { typing.push(mid - start); undo.push(end - mid); }
        }
        const median = values => values.sort((a, b) => a - b)[2].toFixed(1);
        return { rows, typing: median(typing), undo: median(undo) };
      });
    });
    for (const {rows, typing, undo} of times)
      console.log(name, rows, 'preceding paragraphs, 24 insertions', typing, 'ms, undo', undo, 'ms');
  } finally { await browser.close(); }
}

const compare = process.argv.includes('--history-timing') ? timeHistory :
  process.argv.includes('--timing') ? timeArrows : check;
const expected = await compare(await chromium.launch({ executablePath: process.env.CHROMIUM }), 'Chromium');
const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
try {
  const lines = createInterface({ input: host.stdout });
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  if (!endpoint) throw Error('No browser endpoint from host');
  const actual = await compare(await chromium.connectOverCDP(endpoint), 'Goose');
  if (expected) {
    let passed = 0;
    for (const [i, reference] of expected.entries()) {
      if (isDeepStrictEqual(actual[i], reference)) passed++;
      else console.error({ chromium: reference, goose: actual[i] });
    }
    console.log(passed + '/' + expected.length, 'editing results match Chromium');
    if (passed !== expected.length || actual.length !== expected.length) process.exitCode = 1;
  }
} finally { host.kill(); }
