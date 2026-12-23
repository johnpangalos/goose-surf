// Cases the worker sees.
export default {
'dom-clipboard-events': {
 'Control+C and Control+V fire events and move the text': {
  body: `const d=html('<div><input id=a value=hello><input id=b></div>'); window.l=[]; document.addEventListener('copy',e=>l.push(e.type)); document.addEventListener('paste',e=>l.push(e.type+':'+e.clipboardData.getData('text/plain'))); $('#a').focus(); $('#a').select(); document.execCommand('copy'); $('#b').focus()`,
  press: 'Control+v',
  then: `same(l,['copy','paste:hello']); same($('#b').value,'hello')`,
 },
 'a cancelled copy puts its own data on the clipboard': {
  body: `const i=html('<input value=abc>'); i.focus(); i.select(); window.l=[]; document.addEventListener('copy',e=>{l.push(e.clipboardData instanceof DataTransfer); e.clipboardData.setData('text/plain','Q'); e.preventDefault()},{once:true}); document.execCommand('copy'); i.value=''; i.addEventListener('paste',e=>l.push(e.clipboardData.getData('text/plain')))`,
  press: 'Control+v',
  then: `same(l,[true,'Q']); same($('input').value,'Q')`,
 },
},
'dom-select-typeahead': {
 'a letter selects the next matching option and fires input and change': {
  body: `html('<select><option>x<option>bar<option>baz</select>').focus(); window.l=[]; $('select').oninput=()=>l.push('input'); $('select').onchange=()=>l.push('change')`,
  press: 'b',
  then: `same([$('select').value,l],['bar',['input','change']])`,
 },
},
'dom-date-time-keys': {
 'ArrowUp steps the month and fires input and change': {body:`html('<input type=date value=2020-05-05>').focus(); window.l=[]; for(const t of ['input','change']) $('input').addEventListener(t,()=>l.push(t))`,press:'ArrowUp',then:`same([$('input').value,l],['2020-06-05',['input','change']])`},
 'a letter never becomes the value': {body:`html('<input type=date>').focus(); window.l=[]; for(const t of ['input','change']) $('input').addEventListener(t,()=>l.push(t))`,press:'a',then:`same($('input').value,'')`},
},
'dom-focus-shadow-hosts': {
 'a delegating host matches :focus': `const h=html('<div></div>'); const r=h.attachShadow({mode:'open',delegatesFocus:true}); r.innerHTML='<input>'; h.focus(); same([r.activeElement===r.firstChild,document.activeElement===h,h.matches(':focus'),h.matches(':focus-within')],[true,true,true,true])`,
 'autofocus wins and disabled ones are skipped': `const h=html('<div></div>'); const r=h.attachShadow({mode:'open',delegatesFocus:true}); r.innerHTML='<input disabled><input id=b><input id=c autofocus>'; h.focus(); same(r.activeElement&&r.activeElement.id,'c')`,
},
'dom-iframe-removal-pagehide': {
 'remove() fires pagehide and then hides the document': `const f=await frame('/a'); const w=f.contentWindow; const l=[]; w.addEventListener('pagehide',e=>l.push(['pagehide',e.persisted,e.isTrusted])); w.document.addEventListener('visibilitychange',()=>l.push([w.document.visibilityState])); f.remove(); same(l,[['pagehide',false,true],['hidden']])`,
 'navigating the frame fires pagehide': `const f=await frame('/a'); let n=0; f.contentWindow.addEventListener('pagehide',()=>n++); const p=new Promise(r=>f.onload=r); f.src='/b'; await p; same(n,1)`,
},
'dom-media-wav-audio': {
 'a WAV blob loads, plays and ends': `const n=800,b=new ArrayBuffer(44+n*2),v=new DataView(b); const s=(o,t)=>[...t].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0))); s(0,'RIFF'); v.setUint32(4,36+n*2,true); s(8,'WAVEfmt '); v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true); v.setUint32(24,8000,true); v.setUint32(28,16000,true); v.setUint16(32,2,true); v.setUint16(34,16,true); s(36,'data'); v.setUint32(40,n*2,true); const a=new Audio(URL.createObjectURL(new Blob([b],{type:'audio/wav'}))); await new Promise((r,j)=>{a.onloadedmetadata=r; a.onerror=()=>j(new Error('CHECK load failed'))}); same(a.duration,0.1); await a.play(); await until(()=>a.ended); same([a.paused,a.currentTime],[true,0.1])`,
 'canPlayType knows WAV': `const a=new Audio(); need(a.canPlayType('audio/wav')!=='','wav'); same(a.canPlayType('audio/wav; codecs=1'),'probably')`,
},
};
