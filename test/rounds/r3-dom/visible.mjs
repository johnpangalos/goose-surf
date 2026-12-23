// Visible cases of the r3 dom tasks. See test/rounds/run.mjs.
export default {
  'dom-editable-newlines': {
    'insertParagraph keeps the first line outside a block': `const d = html('<div contenteditable>ab</div>'); d.focus(); getSelection().collapse(d.firstChild, 1); document.execCommand('insertParagraph'); same(d.innerHTML, 'a<div>b</div>');`,
    'Enter in plaintext-only inserts a newline character': {
      body: `const d = html('<div contenteditable="plaintext-only">ab</div>'); d.focus(); getSelection().collapse(d.firstChild, 1);`,
      press: 'Enter',
      then: `same([$('div').innerHTML, $('div').textContent], ['a\\nb', 'a\\nb']);`,
    },
  },
  'dom-design-mode': {
    'typing inserts at the caret in a design mode document': {
      body: `document.body.innerHTML = '<p>ab</p>'; document.designMode = 'on'; getSelection().collapse($('p').firstChild, 2);`,
      press: 'c',
      then: `same($('p').textContent, 'abc');`,
    },
    'Backspace deletes and fires input': {
      body: `document.body.innerHTML = '<p>ab</p>'; document.designMode = 'on'; getSelection().collapse($('p').firstChild, 1); window.ev = []; document.body.addEventListener('input', e => ev.push(e.inputType));`,
      press: 'Backspace',
      then: `same([$('p').textContent, ev], ['b', ['deleteContentBackward']]);`,
    },
  },
  'dom-popup-close-name': {
    'close() closes a new popup at once': `const w = window.open(); need(w, 'no window'); w.close(); same(w.closed, true);`,
    'the popup has the name it was opened with': `const w = window.open('', 'abc'); same(w.name, 'abc');`,
  },
  'dom-track-loading': {
    'a default track written in markup loads and shows': `html('<video><track default src="data:text/vtt,WEBVTT%0A%0A00%3A00.000%20--%3E%2000%3A01.000%0Ahi%0A"></video>'); const t = $('track'); await until(() => t.readyState === 2); same([t.track.mode, t.track.cues.length, t.track.cues[0].text], ['showing', 1, 'hi']);`,
    'a track that cannot be fetched fires error': `html('<video><track default></video>'); const t = $('track'); let n = 0; t.onerror = () => n++; await wait(100); t.src = '/nope.vtt'; await until(() => t.readyState === 3 && n > 0);`,
  },
  'dom-vtt-cue-parsing': {
    'getCueAsHTML builds elements from cue tags': `const d = document.createElement('div'); d.append(new VTTCue(0, 1, '<v Bob><i>a</i> &amp; <c.x.y>b</c>').getCueAsHTML()); same(d.innerHTML, '<span title="Bob"><i>a</i> &amp; <span class="x y">b</span></span>');`,
    'cue settings in a file set the cue properties': {
      serve: { '/a.vtt': ['text/vtt', 'WEBVTT\n\n00:00.000 --> 00:01.500 line:0 position:10% align:start size:50% vertical:rl\nhi\n'] },
      body: `html('<video><track src="/a.vtt"></video>'); const t = $('track').track; t.mode = 'hidden'; await until(() => t.cues && t.cues.length); const c = t.cues[0]; same([c.line, c.position, c.align, c.size, c.vertical], [0, 10, 'start', 50, 'rl']);`,
    },
  },
  'dom-range-indeterminate-selectors': {
    'a date below min is out of range': `html('<input type="date" min="2020-02-01" value="2020-01-01">'); same([$('input').matches(':out-of-range'), $('input').matches(':in-range')], [true, false]);`,
    'radios of a group with none checked are indeterminate': `html('<input type="radio" name="a"><input type="radio" name="a">'); same(document.querySelectorAll(':indeterminate').length, 2); $('input').checked = true; same(document.querySelectorAll(':indeterminate').length, 0);`,
  },
};
