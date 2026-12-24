// Cases for the css tasks.
export default {
 "css-offset-path-geometry": {
  "distance along a path": "css('body{margin:0} #c{position:relative;left:30px;top:40px;width:200px;height:200px} #a{position:absolute;width:20px;height:10px}'); html('<div id=c><div id=a></div></div>'); const e=$('#a'); box(e); const at=v=>{e.style.cssText=v; const b=box(e); return [b.x,b.y,b.width,b.height].map(Math.round)}; same(at(\"offset-path:path(\\\"M 0 0 L 100 0 L 100 100\\\");offset-distance:25%\"), [70, 35, 20, 10]);",
  "a fixed offset-rotate": "css('body{margin:0} #c{position:relative;left:30px;top:40px;width:200px;height:200px} #a{position:absolute;width:20px;height:10px}'); html('<div id=c><div id=a></div></div>'); const e=$('#a'); box(e); const at=v=>{e.style.cssText=v; const b=box(e); return [b.x,b.y,b.width,b.height].map(Math.round)}; same(at(\"offset-path:path(\\\"M 0 0 L 100 0 L 100 100\\\");offset-distance:50px;offset-rotate:90deg\"), [75, 30, 10, 20]);",
 },
 "css-offset-path-shapes": {
  "a ray from the center": "css('body{margin:0} #c{position:relative;left:30px;top:40px;width:200px;height:200px} #a{position:absolute;width:20px;height:10px}'); html('<div id=c><div id=a></div></div>'); const e=$('#a'); box(e); const at=v=>{e.style.cssText=v; const b=box(e); return [b.x,b.y,b.width,b.height].map(Math.round)}; same(at(\"offset-path:ray(90deg);offset-distance:40px\"), [160, 135, 20, 10]);",
  "a polygon": "css('body{margin:0} #c{position:relative;left:30px;top:40px;width:200px;height:200px} #a{position:absolute;width:20px;height:10px}'); html('<div id=c><div id=a></div></div>'); const e=$('#a'); box(e); const at=v=>{e.style.cssText=v; const b=box(e); return [b.x,b.y,b.width,b.height].map(Math.round)}; same(at(\"offset-path:polygon(0 0, 100px 0, 100px 100px);offset-distance:50px;offset-rotate:0deg\"), [70, 35, 20, 10]);",
 },
 "css-view-transition-animations": {
  "default animations exist": "const R=document.documentElement; const start=async()=>{const t=document.startViewTransition(()=>{}); await t.ready; return t}; const pseudo=p=>document.getAnimations().filter(a=>a.effect.pseudoElement===p); html('<div id=a style=\"view-transition-name:x;width:50px;height:20px\">x</div>'); await start(); need(pseudo('::view-transition-old(root)').length>0,'old(root)'); need(pseudo('::view-transition-new(x)').length>0,'new(x)');",
  "finished waits for a page animation": "const R=document.documentElement; const start=async()=>{const t=document.startViewTransition(()=>{}); await t.ready; return t}; const pseudo=p=>document.getAnimations().filter(a=>a.effect.pseudoElement===p); html('<div id=a style=\"view-transition-name:x;width:50px;height:20px\">x</div>'); const t=await start(); const an=R.animate([{opacity:0},{opacity:1}],{duration:60000,pseudoElement:'::view-transition-new(root)'}); let done=false; t.finished.then(()=>done=true); await wait(400); same(done,false); document.getAnimations().forEach(a=>a.finish()); await until(()=>done);",
 },
 "css-position-interpolation": {
  "object-position to keywords": "const t=(p,a,b,at=500)=>{const an=e.animate([{[p]:a},{[p]:b}],{duration:1000,fill:'both'}); an.pause(); an.currentTime=at; const v=cs(e,p); an.cancel(); return v}; html('<div id=a>x</div>'); const e=$('#a'); same(t(\"objectPosition\",\"0 0\",\"right bottom\",500), \"50% 50%\");",
  "lengths to a keyword": "const t=(p,a,b,at=500)=>{const an=e.animate([{[p]:a},{[p]:b}],{duration:1000,fill:'both'}); an.pause(); an.currentTime=at; const v=cs(e,p); an.cancel(); return v}; html('<div id=a>x</div>'); const e=$('#a'); same(t(\"objectPosition\",\"10px 10px\",\"center\",500), \"calc(25% + 5px) calc(25% + 5px)\");",
 },
 "css-nesting-serialization": {
  "a child combinator": "const s=css(\".a{ > b{} i{} }\"); const r=s.sheet.cssRules[0]; same([r.cssRules[0].selectorText, r.cssRules[1].selectorText], [\"& > b\", \"& i\"]);",
  "& already there": "const s=css(\".a{ .d &{} &:focus{} + e, ~ f{} }\"); const r=s.sheet.cssRules[0]; same([...r.cssRules].map(x=>x.selectorText), [\".d &\", \"&:focus\", \"& + e, & ~ f\"]);",
 },
 "css-elements-from-point": {
  "below the parent": "css('body{margin:0} div{width:100px}'); const n=(x,y,d=document)=>d.elementsFromPoint(x,y).map(e=>e.id||e.localName).join(); html(\"<div id=o style=height:10px><div id=i style=height:50px></div></div>\"); same(n(5,30), \"i,html\");",
 },
};
