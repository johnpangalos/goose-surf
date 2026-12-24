// Visible cases for the round 1 dom tasks.
export default {
 'dom-media-volume-rate': {
  'starts at the defaults': `const v = document.createElement('video'); same([v.volume, v.muted, v.playbackRate, v.preservesPitch], [1, false, 1, true]);`,
  'changes fire events': `const a = new Audio(); const log = []; a.onvolumechange = () => log.push('v'); a.onratechange = () => log.push('r'); a.volume = 0.5; a.playbackRate = 2; same(log, []); await until(() => log.length === 2); same([log, a.volume, a.playbackRate], [['v', 'r'], 0.5, 2]);`,
 },
 'dom-media-network-state': {
  'empty element': `const v = html('<video></video>'); same([v.networkState, v.NETWORK_EMPTY, HTMLMediaElement.NETWORK_NO_SOURCE, v.error], [0, 0, 3, null]);`,
  'failing source child': `const v = document.createElement('video'); const s = document.createElement('source'); s.src = '/missing'; let failed = 0; s.onerror = () => failed++; v.append(s); document.body.append(v); await until(() => failed); await until(() => v.networkState === 3); same([failed, v.error], [1, null]);`,
 },
 'dom-fragment-popstate': {
  'setting the hash': `const log = []; onpopstate = e => log.push('pop ' + e.state + location.hash); onhashchange = () => log.push('hash'); location.hash = 'a'; log.push('after'); await until(() => log.includes('hash')); same(log, ['pop null#a', 'after', 'hash']);`,
  'clicking a link': `html('<a href="#b">b</a>'); let n = 0; addEventListener('popstate', () => n++); $('a').click(); await until(() => n); same([n, location.hash], [1, '#b']);`,
 },
 'dom-hidden-until-found-reveal': {
  'opens details around the target': `html('<details><summary>s</summary><p id=t>x</p></details>'); location.hash = 't'; await until(() => $('details').open);`,
  'reveals until-found': `const d = html('<div hidden=until-found><p id=t>x</p></div>'); same([d.hidden, cs(d, 'contentVisibility')], ['until-found', 'hidden']); let n = 0; d.addEventListener('beforematch', () => n++); location.hash = 't'; await until(() => !d.hasAttribute('hidden')); same(n, 1);`,
 },
 'dom-popover-tab-order': {
  'tab enters the popover': { body: `html('<button popovertarget=p>a</button><input id=z><div popover id=p><input id=i></div>'); $('button').click(); $('button').focus();`, press: 'Tab', then: `same(document.activeElement.id, 'i');` },
  'tab leaves to what follows the invoker': { body: `html('<button popovertarget=p>a</button><input id=z><div popover id=p><input id=i></div>'); $('button').click(); $('#i').focus();`, press: 'Tab', then: `same(document.activeElement.id, 'z');` },
 },
 'dom-number-input-typing': {
  'a letter is not typed': { body: `const i = html('<input type=number>'); i.focus(); window.inputs = 0; i.oninput = () => inputs++;`, press: 'a', then: `same([$('input').value, inputs, $('input').validity.badInput], ['', 0, false]);` },
  'mixed text keeps the digits': `const i = html('<input type=number>'); i.focus(); document.execCommand('insertText', false, 'a1b2'); same(i.value, '12');`,
 },
};
