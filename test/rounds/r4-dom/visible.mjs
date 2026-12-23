// Cases of round r4, area dom.
export default {
 "dom-focus-fixup": {
  "disabling the focused button moves focus to the body": "html('<button>a</button>'); const e=$('button'); e.focus(); same(document.activeElement,e,'focused first'); e.disabled=true; await frames(); await wait(50); same(document.activeElement.tagName,'BODY'); ",
  "display:none on an ancestor moves focus to the body": "html('<div><input></div>'); const e=$('input'); e.focus(); same(document.activeElement,e,'focused first'); $('div').style.display='none'; await frames(); await wait(50); same(document.activeElement.tagName,'BODY'); "
 },
 "dom-search-escape": {
  "Escape clears a search field and fires input then search": {
   "body": "html('<input type=search value=ab>'); $('input').focus(); window.l=[]; $('input').oninput=()=>l.push('input'); $('input').addEventListener('search',()=>l.push('search'))",
   "press": "Escape",
   "then": "await wait(50); same($('input').value,''); same(l,['input','search'])"
  }
 },
 "dom-web-audio-graph": {
  "an oscillator connects through a gain to the destination": "const c=new AudioContext();const o=c.createOscillator(), g=c.createGain(); same([o.type,o.frequency.value,g.gain.value],['sine',440,1]); need(o.connect(g)===g); need(g.connect(c.destination)===c.destination); o.start(); o.stop(c.currentTime+1); await c.close(); same(c.state,'closed')",
  "createBuffer gives a zeroed buffer": "const c=new AudioContext();const b=c.createBuffer(2,100,8000); same([b.numberOfChannels,b.length,b.sampleRate,b.duration],[2,100,8000,0.0125]); same(b.getChannelData(1)[99],0)"
 },
 "dom-web-audio-offline": {
  "a buffer source through a gain renders scaled samples": "const c=new OfflineAudioContext(1,6,8192); const buf=(...chs)=>{const b=c.createBuffer(chs.length,chs[0].length,8192); chs.forEach((d,i)=>b.copyToChannel(Float32Array.from(d),i)); return b}; const src=b=>{const s=c.createBufferSource(); s.buffer=b; return s}; const out=async(i=0)=>Array.from((await c.startRendering()).getChannelData(i),v=>Math.round(v*1000)/1000);const s=src(buf([.5,.5,-.5,.25])), g=c.createGain(); g.gain.value=.5; s.connect(g).connect(c.destination); s.start(); same(await out(),[.25,.25,-.25,.125,0,0])"
 },
 "dom-list-indent": {
  "indent of the only item nests the list": "html('<div contenteditable><ul><li>ab</li></ul></div>'); $('div').focus(); const t=[...$('div').querySelectorAll('li')]; getSelection().collapse(t[0].firstChild,1); document.execCommand('indent'); same($('div').innerHTML,'<ul><ul><li>ab</li></ul></ul>')",
  "outdent of the last item leaves bare text": "html('<div contenteditable><ul><li>ab</li><li>cd</li></ul></div>'); $('div').focus(); const t=[...$('div').querySelectorAll('li')]; getSelection().collapse(t[1].firstChild,1); document.execCommand('outdent'); same($('div').innerHTML,'<ul><li>ab</li></ul>cd')"
 },
 "dom-caret-range-from-point": {
  "it gives a collapsed range in the text under the point": "html('<p style=\"font:20px/20px monospace\">hello world</p>'); const at=(node,i)=>{const r=document.createRange(); r.setStart(node,i); r.setEnd(node,i+1); const b=r.getBoundingClientRect(); return [b.left+1,b.top+b.height/2]}; const t=$('p').firstChild; const r=document.caretRangeFromPoint(...at(t,2)); need(r instanceof Range); same([r.startContainer===t,r.startOffset,r.collapsed],[true,2,true])"
 }
};
