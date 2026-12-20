import assert from 'node:assert/strict';

export async function cssomValues({page,reference}) {
  await page.setContent(`<!doctype html><style>body { color: rgb(12, 34, 56) } #rule {}</style>
    <div id="inline"></div><div id="rule"></div>`);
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
      map.set('width',CSS.in(1));
      const width = read('width');
      const bad = [outcome(() => map.get('unknown-attribute')),outcome(() => map.set('width',CSS.deg(7))),read('width')];
      const receivers = [outcome(() => map.get.call({},'width')),outcome(() => map.set.call({},'width','1px')),
        outcome(() => map.append.call({},'background-position','top')),outcome(() => map.delete.call(computed,'width'))];
      style.cssText = 'margin-left: 1px; margin-inline-start: 2px; margin-top: 3px; margin-right: 4px; margin-bottom: 5px;';
      const logical = [style.cssText,getComputedStyle(el).marginLeft];
      el.dir='rtl';
      logical.push(getComputedStyle(el).marginLeft,getComputedStyle(el).marginRight);
      checks.push({id,positions,appended,layers,color,width,bad,receivers,logical});
    }
    const keyword = new CSSKeywordValue('auto'), length = CSS.px(7);
    const k = Object.getOwnPropertyDescriptor(CSSKeywordValue.prototype,'value');
    const n = Object.getOwnPropertyDescriptor(CSSUnitValue.prototype,'value');
    const u = Object.getOwnPropertyDescriptor(CSSUnitValue.prototype,'unit');
    const props = [outcome(() => k.get.call(length)),outcome(() => n.get.call(keyword)),
      outcome(() => u.get.call(keyword)),outcome(() => k.set.call(length,'auto')),
      outcome(() => n.set.call(keyword,9)),keyword.value,length.value];
    const conversions = [String(CSS.in(1).to('px')),outcome(() => CSS.s(1).to('px')),outcome(() => CSS.px(1).to('bogus'))];
    return {checks,props,conversions};
  });
  console.log('cssom',JSON.stringify(result));
}
