import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

export async function cssomValues({page,reference,base}) {
  await liveStyleReads(page);
  await inheritedKerning(page);

  // get and has read the live declarations, even when script shadows getAll.
  await page.setContent(`<!doctype html><style>#sheet { width: 10px }</style>
    <div id="sheet"></div><div id="direct" style="width:10px"></div><div id="copy"></div>`);
  const lookups = await page.evaluate(() => {
    const rule = document.styleSheets[0].cssRules[0], direct = document.getElementById('direct');
    const copy = document.getElementById('copy');
    const maps = [direct.attributeStyleMap, rule.styleMap, direct.computedStyleMap()];
    return maps.map((map, i) => {
      const style = i === 1 ? rule.style : direct.style;
      style.width = '10px';
      let calls = 0;
      map.getAll = () => { calls++; return [CSS.px(1)]; };
      function read() {
        copy.attributeStyleMap.set('width', map.get('wIdTh'));
        return [copy.offsetWidth, map.has('width'), map.has('--missing')];
      }
      const before = read();
      style.width = '20px';
      const after = read();
      delete map.getAll;
      const borrowed = ['get','getAll','has'].map(name => {
        try {
          map[name].call({getAll() { return []; }}, {toString() { calls++; return 'width'; }});
          return 'accepted';
        } catch (e) { return e.name; }
      });
      return [before, after, calls, String(map.getAll('width')[0]), borrowed];
    });
  });
  for (const row of lookups)
    assert.deepEqual(row, [[10,true,false], [20,true,false], 0, '20px', Array(3).fill('TypeError')]);

  await page.setContent(`<!doctype html><style>body { color: rgb(12, 34, 56) } #rule {}</style>
    <div id="inline"></div><div id="rule"></div>`);
  // Equal-sized declaration blocks can differ in order, priority or just
  // one value. A later write must leave the other element's text intact.
  const styles = await page.evaluate(() => {
    const a = document.createElement('div').style;
    const b = document.createElement('div').style;
    a.cssText = b.cssText = 'top: 1px; left: 2px; width: 3px; height: 4px;';
    const rows = [a.cssText, b.cssText];
    b.height = '5px';
    rows.push(b.cssText);
    b.setProperty('height', '5px', 'important');
    rows.push(b.cssText);
    b.cssText = 'left: 2px; top: 1px; width: 3px; height: 5px !important;';
    return [...rows, b.cssText, a.cssText];
  });
  const initial = 'top: 1px; left: 2px; width: 3px; height: 4px;';
  assert.deepEqual(styles, [initial, initial,
    'top: 1px; left: 2px; width: 3px; height: 5px;',
    'top: 1px; left: 2px; width: 3px; height: 5px !important;',
    'left: 2px; top: 1px; width: 3px; height: 5px !important;', initial]);
  const result = await page.evaluate(() => {
    function outcome(call) {
      try { return String(call()); } catch (e) { return e.name; }
    }
    const checks = [];
    for (const id of ['inline','rule']) {
      const el = document.getElementById(id), rule = document.styleSheets[0].cssRules[1];
      const map = id === 'inline' ? el.attributeStyleMap : rule.styleMap;
      const style = id === 'inline' ? el.style : rule.style;
      const computed = el.computedStyleMap();
      function read(p) {
        const typed = m => m.getAll(p).map(v => [v.constructor.name,String(v)]);
        return [style.getPropertyValue(p),typed(map),typed(computed),getComputedStyle(el).getPropertyValue(p)];
      }
      const positions = [];
      for (const p of ['background-position','object-position']) {
        const rows = [read(p)];
        for (const text of ['initial','center','top 3px right 4px','30px 60%']) {
          map.set(p,CSSStyleValue.parse(p,text));
          rows.push(read(p));
        }
        const invalid = [outcome(() => CSSStyleValue.parse(p,'top bottom')),
          outcome(() => map.set(p,'10px 20px 30px')), read(p)];
        positions.push({p,rows,invalid});
      }
      const appended = outcome(() => map.append('background-position','left top'));
      const layers = read('background-position');
      map.set('color',new CSSKeywordValue('currentcolor'));
      const color = read('color');
      // A stronger declaration must win over a local currentcolor keyword.
      document.styleSheets[0].insertRule('#' + id + ' { color: red !important }',2);
      const override = read('color');
      document.styleSheets[0].deleteRule(2);
      const restored = read('color');
      map.set('width',CSS.in(1));
      const width = read('width');
      const bad = [outcome(() => map.get('unknown-attribute')),outcome(() => map.set('width',CSS.deg(7))),read('width')];
      const receivers = [outcome(() => map.get.call({},'width')),outcome(() => map.set.call({},'width','1px')),
        outcome(() => map.append.call({},'background-position','top')),outcome(() => map.delete.call(computed,'width'))];
      style.cssText = 'margin-left: 1px; margin-inline-start: 2px; margin-top: 3px; margin-right: 4px; margin-bottom: 5px;';
      const logical = [style.cssText,getComputedStyle(el).marginLeft];
      el.dir='rtl';
      logical.push(getComputedStyle(el).marginLeft,getComputedStyle(el).marginRight);
      // Reassigning the same value still changes which side wins.
      el.dir = 'ltr';
      style.cssText = 'margin-left: 1px; margin-inline-start: 2px;';
      const snapshot = () => [style.cssText,style.marginLeft,style.marginInlineStart,
        getComputedStyle(el).marginLeft,getComputedStyle(el).marginRight];
      const rewrites = [snapshot()];
      style.setProperty('margin-left','3deg');
      rewrites.push(snapshot());
      style.marginLeft = '1px';
      rewrites.push(snapshot());
      map.set('margin-inline-start',CSS.px(4));
      rewrites.push(snapshot());
      el.dir = 'rtl';
      rewrites.push(snapshot());
      style.cssText = 'padding: 3px; padding-inline-start: 5px;';
      const padding = [getComputedStyle(el).paddingRight];
      style.setProperty('padding','3px');
      padding.push(style.cssText,getComputedStyle(el).paddingRight);
      const dimensions = [];
      for (const [axis,flow] of [['width','inline-size'],['height','block-size']]) {
        style.cssText = axis + ': 32px; ' + flow + ': 80px;';
        const size = () => [style.cssText,getComputedStyle(el)[axis],el.getBoundingClientRect()[axis]];
        const rows = [size()];
        style.setProperty(axis,'4deg');
        rows.push(size());
        style.setProperty(axis,'32px');
        rows.push(size());
        map.set(flow,CSS.px(64));
        rows.push(size());
        dimensions.push({axis,flow,rows});
      }
      checks.push({dimensions,rewrites,padding,id,positions,appended,layers,color,override,restored,width,bad,receivers,logical});
    }
    const keyword = new CSSKeywordValue('auto'), length = CSS.px(7);
    const k = Object.getOwnPropertyDescriptor(CSSKeywordValue.prototype,'value');
    const n = Object.getOwnPropertyDescriptor(CSSUnitValue.prototype,'value');
    const u = Object.getOwnPropertyDescriptor(CSSUnitValue.prototype,'unit');
    const props = [outcome(() => k.get.call(length)),outcome(() => n.get.call(keyword)),
      outcome(() => u.get.call(keyword)),outcome(() => k.set.call(length,'auto')),
      outcome(() => n.set.call(keyword,9)),keyword.value,length.value];
    keyword.value = 'none';
    length.value = 8;
    const valid = [k.get.call(keyword),n.get.call(length),u.get.call(length)];
    const conversions = [String(CSS.in(1).to('px')),outcome(() => CSS.s(1).to('px')),outcome(() => CSS.px(1).to('bogus'))];
    return {checks,props,valid,conversions};
  });
  console.log('cssom',JSON.stringify(result));
  await sizeLimitOrder(page);
  await identifierMaps(page,reference);
  await escapedIdentifiers(page);
  await unparsedIdentifiers(page);
  await backgroundPositions(page,reference);
  await backgroundLayers(page,reference);
  const errors = n => Array(n).fill('TypeError');
  assert.deepEqual(result.props,[...errors(5),'auto',7]);
  assert.deepEqual(result.valid,['none',8,'px']);
  assert.deepEqual(result.conversions,['96px','TypeError','SyntaxError']);
  for (const check of result.checks) {
    const {id,positions,layers,color,override,restored,width,bad,receivers,logical} = check;
    for (const {p,rows,invalid} of positions) {
      // The reference shell retains the historical CSSPositionValue API.
      const object = p === 'object-position';
      const kind = reference && object ? 'CSSPositionValue' : 'CSSStyleValue';
      const initial = object ? '50% 50%' : '0% 0%';
      const position = (source,computed) => {
        let type = kind;
        if (source === 'initial') type = reference && !object ? 'CSSStyleValue' : 'CSSKeywordValue';
        else if (source && reference && object) source = computed;
        return [source,source ? [[type,source]] : [],[[kind,computed]],computed];
      };
      const last = position('30px 60%','30px 60%');
      assert.deepEqual(rows,[position('',initial),position('initial',initial),
        position('center center','50% 50%'),position('right 4px top 3px','calc(100% - 4px) 3px'),last],id+' '+p);
      assert.deepEqual(invalid,[...errors(2),last]);
      if (!object) assert.deepEqual(layers,last);
    }
    assert.equal(check.appended,'TypeError');
    const rgb = 'rgb(12, 34, 56)';
    const keyword = [['CSSKeywordValue','currentcolor']];
    assert.deepEqual(color,['currentcolor',keyword,reference ? [['CSSStyleValue',rgb]] : keyword,rgb],id);
    assert.deepEqual(override,['currentcolor',keyword,[['CSSStyleValue','rgb(255, 0, 0)']],'rgb(255, 0, 0)']);
    assert.deepEqual(restored,color);
    assert.deepEqual(width,['1in',[['CSSUnitValue','1in']],[['CSSUnitValue','96px']],'96px']);
    assert.deepEqual(bad,[...errors(2),width]);
    assert.deepEqual(receivers,errors(4));
    const text = reference ? 'margin: 3px 4px 5px 1px; margin-inline-start: 2px;' :
      'margin-left: 1px; margin-inline-start: 2px; margin-top: 3px; margin-right: 4px; margin-bottom: 5px;';
    assert.deepEqual(logical,[text,'2px','1px','4px']);
    assert.deepEqual(check.padding,['5px','padding-inline-start: 5px; padding: 3px;','3px'],id);
    for (const {axis,flow,rows} of check.dimensions) {
      const initial = [axis + ': 32px; ' + flow + ': 80px;','80px',80];
      assert.deepEqual(rows,[initial,initial,
        [flow + ': 80px; ' + axis + ': 32px;','32px',32],
        [axis + ': 32px; ' + flow + ': 64px;','64px',64]],id + ' ' + axis);
    }
    const before = ['margin-left: 1px; margin-inline-start: 2px;','1px','2px','2px','0px'];
    const after = 'margin-left: 1px; margin-inline-start: 4px;';
    assert.deepEqual(check.rewrites,[before,before,
      ['margin-inline-start: 2px; margin-left: 1px;','1px','2px','1px','0px'],
      [after,'1px','4px','4px','0px'],[after,'1px','4px','1px','4px']],id);
  }
  await page.goto(base + '/local-worker/');
  await numericConversions(page,reference);
}

async function liveStyleReads(page) {
  await page.setContent(`<!doctype html><style>
    section { width: 120px }
    div { width: 50%; opacity: .5 }
    @container (width > 160px) { div { display: flex; opacity: .75 } }
  </style><section><div></div></section>`);
  assert.deepEqual(await page.evaluate(() => {
    const parent = document.querySelector('section'), child = parent.firstElementChild;
    const style = getComputedStyle(child);
    const read = () => [style.display, style.opacity, style.width];
    const initial = read();
    parent.style.width = '200px';
    child.style.opacity = '.25';
    const changed = read();
    child.style.opacity = '';
    parent.style.containerType = 'inline-size';
    const wide = read();
    parent.style.width = '100px';
    return [initial, changed, wide, read()];
  }), [['block','0.5','60px'], ['block','0.25','100px'], ['flex','0.75','100px'], ['block','0.5','50px']]);
}

async function inheritedKerning(page) {
  // AV pairs are narrower with kerning. Compare within each face so the
  // check doesn't depend on a particular font's metrics.
  await page.setContent(`<!doctype html><style>
    section { font: 64px serif; font-kerning: none }
    span { display: inline-block }
    .on { font-kerning: normal }
    .reset { font: 64px serif }
    .feature { font-feature-settings: "kern" 1 }
  </style><section><div><span>AVAVAV</span><span class="on">AVAVAV</span>
    <span class="reset">AVAVAV</span><span class="feature">AVAVAV</span><span>AVAVAV</span></div></section>`);
  const [before, enabled, restored] = await page.evaluate(() => {
    const parent = document.querySelector('section');
    const widths = () => Array.from(parent.querySelectorAll('span'), el => el.getBoundingClientRect().width);
    const initial = widths();
    parent.style.fontKerning = 'normal';
    const changed = widths();
    parent.style.fontKerning = 'none';
    return [initial, changed, widths()];
  });
  const [off, on] = before;
  assert.ok(off > on);
  assert.deepEqual(before, [off, on, on, on, off]);
  assert.deepEqual(enabled, Array(5).fill(on));
  assert.deepEqual(restored, before);
}

// Constrain a smaller or larger box so the winning size limit affects layout.
async function sizeLimitOrder(page) {
  const cases = [];
  for (const mode of ['horizontal-tb','vertical-rl']) {
    for (const axis of ['width','height']) {
      const flow = (axis === 'width') === (mode === 'horizontal-tb') ? 'inline-size' : 'block-size';
      for (const limit of ['min','max']) {
        const min = limit === 'min';
        const base = `writing-mode: ${mode}; ${axis}: ${min ? 10 : 120}px; `;
        cases.push({base,axis,physical:limit+'-'+axis,logical:limit+'-'+flow,
          other:(min ? 'max-' : 'min-') + flow + (min ? ': 160px;' : ': 5px;')});
      }
    }
  }
  const results = await page.evaluate(cases => {
    const results = [];
    for (const id of ['inline','rule']) {
      const el = document.getElementById(id), rule = document.styleSheets[0].cssRules[1];
      const style = id === 'inline' ? el.style : rule.style;
      const map = id === 'inline' ? el.attributeStyleMap : rule.styleMap;
      for (const {base,axis,physical,logical,other} of cases) {
        const read = () => [style.cssText,getComputedStyle(el)[axis],el.getBoundingClientRect()[axis]];
        style.cssText = base + physical + ': 32px; ' + logical + ': 80px;';
        const rows = [read()];
        style.setProperty(physical,'4deg');
        rows.push(read());
        style.setProperty(physical,'32px');
        rows.push(read());
        map.set(logical,CSS.px(64));
        rows.push(read());
        // Preserve the existing order across minimum and maximum groups.
        style.cssText = base + physical + ': 32px; ' + other;
        style.setProperty(physical,'40px');
        rows.push(read());
        results.push(rows);
      }
    }
    return results;
  },cases);
  assert.equal(results.length,2 * cases.length);
  for (const id of ['inline','rule']) {
    for (const {base,physical,logical,other} of cases) {
      const first = [base + physical + ': 32px; ' + logical + ': 80px;','80px',80];
      assert.deepEqual(results.shift(),[first,first,
        [base + logical + ': 80px; ' + physical + ': 32px;','32px',32],
        [base + physical + ': 32px; ' + logical + ': 64px;','64px',64],
        [base + physical + ': 40px; ' + other,'40px',40]],id + ' ' + base + physical);
    }
  }
}

// Run the same pure conversions in both realms. Chromium 159 has numeric
// constructors in workers but lacks the CSS namespace used by WPT factories.
function resolutionUnits() {
  const pair = v => [v.value,v.unit];
  const alias = new CSSUnitValue(2,'x'), dpi = new CSSUnitValue(96,'dpi');
  const sum = new CSSMathSum(alias,dpi);
  function error(unit) {
    try { alias.to(unit); } catch (e) { return e.name; }
    return 'accepted';
  }
  return {
    source:pair(alias), resolution:alias.type().resolution,
    dpi:pair(alias.to('dpi')), inverse:pair(dpi.to('x')),
    canonical:Array.from(sum.toSum().values,pair),
    requested:Array.from(sum.toSum('x','dpi').values,pair),
    ratio:pair(alias.div(dpi).to('number')),
    errors:[error('px'),error('bogus')],
    factory:typeof CSS === 'undefined' ? null : pair(CSS.x(2)),
    parsers:[typeof CSSNumericValue.parse,typeof CSSStyleValue.parse,typeof CSSStyleValue.parseAll]
  };
}

async function numericConversions(page,reference) {
  const expected = {
    source:[2,'x'], resolution:1, dpi:[192,'dpi'], inverse:[1,'x'],
    canonical:[[3,'dppx']], requested:[[3,'x'],[0,'dpi']], ratio:[2,'number'],
    errors:['TypeError','SyntaxError'], factory:[2,'x']
  };
  assert.deepEqual(await page.evaluate(resolutionUnits),{...expected,parsers:Array(3).fill('function')});
  assert.equal(await page.evaluate(() => CSSNumericValue.parse('2x').to('dpi').value),192);
  const workerResult = await page.evaluate(async source => {
    const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
    const worker = new Worker(url);
    try {
      return await new Promise((resolve,reject) => {
        worker.onmessage = e => resolve(e.data);
        worker.onerror = e => reject(new Error(e.message));
      });
    } finally { worker.terminate(); URL.revokeObjectURL(url); }
  }, 'postMessage((' + resolutionUnits + ')())');
  assert.deepEqual(workerResult,{...expected,factory:reference ? null : expected.factory,
    parsers:Array(3).fill('undefined')});
}

// Like cssUnparsedValue.html, preserve the identifier before a var() token.
// Write a fresh declaration so a rejected assignment cannot retain the input.
async function unparsedIdentifiers(page) {
  const cases = [
    ['bar/*comment*/var(--foo)','bar/**/var(--foo)'],
    ['café/*comment*/var(--foo)','café/**/var(--foo)'],
    ['茶/**/var(--foo)','茶/**/var(--foo)'],
    ['🌸/**/var(--foo)','🌸/**/var(--foo)'],
    ['café·/**/var(--foo)','café·/**/var(--foo)'],
    ['café\\!/**/var(--foo)','café\\!/**/var(--foo)'],
    ['café var(--foo)','café var(--foo)'],
    ['var(--foo)var(--bar)','var(--foo)var(--bar)'],
    ['var(--alt,café/**/var(--foo))','var(--alt,café/**/var(--foo))'],
  ];
  const {rows,hex,segments} = await page.evaluate(inputs => {
    const p = 'color-scheme', rows = [];
    for (const text of inputs) {
      const from = document.createElement('div'), to = document.createElement('div');
      from.style.setProperty(p,text);
      const value = from.attributeStyleMap.get(p);
      to.style.cssText = '--foo: dark; --bar: light; color-scheme: normal';
      to.attributeStyleMap.set(p,value);
      rows.push([String(value),to.style.getPropertyValue(p),String(to.attributeStyleMap.get(p))]);
    }
    // The space terminates the hex escape. It cannot separate the tokens.
    // Compare the variable itself regardless of how the escape was spelled.
    const source = document.createElement('div'), target = document.createElement('div');
    source.style.setProperty(p,'caf\\e9 /**/var(--foo)');
    target.attributeStyleMap.set(p,source.attributeStyleMap.get(p));
    const value = target.attributeStyleMap.get(p);
    const hex = [value.length,value[1].variable];
    const segments = [['nav','茶'],['one','🌸'],['a','\\!'],['café',','],['café',' '],['café','','tea']]
      .map(parts => String(new CSSUnparsedValue(parts)));
    return {rows,hex,segments};
  },cases.map(([text]) => text));
  assert.deepEqual(rows,cases.map(([,expected]) => Array(3).fill(expected)));
  assert.deepEqual(hex,[2,'--foo']);
  assert.deepEqual(segments,['nav/**/茶','one/**/🌸','a/**/\\!','café,','café ','café/**/tea']);
}

// A simple escape consumes one Unicode code point, even when it spans two
// UTF-16 code units. Check both ends of the token and the following text.
async function escapedIdentifiers(page) {
  const cases = [
    ['f😀oo','f😀oo'], ['f\\1f600 oo','f😀oo'], ['f\\éoo','féoo'],
    ['f\\😀oo','f😀oo'], ['\\𐍈tail','𐍈tail'], ['end\\😀','end😀'],
    ['\u1680tea','\u1680tea'], ['tea\ufeff','tea\ufeff'],
    ['\\feff tea','\ufefftea'], ['tea\\1680 ','tea\u1680'],
  ];
  const rows = await page.evaluate(inputs => {
    const rows = [], p = 'animation-name';
    for (const id of ['inline','rule']) {
      const el = document.getElementById(id), rule = document.styleSheets[0].cssRules[1];
      const style = id === 'inline' ? el.style : rule.style;
      const map = id === 'inline' ? el.attributeStyleMap : rule.styleMap;
      const read = () => [style.getPropertyValue(p),String(map.get(p)),
        getComputedStyle(el).getPropertyValue(p),String(el.computedStyleMap().get(p))];
      for (const input of inputs) {
        style.setProperty(p,'old');
        style.setProperty(p,input);
        const specified = read();
        style.setProperty(p,'two words');
        const afterInvalid = read();
        style.setProperty(p,'old');
        map.set(p,input);
        const typed = read();
        let invalid;
        try { map.set(p,'two words'); } catch (e) { invalid = e.name; }
        rows.push([id,input,specified,afterInvalid,typed,invalid,read()]);
      }
      style.removeProperty(p);
    }
    return rows;
  },cases.map(([input]) => input));
  for (const id of ['inline','rule']) {
    for (const [input,name] of cases) {
      const values = Array(4).fill(name);
      assert.deepEqual(rows.shift(),[id,input,values,values,values,'TypeError',values]);
    }
  }
  const parsed = await page.evaluate(() => {
    const list = (p, s) => CSSStyleValue.parseAll(p, s).map(String);
    const rejected = (p, s) => {
      try { CSSStyleValue.parseAll(p, s); } catch (e) { return e.name; }
    };
    const names = '\t tea\u1680 ,\n \ufefftea  ';
    return [
      String(CSSStyleValue.parse('animation-name', names)),
      list('animation-name', names),
      list('animation-duration', '1s, 2s'),
      CSSStyleValue.parseAll('animation-iteration-count', '2, infinite, 3').map(v => v.value),
      list('animation-timing-function', 'steps(3, start)'),
      list('font-feature-settings', '"a,bx"'),
      rejected('animation-name', 'tea\u1680, two words'),
      rejected('animation-iteration-count', '1, 2 3'),
    ];
  });
  assert.deepEqual(parsed, [
    'tea\u1680', ['tea\u1680','\ufefftea'], ['1s','2s'], [2,'infinite',3],
    ['steps(3, start)'], ['"a,bx"'], 'TypeError', 'TypeError',
  ]);
}

// Sample the endpoints and midpoint of each CSS Syntax identifier range,
// plus both ends of each gap. U+D800 becomes U+FFFD during preprocessing.
async function identifierMaps(page,reference) {
  const ranges = [[0xb7,0xb7],[0xc0,0xd6],[0xd8,0xf6],[0xf8,0x37d],[0x37f,0x1fff],
    [0x200c,0x200d],[0x203f,0x2040],[0x2070,0x218f],[0x2c00,0x2fef],[0x3001,0xd7ff],
    [0xf900,0xfdcf],[0xfdf0,0xfffd],[0x10000,0x1ffff]];
  const points = new Set([0x80]);
  for (const [a,b] of ranges) {
    points.add(a-1).add(a).add((a+b)>>1).add(b);
    if (b < 0x1ffff) points.add(b+1);
  }
  const rows = await page.evaluate(values => {
    const el = document.body.appendChild(document.createElement('div'));
    return values.map(cp => {
      el.style.animationName = 'old';
      el.style.animationName = 'f'+String.fromCodePoint(cp)+'oo';
      return [cp,el.style.animationName,String(el.attributeStyleMap.get('animation-name')),
        String(el.computedStyleMap().get('animation-name'))];
    });
  },[...points]);
  assert.equal(rows.length,58);
  for (const [cp,...actual] of rows) {
    // Chromium 159 still accepts every non-ASCII code point in these gaps.
    const valid = reference || cp === 0xd800 || ranges.some(([a,b]) => a <= cp && cp <= b);
    const name = valid ? 'f'+String.fromCodePoint(cp === 0xd800 ? 0xfffd : cp)+'oo' : 'old';
    assert.deepEqual(actual,[name,name,name],'U+'+cp.toString(16));
  }
}

// Write independent axes first. A shorthand supplied by the test would
// hide any loss when the declaration block is rebuilt from longhands.
async function backgroundPositions(page,reference) {
  const cases = [
    // X and Y inputs, serialized position, computed X and Y.
    ['right 10px','25%','right 10px top 25%','calc(100% - 10px)','25%'],
    ['15px','bottom 4px','left 15px bottom 4px','15px','calc(100% - 4px)'],
    ['right 10px','calc(25% + 2px)','right 10px top calc(25% + 2px)','calc(100% - 10px)','calc(25% + 2px)'],
    ['calc(75% - 1px)','bottom 4px','left calc(75% - 1px) bottom 4px','calc(75% - 1px)','calc(100% - 4px)'],
    ['calc(50% + 1px)','12px','calc(50% + 1px) 12px','calc(50% + 1px)','12px'],
    ['15px','calc(50% + 1px)','15px calc(50% + 1px)','15px','calc(50% + 1px)'],
    ['right 10px','top','right 10px top','calc(100% - 10px)','0%'],
    ['right 10px','top 0px','right 10px top 0px','calc(100% - 10px)','0px'],
    ['center','top 4px','center top 4px','50%','4px'],
    ['right 4px, 18px','20%, bottom 7px','right 4px top 20%, left 18px bottom 7px',
      'calc(100% - 4px), 18px','20%, calc(100% - 7px)'],
  ];
  await page.setContent('<!doctype html><style>#rule {}</style><div id="inline"></div><div id="rule"></div>');
  const rows = await page.evaluate(inputs => {
    const p = 'background-position', result = [];
    const copy = document.body.appendChild(document.createElement('div'));
    for (const id of ['inline','rule']) {
      const el = document.getElementById(id), rule = document.styleSheets[0].cssRules[0];
      const map = id === 'inline' ? el.attributeStyleMap : rule.styleMap;
      const style = id === 'inline' ? el.style : rule.style;
      for (const [x,y] of inputs) {
        style.cssText = '';
        map.set(p+'-x',x);
        map.set(p+'-y',y);
        const cs = getComputedStyle(el);
        const source = style.backgroundPosition;
        const row = {
          id, axes:[style.backgroundPositionX,style.backgroundPositionY],
          source,typed:String(map.get(p)), accepted:CSS.supports(p,source),
          computed:[cs.backgroundPositionX,cs.backgroundPositionY,cs.backgroundPosition,String(el.computedStyleMap().get(p))],
        };
        copy.style.cssText = style.cssText;
        row.copy = copy.style.backgroundPosition;
        style.background = x.includes(',') ? 'none, none' : 'none';
        style.backgroundPositionX = x;
        style.backgroundPositionY = y;
        row.full = style.background;
        // Reparse the complete shorthand's position through Typed OM too.
        copy.attributeStyleMap.set(p,CSSStyleValue.parse(p,row.full));
        row.roundTrip = String(copy.computedStyleMap().get(p));
        result.push(row);
      }
    }
    return result;
  },cases.map(([x,y]) => [x,y]));
  assert.equal(rows.length,cases.length*2);
  const pair = (x,y) => x.split(', ').map((a,i) => a+' '+y.split(', ')[i]).join(', ');
  for (const [i,row] of rows.entries()) {
    const [x,y,position,cx,cy] = cases[i%cases.length];
    const id = i < cases.length ? 'inline' : 'rule';
    // Chromium 159 omits the implicit side only in the position shorthand.
    // It still computes both axes and serializes the full background correctly.
    const source = reference ? pair(x,y) : position;
    const computed = pair(cx,cy);
    assert.deepEqual(row,{id,axes:[x,y],source,typed:source,accepted:source===position,
      computed:[cx,cy,computed,computed],copy:source===position ? position : '',
      full:position,roundTrip:computed},id+' '+position);
  }
}

// Two and three positions have six distinct pairings. Cycling a list of
// three serialized pairs would put layers four through six in the wrong places.
async function backgroundLayers(page,reference) {
  const ink = ['ff0000','00ff00','0000ff','00ffff','ff00ff','ffff00'];
  const six = [[8,5],[36,21],[8,37],[36,5],[8,21],[36,37]];
  const expected = {
    inline:six, rule:six, horizontal:[[8,0],[36,0]], vertical:[[0,5],[0,21]],
    edge:[[80,5],[80,21]], override:[[8,37],[36,37]], reset:[[48,37]], skip:[[8,5],null,[8,37]],
    single:[[8,5]], math:[[8,5],[36,5]], priority:[[8,21],[36,21]], inherited:[[8,67],[36,67]],
    // The second entry has no origin keyword. Chromium 159 keeps "right".
    mixed:[[80,67],[reference ? 52 : 36,67]],
  };
  const ids = Object.keys(expected), width = 96, height = ids.length*80;
  await page.setViewportSize({width,height});
  await page.setContent(`<!doctype html><style>
    #rule {}
    body { margin:0; background:white; background-position:8px 5px, 36px 21px }
    div { width:96px; height:80px; background-size:8px 8px; background-repeat:no-repeat }
    #horizontal { background-position-x:8px, 36px }
    #vertical { background-position-y:5px, 21px }
    #edge { background-position-x:right 8px; background-position-y:5px, 21px }
    #override { background-position:8px 5px, 36px 21px; background-position-y:37px }
    #reset { background-position-x:8px, 36px; background-position-y:5px; background-position:48px 37px }
    #skip, #single { background-position-x:8px, 36px; background-position-y:5px, 21px, 37px }
    #math { background-position-x:min(8px, 25%), calc(25% + 14px); background-position-y:5px;
            background-position-x:12px, top; background-position-y:calc(1rad) }
    #priority { background-position-x:8px, 36px !important; background-position:5px 21px }
    #inherited { background-position-x:inherit; background-position-y:bottom 5px }
    #mixed { background-position-x:right 8px, 36px; background-position-y:bottom 5px }
  </style>${ids.map(id=>`<div id="${id}"></div>`).join('')}`);
  const images = Object.fromEntries(ids.map(id => [id,expected[id].map((pt,i) =>
    pt ? `linear-gradient(#${ink[i]},#${ink[i]})` : 'none').join(', ')]));
  const axes = ['8px, 36px','5px, 21px, 37px'];
  const rows = await page.evaluate(({images,axes}) => {
    const p = 'background-position', rows = [];
    for (const [id,image] of Object.entries(images)) {
      const el = document.getElementById(id);
      if (id === 'inline' || id === 'rule') {
        const rule = id === 'rule' && document.styleSheets[0].cssRules[0];
        const style = rule ? rule.style : el.style, map = rule ? rule.styleMap : el.attributeStyleMap;
        map.set(p+'-x',axes[0]);
        map.set(p+'-y',axes[1]);
        const read = s => [s.backgroundPositionX,s.backgroundPositionY,s.backgroundPosition];
        const typed = m => ['-x','-y',''].map(s => m.getAll(p+s).map(String).join(', '));
        const copy = document.createElement('div');
        copy.style.cssText = style.cssText;
        const computed = () => [read(getComputedStyle(el)),typed(el.computedStyleMap())];
        el.style.backgroundImage = 'linear-gradient(red,red)';
        const one = computed();
        el.style.backgroundImage = image;
        rows.push({id,source:read(style),typed:typed(map),copy:read(copy.style),one,six:computed()});
      } else el.style.backgroundImage = image;
    }
    return rows;
  },{images,axes});
  assert.equal(rows.length,2);
  for (const [i,row] of rows.entries()) {
    // Chromium 159 loses an axis on declaration round trip and synthesizes
    // a three-pair computed shorthand. Neither is a source of used values.
    const source = [...axes,reference ? '8px 5px, 36px 21px, 37px' : ''];
    const copy = reference ? ['8px, 36px, 37px','5px, 21px, center','8px 5px, 36px 21px, 37px center'] : source;
    const computed = [...axes,reference ? '8px 5px, 36px 21px, 8px 37px' : ''];
    assert.deepEqual(row,{id:i ? 'rule' : 'inline',source,typed:source,copy,one:[computed,computed],six:[computed,computed]});
  }
  const pixels = colors(await page.screenshot(),width,height);
  for (const [i,id] of ids.entries()) {
    const tile = expected[id];
    for (let y=0;y<80;y++) for (let x=0;x<width;x++) {
      const at = tile.findIndex(pt => pt && x>=pt[0] && x<pt[0]+8 && y>=pt[1] && y<pt[1]+8);
      const rgb = pixels.readUIntBE(3*((i*80+y)*width+x),3);
      assert.equal(rgb,at<0 ? 0xffffff : parseInt(ink[at],16),id+' at '+x+','+y);
    }
  }
}
