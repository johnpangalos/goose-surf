import assert from 'node:assert/strict';

// Use an ordinary block so the resolved values cannot be replaced by used
// track sizes. Probe each axis independently of the shorthand.
export async function gridDeclarations({page}) {
  await page.setContent('<!doctype html><main></main>');
  const result = await page.evaluate(() => {
    const el = document.querySelector('main'), style = el.style;
    const trial = (prop, value) => {
      style.cssText = '';
      style.setProperty(prop, value);
      return [prop, value, style.getPropertyValue(prop), getComputedStyle(el).getPropertyValue(prop)];
    };
    const values = ['[subgrid-start] "a" 20px [end] / 10px', '"a" 20px / [subgrid] 10px']
      .map(text => trial('grid-template', text));
    for (const prop of ['grid-template-columns', 'grid-template-rows']) {
      values.push(trial(prop, 'repeat(auto-fit, minmax(20%, auto) [after] 10px)'));
      for (const pattern of ['minmax(auto, 40px)', 'minmax(40px, max-content)',
        'minmax(min-content, 30px)', '[auto-fit-start] 30px']) {
        values.push(trial(prop, 'repeat(auto-fill, ' + pattern + ')'));
      }
    }
    return values;
  });
  console.log('#37 declarations', JSON.stringify(result));
  for (const [prop, value, declared, computed] of result) {
    assert.deepEqual([declared, computed], [value, value], prop + ' ' + value);
  }
}

export async function gridInterpolation({page}) {
  await page.setContent('<!doctype html><main></main>');
  const values = await page.evaluate(() => {
    const el = document.querySelector('main');
    function sample(prop, from, to) {
      const anim = el.animate([{[prop]:from}, {[prop]:to}], {duration:1000,fill:'both'});
      anim.pause();
      const result = [250,500,750].map(time => {
        anim.currentTime = time;
        return getComputedStyle(el)[prop];
      });
      anim.cancel();
      return result;
    }
    return ['gridTemplateColumns','gridTemplateRows'].map(prop => [
      sample(prop, '10px 1fr', '30px 3fr'), sample(prop, '10px 20px', '30px'),
      sample(prop, 'repeat(2, 10px)', 'repeat(2, 30px)'),
    ]);
  });
  console.log('#37 interpolation', JSON.stringify(values));
  for (const axis of values) assert.deepEqual(axis, [
    ['15px 1.5fr','20px 2fr','25px 2.5fr'], ['10px 20px','30px','30px'],
    ['repeat(2, 15px)','repeat(2, 20px)','repeat(2, 25px)'],
  ]);
}

export async function gridCapabilities({page,reference}, experimental) {
  await page.setContent('<!doctype html><main></main>');
  const values = await page.evaluate(() => {
    const el = document.querySelector('main');
    const rule = 'repeat(auto, 2px solid blue)';
    const samples = {
      display:'grid-lanes', 'fit-tolerance':'1px', 'grid-lanes-direction':'column track-reverse',
      'grid-lanes-pack':'dense', 'grid-lanes':'10px 20px row',
      'grid-template-columns':'repeat(auto-fill, min-content)',
      'grid-template-rows':'repeat(auto-fit, minmax(10px, 20px) auto)',
      'column-rule':rule, 'row-rule':rule, rule, 'rule-style':'dotted, solid',
    };
    return Object.entries(samples).map(([prop,value]) => {
      el.style.cssText = '';
      el.style.setProperty(prop,value);
      return [prop, value, CSS.supports(prop,value), el.style.getPropertyValue(prop),
        getComputedStyle(el).getPropertyValue(prop)];
    });
  });
  console.log('#37 capabilities', experimental ? 'experimental' : 'default', JSON.stringify(values));
  for (const [prop,value,supported,specified,computed] of values) {
    const expect = !reference || experimental || prop.includes('rule');
    assert.equal(supported,expect,prop);
    assert.equal(specified,expect ? value : '',prop);
    const resolved = prop.startsWith('grid-template-') ? 'none'
      : expect ? value.replace('blue','rgb(0, 0, 255)') : prop === 'display' ? 'block' : '';
    assert.equal(computed,resolved,prop);
  }
}
