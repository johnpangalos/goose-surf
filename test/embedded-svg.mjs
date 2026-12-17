// Probe the original WPT pages after their load-time style changes. The WPT
// runner separately checks all pixels against the unmodified references.
// Run with KS_HOST=out/ks-serve, the Node host (default), or --chromium.
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const deps = process.env.KITESURF_TEST_DEPS ?? join(homedir(),'.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');
const root = join(process.env.WPT_SRC ?? join(homedir(),'.cache/kitesurf-wpt/src'),'css/css-images');
const server = createServer(async (req,res) => {
  const file = req.url.slice(1);
  if (!/^(?:object-(?:fit|view-box)-[\w-]+\.html|support\/(?:[\w-]+\.svg|testHelper\.js))$/.test(file))
    return res.writeHead(404).end();
  try {
    const data = await readFile(join(root,file));
    res.setHeader('content-type',file.endsWith('.html') ? 'text/html' : file.endsWith('.svg') ? 'image/svg+xml' : 'text/javascript');
    res.end(data);
  } catch { res.writeHead(404).end(); }
});

// Full SVG viewports relative to the content box, before clipping. For
// crops these are the positions and sizes of the objects on the ref pages.
const cases = new Map([
  ['object-fit-change-svg-001o', [[42,46,16,8],[0,0,100,50]]],
  ['object-view-box-embedded-svg-dynamic-change', [[8,0,64,32],[0,-2,48,24],[16,12,16,8]]],
  ['object-view-box-fit-contain-svg-object', [[0,-25,50,100],[0,-50,50,100],[25,25,100,200]]],
  ['object-view-box-fit-cover-svg-object', [[-5,-50,50,100],[0,-50,50,100],[-25,-100,100,200]]],
  ['object-view-box-fit-fill-svg-object', [[0,-50,50,100],[10,-40,50,100],[0,-100,50,200],
    [0,0,50,100],[10,10,50,100],[0,0,25,50],[0,50,50,100],[0,50,50,100]]]
]);
for (const fit of ['fill','contain','cover','none','scale-down']) {
  for (let i=1;i<=6;i++) {
    // The third and fourth resources have a viewBox but no natural lengths.
    const expected = [];
    for (const [w,h] of [[48,32],[32,48],[8,8]]) {
      const [x,y] = i%2 ? [16,8] : [8,16];
      const contain = Math.min(w/x,h/y);
      const natural = i===3 || i===4 ? contain : 1;
      const scale = {contain,cover:Math.max(w/x,h/y),none:natural,'scale-down':Math.min(natural,contain)}[fit];
      const width = fit==='fill' ? w : x*scale, height = fit==='fill' ? h : y*scale;
      const a = w-width, b = h-height;
      for (const [left,top] of [[a,0],[0,b],[a/4,b/4],[a-2,b-1],[a/2,3],[a*.75,b/2],[a/2,b/2]])
        expected.push([left,top,width,height]);
    }
    for (const suffix of ['e','o']) cases.set(`object-fit-${fit}-svg-00${i}${suffix}`,expected);
  }
}

async function probe(page,name,expected) {
  await page.goto('http://127.0.0.1:'+server.address().port+'/'+name+'.html');
  await page.waitForFunction(()=>!document.documentElement.classList.contains('reftest-wait'));
  const boxes = await page.evaluate(()=>{
    window.hits = [];
    return Array.from(document.querySelectorAll('object,embed'),(el,i)=>{
      const doc = el.getSVGDocument(), r = el.getBoundingClientRect(), style = getComputedStyle(el);
      const x = el.clientLeft + parseFloat(style.paddingLeft), y = el.clientTop + parseFloat(style.paddingTop);
      const svg = doc.documentElement.getBoundingClientRect();
      doc.addEventListener('pointerdown', e=>hits.push([i,e.clientX,e.clientY]));
      el.addEventListener('pointerdown', ()=>hits.push([i]));
      return [r.x+x,r.y+y,r.width-2*x,r.height-2*y,doc.defaultView.innerWidth,doc.defaultView.innerHeight,svg.width,svg.height];
    });
  });
  if (boxes.length !== expected.length) throw Error(name+' has '+boxes.length+' embedded documents');
  let sizes = 0;
  const points = [];
  for (const [i,[ox,oy,w,h,vw,vh,rw,rh]] of boxes.entries()) {
    const [x,y,width,height] = expected[i];
    if (vw===width && vh===height && rw===width && rh===height) sizes++;
    // Send real page input through the frame boundary. Probe the visible
    // intersection and one uncovered point if the image leaves a gap.
    const l=Math.max(0,x), t=Math.max(0,y), r=Math.min(w,x+width), b=Math.min(h,y+height);
    if (l<r && t<b) {
      const u=Math.floor((l+r)/2), v=Math.floor((t+b)/2);
      await page.mouse.click(ox+u,oy+v);
      points.push([i,u-x,v-y]);
    }
    const gap = [[1,1],[w-1,1],[1,h-1],[w-1,h-1]].find(([u,v])=>u<l||u>=r||v<t||v>=b);
    if (gap) {
      await page.mouse.click(ox+gap[0],oy+gap[1]);
      points.push([i]);
    }
  }
  const hits = await page.evaluate(()=>hits);
  const correct = points.filter((p,i)=>p.length===hits[i]?.length && p.every((v,k)=>Math.abs(v-hits[i][k])<0.01)).length;
  if (hits.length!==points.length) throw Error(name+' delivered '+hits.length+' events for '+points.length+' clicks');
  return [sizes,boxes.length,correct,points.length];
}

let host, browser;
try {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  if (process.argv.includes('--chromium')) browser=await chromium.launch({executablePath:process.env.CHROMIUM,chromiumSandbox:true});
  else {
    const native=process.env.KS_HOST;
    host=spawn(native || process.execPath,[...(native?[]:[fileURLToPath(new URL('../host/ks-serve.mjs',import.meta.url))]),'--port','0'],{stdio:['ignore','pipe','inherit']});
    const line=await new Promise(resolve=>host.stdout.once('data',d=>resolve(String(d))));
    browser=await chromium.connectOverCDP(/ws:\S+/.exec(line)[0]);
  }
  const page=await browser.newPage({viewport:{width:800,height:600}});
  console.log('file\tsizes matched\tdocuments\tinput matched\tclicks');
  for (const [name,expected] of cases) {
    const result=await probe(page,name,expected);
    console.log([name+'.html',...result].join('\t'));
    if (result[0]!==result[1] || result[2]!==result[3]) process.exitCode=1;
  }
} finally {
  await browser?.close();
  host?.kill();
  server.close();
}
