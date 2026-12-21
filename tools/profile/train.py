"""Collect execution counts from independent, deterministic offline pages."""

import base64
import json
from pathlib import Path
import subprocess
import sys


engine, assets = (Path(arg).resolve() for arg in sys.argv[1:])
work = engine.parent


def capture(name, html, *actions):
    """Render a fresh page. Each action is a JS expression or a PNG capture."""
    requests = [dict(t="commit", url="https://fixture.invalid/",
                     html="<!doctype html><meta charset=utf-8>" + html,
                     metrics=dict(width=812, height=512, deviceScaleFactor=1))]
    for i, action in enumerate(actions, 1):
        call = (dict(method="Runtime.evaluate", params=dict(expression=action, returnByValue=True))
                if action else dict(method="Page.captureScreenshot", params=dict(format="png")))
        requests.append(dict(t="cdp", id=i, **call))
    data = ''.join(json.dumps(r, separators=(',', ':')) + '\n' for r in requests)
    with (work / f"run-{name}.profraw").open("wb") as profile:
        result = subprocess.run([engine, assets], cwd=work, input=data.encode(), stdout=subprocess.PIPE,
                                stderr=profile, timeout=120, check=True)
    records = [json.loads(line) for line in result.stdout.splitlines()]
    replies = {item["id"]: item for item in records if "id" in item}
    for i, action in enumerate(actions, 1):
        reply = replies.get(i, {}).get("result", {})
        if not reply or "exceptionDetails" in reply or (not action and not reply.get("data")):
            raise RuntimeError(f"Training page {name} failed on action {i}")


capture("empty", '<title>Start</title><body>Browser session', "document.title")

orders = ''.join(
    f'<article><h3>Station {i}</h3><span class="tag">Departed</span> <b>{i%41}</b> remaining'
    f'<br><a href="#{i}">See details of order {i*i+71}</a></article>'
    for i in range(106)
)
capture("catalog", """
<style>
  body {margin:0;color:#122030;background:#f8efe9;font:14px/1.5 sans-serif}
  header {font-weight:bold;padding:11px 20px;background:#036099;color:white}
  main {display:grid;grid-template-columns:repeat(auto-fill,minmax(182px,1fr));gap:7px;padding:8px}
  article {padding:9px;border-radius:6px;border:1px solid #aac;background:white}
  main b {color:#9462c6}
  main .tag {font-size:12px;padding:3px 8px}
  article:nth-child(even) .tag {background:#ffe5cb}
  a:link {color:inherit}
  h3 {margin:0 0 .4em;font-size:17px}
</style>
<header>Shipped orders</header><main>""" + orders + "</main>",
        None, "document.querySelectorAll('article')[6].getBoundingClientRect().width",
        "document.querySelector('main').style.gridTemplateColumns='repeat(3,1fr)'", None)

capture("directory", """
<style>
  body {font-family:Arial}
  .bar {display:flex;align-items:center;padding:1em;border-bottom:1px solid #ccc}
  .bar>.amount {margin-left:auto;background:#bbffcc}
  #list .bar.active {background:#eee}
  input {width:50%}
</style>
<input placeholder=Search><section id=list></section>
<script>
  const data = Array.from({length:168}, (_,i) => ({
    label:'Record '+(i*41%169), amount:i%23, key:'p'+i, active:i%3===0
  }));
  let selected = new Set(data.filter(x=>x.active).map(x=>x.key));
  const list = document.querySelector('#list');
  function render() {
    const nodes = data.map(({label,amount,key}) => {
      const row = document.createElement('div');
      row.className = 'bar'+(selected.has(key)?' active':'');
      row.dataset.key = key;
      row.innerHTML = '<strong>'+label+'</strong><span class=amount>'+amount+'</span>';
      return row;
    });
    list.replaceChildren(...nodes);
    return nodes.length;
  }
  render();
</script>""", None, "selected=new Set(data.filter(x=>x.amount>10).map(x=>x.key));render()", None,
        "Array.from(list.querySelectorAll('.active>.amount'),s=>s.textContent).join(',').length")

capture("editor", """
<article contenteditable><h2>Notes</h2><p>Items <em>ready</em></p></article><aside></aside>
<script>
  const p = document.querySelector('p');
  const range = new Range();
  range.selectNodeContents(p);
  const onChange = new MutationObserver(records => {
    document.querySelector('aside').textContent = String(records.length);
  });
  onChange.observe(p,{subtree:true,characterData:true,childList:true});
  for (let i=0; i<157; ++i) {
    const tag = document.createElement('span');
    tag.textContent = ' word '+i;
    p.append(tag);
    tag.className = 'normal';
    if (i%11 === 5) tag.remove();
  }
  const template = document.createElement('template');
  template.innerHTML = '<section><p>Message</p></section>';
  document.body.append(template.content.cloneNode(true));
</script>""", "range.toString().length", None)

capture("compute", "<title>Signals</title><main></main>", r"""(()=>{
  const output = new Map();
  for (let n=0; n<16; n++) {
    const data = Array.from({length:220}, (_,i)=>({id:i,name:'entry '+(i%29),size:((i*n+1)*31)%53}));
    const stored = new Map();
    for (const {name,size} of JSON.parse(JSON.stringify(data)))
      stored.set(name,size+(stored.get(name)||0));
    const sorted = [...stored].sort((a,b)=>a[1]-b[1]).map(([a,b])=>a+': '+b);
    output.set(n,sorted.join(', ').replace(/entry (\d+)/g,'#$1'));
  }
  document.querySelector('main').textContent = output.get(2);
  return output.size;
})()""", None)

capture("pixels", """
<canvas width=500 height=300></canvas>
<svg width=120 height=160><rect width="40" height="40" rx="5" fill="red"/>
<circle cx="70" cy="64" r="48" fill="#117755"/></svg>
<script>
  function paint(z) {
    const ctx = document.querySelector('canvas').getContext('2d');
    const a = new Uint8ClampedArray(128*64*4);
    for (let i=0; i<a.length; i+=4) {
      a[i]=i%192; a[i+1]=z+i%93; a[i+2]=185; a[i+3]=255;
    }
    ctx.putImageData(new ImageData(a,128,64),30,z);
    for (let k=0; k<60; k++) {
      ctx.fillStyle = 'rgb('+k*3+', 135, 205)';
      ctx.fillRect((k*47)%450,(k*53)%240,17,12);
    }
    return z;
  }
</script>""", "paint(3)", None, "paint(40)", None)

cards = ''.join(f'<figure>Section {i}<br>view</figure>' for i in range(52))
capture("motion", """
<style>
  section {display:flex;flex-wrap:wrap;gap:12px}
  figure {padding:6px;margin:2px;box-shadow:0 2px 6px #0002;color:white;
          background:linear-gradient(26deg,#375ca8,#957acb);border-radius:8px}
</style>
<section>""" + cards + """</section>
<script>
  const nodes = [...document.querySelectorAll('figure')];
  function slide(i) {
    nodes.forEach((v,j) => {
      if (j%4 === 0) {
        v.style.transform = 'translate('+i+'px,'+j%5+'px)';
        v.style.opacity = 0.6+i/60;
      }
    });
    return i;
  }
</script>""", *(step for i in range(3, 16, 3) for step in (f"slide({i})", None)))

capture("frames", '<body><iframe srcdoc="<b>One</b>"></iframe><iframe srcdoc="<p>Two</p>"></iframe>',
        "Array.from(document.querySelectorAll('iframe'),f=>{const w=f.contentWindow;if(!(w.eval('[]') instanceof w.Array)||w.eval('[]') instanceof Array)throw new Error('realm mismatch');return w.String('ready');})", None)

capture("table", """
<table><thead><tr><th>Name</th><th>Quantity</th><th>Price</th></tr></thead><tbody></tbody></table>
<script>
  customElements.define('file-item', class extends HTMLElement {
    connectedCallback() { this.attachShadow({mode:'open'}).innerHTML='<slot></slot> · <em>new</em>'; }
  });
  for (let i=1; i<=38; ++i) {
    const row = document.querySelector('tbody').insertRow();
    row.insertCell().innerHTML = '<file-item>File '+i+'</file-item>';
    row.insertCell().textContent = i;
    row.insertCell().textContent = (5.25*i).toFixed(2);
  }
</script>""", "document.querySelectorAll('file-item').length", None)

capture("lists", "<main></main>", """(()=>{
  let x=19, y=22, groups=new Map(), values=[];
  for (let i=1; i<=1750; ++i) {
    x=(x*17+y)%1651;
    y=(x+y+5)%2879;
    values.push([i,x,y]);
    if (!groups.has(x)) groups.set(x,[]);
    groups.get(x).push(i);
  }
  let sum = 0;
  for (const k of groups.keys()) sum += groups.get(k).reduce((a,b)=>a+b,0);
  for (let i=0; i<4; i++) {
    const buf = new Float64Array(values.map(t=>t[i%3]));
    sum += buf.reduce((a,b)=>a+b,0);
  }
  return sum;
})()""")

kernel = base64.b64encode((work/'pixels.wasm').read_bytes()).decode('ascii')
capture("wasm", "<p>Signals</p>", """(()=>{
  const bytes = Uint8Array.from(atob('""" + kernel + """'),ch=>ch.charCodeAt(0));
  const mod = new WebAssembly.Module(bytes);
  const fail = () => { throw new Error('unexpected I/O'); };
  const imports = {goose:{}};
  for (const {module,name} of WebAssembly.Module.imports(mod)) imports[module][name]=fail;
  const kernel = new WebAssembly.Instance(mod,imports).exports;
  kernel._start();
  const value = kernel.adjust(65000,124);
  if (value !== 8225613) throw new Error('unexpected sum '+value);
  return value;
})()""")

capture("badges", """
<style>
  body {background:#e8eff9;margin:0}
  div {position:absolute;background:linear-gradient(50deg,#68daff,#3b6b9f);
       padding:14px;color:#213452;font:13px Arial;border-radius:20px;box-shadow:0 3px 4px #121f2326}
  div:nth-child(odd) {background:#fee79f}
  div span {color:white;background:#202733aa;margin-left:4px;padding:2px 6px;border-radius:8px}
</style>
<body><script>
  const badges = Array.from({length:18},(_,i)=>{
    const box=document.body.appendChild(document.createElement('div'));
    box.innerHTML='Board <span>'+(i+1)+'</span>';
    box.style.left=(20+109*(i%6))+'px';
    box.style.top=(22+91*Math.trunc(i/6))+'px';
    const motion=box.animate([{transform:'translate(2px,2px) rotate(0deg)',opacity:0.6},
                             {transform:'translate(23px,39px) rotate(42deg)',opacity:1}],
                             {duration:1000,fill:'both'});
    motion.pause();
    return motion;
  });
</script>""", *(step for i in (31,82,129,231,342,455)
               for step in (f'badges.forEach((v,j)=>v.currentTime={i}+j*29)', None)))

# Full-viewport screenshot workloads (CSS variables, partial repaints, effects, canvas).
def capture_sized(name, width, height, html, *actions):
    requests = [dict(t="commit", url="https://fixture.invalid/",
                     html="<!doctype html><meta charset=utf-8>" + html,
                     metrics=dict(width=width, height=height, deviceScaleFactor=1))]
    for i, action in enumerate(actions, 1):
        call = (dict(method="Runtime.evaluate", params=dict(expression=action, returnByValue=True))
                if action else dict(method="Page.captureScreenshot", params=dict(format="png")))
        requests.append(dict(t="cdp", id=i, **call))
    data = ''.join(json.dumps(r, separators=(',', ':')) + '\n' for r in requests)
    with (work / f"run-{name}.profraw").open("wb") as profile:
        result = subprocess.run([engine, assets], cwd=work, input=data.encode(), stdout=subprocess.PIPE,
                                stderr=profile, timeout=120, check=True)
    records = [json.loads(line) for line in result.stdout.splitlines()]
    replies = {item["id"]: item for item in records if "id" in item}
    for i, action in enumerate(actions, 1):
        reply = replies.get(i, {}).get("result", {})
        if not reply or "exceptionDetails" in reply or (not action and not reply.get("data")):
            raise RuntimeError(f"Training page {name} failed on action {i}")

vars_css = ''.join(f'--v{i}:{i+1}px;' for i in range(250))
rows_html = ''.join(f'<div class="row"><span>Item {i}</span><b>Details</b></div>' for i in range(500))
capture_sized("rows", 1280, 800, f"""
<style>
  :root{{{vars_css}}}body{{margin:0;font:14px Arial}}
  main{{width:720px}}.row{{height:var(--v23);background:#eee}}
  .row:nth-child(odd){{background:#ddd}}
  .row span{{display:inline-block;width:var(--v179)}}
  .row b{{color:#145}} .row.selected{{height:32px}}
</style><main>{rows_html}</main>""",
    "document.querySelector('main').offsetHeight",
    "(()=>{const m=document.querySelector('main');let t=0;for(let j=0;j<20;j++){m.firstElementChild.className=j%2?'row':'row selected';t+=m.offsetHeight;}return t;})()",
    "(()=>{const m=document.querySelector('main');const l=m.lastElementChild;let t=0;for(let j=0;j<10;j++){m.style.width=j%2?'720px':'744px';t+=l.offsetWidth+m.offsetHeight;}return t;})()",
    None)

capture_sized("effects", 1280, 800, """
<style>
  body{margin:0;background:#112139;font:14px Arial;color:#fff}
  .card{position:absolute;width:140px;height:80px;border-radius:12px;
        background:linear-gradient(135deg,#2a5298,#1e3c72);box-shadow:0 4px 12px #0006;
        padding:10px;filter:drop-shadow(0 2px 4px #0005)}
  .glass{position:absolute;top:40px;width:160px;height:90px;background:#ffffff22;
         backdrop-filter:blur(6px);border-radius:10px}
</style><body><script>
  window.anims = [];
  for (let i=0; i<32; i++) {
    const d = document.createElement('div');
    d.className = 'card'; d.textContent = 'Card ' + i;
    d.style.left = (20 + (i%8)*155) + 'px'; d.style.top = (20 + Math.floor(i/8)*120) + 'px';
    document.body.append(d);
    if (i < 8) {
      const a = d.animate([{transform:'translateX(0px)'},{transform:'translateX(80px)'}],{duration:1000,fill:'both'});
      a.pause(); window.anims.push(a);
    }
  }
  for (let i=0; i<3; i++) {
    const g = document.createElement('div'); g.className = 'glass'; g.style.left = (100 + i*320) + 'px';
    document.body.append(g);
  }
</script>""", *(step for f in range(5) for step in (f"window.anims.forEach((a,i)=>a.currentTime={f*50}+10*i)", None)))

capture_sized("canvasbar", 1280, 800, """
<style>body{margin:0;background:#112139}canvas{display:block}</style>
<canvas id=c width=1280 height=800></canvas>
<script>
  const ctx = document.getElementById('c').getContext('2d');
  window.drawBar = f => {
    ctx.fillStyle = '#112139'; ctx.fillRect(0, 0, 1280, 800);
    ctx.fillStyle = '#22bcaa'; ctx.fillRect(60 + f*18, 60, 120, 60);
    ctx.fillRect(840, 60, 120, 60);
    return f;
  };
</script>""", *(step for f in range(5) for step in (f"window.drawBar({f})", None)))

capture_sized("paint_cards", 1280, 800, """
<style>
  body{margin:0;background:#112139;font:14px Arial;color:#fff}
  .card{position:absolute;width:140px;height:96px;border-radius:10px;
        background:linear-gradient(145deg,#2a5298,#1e3c72);box-shadow:0 3px 8px #0005;padding:8px}
  .badge{display:inline-block;padding:2px 6px;border-radius:6px;background:#22bcaa;color:#0b172a;font-weight:bold}
</style><body><script>
  window.anims = [];
  for (let i=0; i<24; i++) {
    const d = document.createElement('div'); d.className = 'card';
    d.style.left = (20 + (i%6)*200) + 'px'; d.style.top = (20 + Math.floor(i/6)*130) + 'px';
    d.innerHTML = '<span class=badge>#'+i+'</span><div>Card '+i+'</div>';
    if (i === 10) {
      const cv = document.createElement('canvas'); cv.width = 56; cv.height = 23;
      d.append(cv); window.chart = cv.getContext('2d');
    }
    document.body.append(d);
    if (i < 10) {
      const a = d.animate([{transform:'translate(0px,0px) rotate(0deg)',opacity:0.75},
                           {transform:'translate(90px,18px) rotate(12deg)',opacity:1}],
                           {duration:1000,fill:'both'});
      a.pause(); window.anims.push(a);
    }
  }
</script>""", *(step for f in range(6) for step in (
    f"window.chart.clearRect(0,0,56,23);window.chart.fillStyle={f}%2?'orange':'lime';window.chart.fillRect({f},1,24,16);window.anims.forEach((a,i)=>a.currentTime={f*50}+10*i)",
    None,
)))

# Exercise Playwright's standard CDP session lifecycle so those handlers stay
# out of .text.unlikely / .text.split.
def capture_playwright_cdp():
    doc_html = (
        f'<!doctype html><style>:root{{{vars_css}}}body{{margin:0;font:14px Arial}}'
        f'main{{width:720px}}.row{{height:var(--v23);background:#eee}}'
        f'.row:nth-child(odd){{background:#ddd}}.row span{{display:inline-block;width:var(--v179)}}'
        f'.row b{{color:#145}}</style><main>{rows_html}</main>'
    )
    requests = [
        dict(t="commit", url="about:blank", html="", metrics=dict(width=1280, height=800, deviceScaleFactor=1)),
        dict(t="cdp", id=1, method="Page.enable", params={}),
        dict(t="cdp", id=2, method="Runtime.enable", params={}),
        dict(t="cdp", id=3, method="Emulation.setDeviceMetricsOverride",
             params=dict(width=1280, height=800, deviceScaleFactor=1, mobile=False)),
        dict(t="cdp", id=4, method="Runtime.evaluate",
             params=dict(expression="({ evaluate(fn, arg) { return eval(fn)(arg); } })", returnByValue=False)),
        dict(t="cdp", id=5, method="Runtime.evaluate",
             params=dict(expression=f"document.open();document.write({json.dumps(doc_html)});document.close();document.querySelector('main').offsetHeight",
                         returnByValue=True)),
        dict(t="cdp", id=6, method="Page.getLayoutMetrics", params={}),
        dict(t="cdp", id=7, method="Page.captureScreenshot",
             params=dict(format="png", clip=dict(x=0, y=0, width=1280, height=800, scale=1))),
    ]
    data = ''.join(json.dumps(r, separators=(',', ':')) + '\n' for r in requests)
    with (work / "run-pwcdp.profraw").open("wb") as profile:
        result = subprocess.run([engine, assets], cwd=work, input=data.encode(), stdout=subprocess.PIPE,
                                stderr=profile, timeout=120, check=True)
    records = [json.loads(line) for line in result.stdout.splitlines()]
    replies = {item["id"]: item for item in records if "id" in item}
    obj_id = replies.get(4, {}).get("result", {}).get("result", {}).get("objectId")
    if not obj_id or not replies.get(7, {}).get("result", {}).get("data"):
        raise RuntimeError("Training page pwcdp failed")
    # Also train Runtime.callFunctionOn on an object handle.
    requests2 = requests[:5] + [
        dict(t="cdp", id=8, method="Runtime.callFunctionOn",
             params=dict(objectId=obj_id, functionDeclaration="function(x){return this.evaluate('a=>a+1', x);}",
                         arguments=[dict(value=41)], returnByValue=True)),
    ]
    data2 = ''.join(json.dumps(r, separators=(',', ':')) + '\n' for r in requests2)
    with (work / "run-pwcall.profraw").open("wb") as profile:
        result2 = subprocess.run([engine, assets], cwd=work, input=data2.encode(), stdout=subprocess.PIPE,
                                 stderr=profile, timeout=120, check=True)
    replies2 = {item["id"]: item for item in (json.loads(l) for l in result2.stdout.splitlines()) if "id" in item}
    if replies2.get(8, {}).get("result", {}).get("result", {}).get("value") != 42:
        raise RuntimeError("Training page pwcall failed")

capture_sized("band_cards", 1280, 800, """
<style>
  body{margin:0;background:#f0f4f8;font:13px Arial}
  section{display:flex;flex-wrap:wrap;gap:12px;padding:16px}
  .card{width:180px;padding:10px;border-radius:8px;background:#fff;box-shadow:0 2px 6px #0002;border:1px solid #d0d8e0}
  .card h3{margin:4px 0;font-size:14px;color:#1d4ed8}
</style><section>""" + "".join(
    f'<article class="card" id="c{i}"><h3>Card {i}</h3><p>Metric {(i*7)%100}%</p></article>' for i in range(36)
) + "</section>",
    None,
    "document.querySelector('#c0 h3').textContent='Card 0 updated'",
    None,
    "document.querySelector('#c12').style.background='#fef3c7'",
    None,
)

capture_sized("collapse_table", 1280, 800, """
<style>
  body{margin:0;padding:12px;background:#fff;font:14px Arial}
  table{border-collapse:collapse;width:100%}
  th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}
  tr:nth-child(even) td{background:#f8fafc}
</style><table><thead><tr><th>ID</th><th>Name</th><th>Value</th></tr></thead><tbody>""" + "".join(
    f'<tr id="r{i}"><td>#{i}</td><td>Row {i}</td><td>{i*17}</td></tr>' for i in range(40)
) + "</tbody></table>",
    None,
    "document.querySelector('#r3 td:nth-child(3)').textContent='9999'",
    None,
)

capture_playwright_cdp()
