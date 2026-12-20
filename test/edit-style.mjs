import assert from 'node:assert/strict';

// Compare the actual childNodes paths, including adjacent text nodes. Keep
// query results and resolved styles independent of the chosen wrappers.
export async function formattingSteps({page,reference}) {
  const first = '<p>abcd</p>';
  const fonts = '<p><font color="blue">ab<font color="brown">cd</font>ef</font></p>';
  const indent = '<blockquote style="margin: 0 0 0 40px; border: none; padding: 0px;"><p>abc</p></blockquote>';
  const cases = [
    ['legacy',1,3,[
      ['',first,'0.0:1','0.0:3','....'],
      ['bold','<p>a<b>bc</b>d</p>','0.1.0:0','0.1.0:2','.bb.',{bold:true}],
      ['italic','<p>a<b><i>bc</i></b>d</p>','0.1.0.0:0','0.1.0.0:2','.xx.',{bold:true,italic:true}],
    ]],
    ['mixed',1,3,[
      ['','<p><b>ab</b>cd</p>','0.0.0:1','0.1:1','bb..',{mixed:true}],
      ['bold','<p><b>abc</b>d</p>','0.0.1:0','0.0.2:1','bbb.',{bold:true}],
      ['removeFormat','<p><b>a</b>bcd</p>','0.1:0','0.2:1','b...'],
    ]],
    // Only the start needs splitting. A collapsed range here would leave
    // the markup after bold intact but turn italic into a pending style.
    ['mixed end',1,4,[
      ['','<p><b>ab</b>cd</p>','0.0.0:1','0.1:2','bb..',{mixed:true}],
      ['bold','<p><b>abcd</b></p>','0.0.1:0','0.0.2:2','bbbb',{bold:true}],
      ['italic','<p><b>a<i>bcd</i></b></p>','0.0.1.0:0','0.0.1.1:2','bxxx',{bold:true,italic:true}],
    ]],
    ['nested',1,5,[
      ['','<p><i>ab<b>cd</b>ef</i></p>','0.0.0:1','0.0.2:1','iixxii',{mixed:true,italic:true}],
      ['removeFormat','<p><i>a</i>bcde<i>f</i></p>','0.1:0','0.3:1','i....i'],
    ]],
    // WPT expects unstruck markup but an active state after this toggle.
    // Each engine's query must agree with what it actually applied.
    ['strike',5,7,[
      ['','foo<s>bar</s>baz','1.0:2','2:1','.........',{mixedStrike:true}],
      ['strikeThrough',reference ? 'foo<s>ba</s>rbaz' : 'foo<s>bar</s><strike>b</strike>az',
        reference ? '2:0' : '1.1:0',reference ? '3:1' : '2.0:1','.........',{strike:!reference}],
    ]],
    ['css',1,3,[
      ['',first,'0.0:1','0.0:3','....'],
      ['styleWithCSS true',first,'0.0:1','0.0:3','....',{css:true}],
      ['bold','<p>a<span style="font-weight: bold;">bc</span>d</p>','0.1.0:0','0.1.0:2','.bb.',{css:true,bold:true}],
      ['italic',reference ? '<p>a<span style="font-weight: bold; font-style: italic;">bc</span>d</p>'
        : '<p>a<span style="font-style: italic;"><span style="font-weight: bold;">bc</span></span>d</p>',
        reference ? '0.1.0:0' : '0.1.0.0:0',reference ? '0.1.0:2' : '0.1.0.0:2','.xx.',{css:true,bold:true,italic:true}],
    ]],
    ['color',2,4,[
      ['',fonts,'0.0.1.0:0','0.0.1.0:2','......',{brown:true}],
      ['styleWithCSS true',fonts,'0.0.1.0:0','0.0.1.0:2','......',{css:true,brown:true}],
      ['foreColor #0000ff',reference
        ? '<p><span style="color: blue;">ab</span><font style="color: rgb(0, 0, 255);">cd</font><span style="color: blue;">ef</span></p>'
        : '<p><font color="blue">abcdef</font></p>',
        reference ? '0.1.0:0' : '0.0.1:0',reference ? '0.1.0:2' : '0.0.1:2','......',{css:true}],
    ]],
    ['block',1,2,[
      ['','<p>abc</p>','0.0:1','0.0:2','...'],
      ['formatBlock h2','<h2>abc</h2>','0.0:1','0.0:2','bbb',{heading:true,bold:true}],
      ['justifyCenter',reference ? '<h2 style="text-align: center;">abc</h2>' : '<div style="text-align: center"><h2>abc</h2></div>',
        reference ? '0.0:1' : '0.0.0:1',reference ? '0.0:2' : '0.0.0:2','bbb',{heading:true,bold:true,center:true}],
    ]],
    ['indent',0,3,[
      ['','<p>abc</p>','0.0:0','0.0:3','...'],
      ['styleWithCSS true','<p>abc</p>','0.0:0','0.0:3','...',{css:true}],
      ['indent',indent,'0.0.0:0','0.0.0:3','...',{css:true}],
      ['outdent','<p>abc</p>','0.0:0','0.0:3','...',{css:true}],
    ]],
    ['list tail',8,9,[
      ['','<ul><li>x</li><li>foo<ul><li>bar</li></ul>baz</li></ul>','0.1.2:1','0.1.2:2','..........'],
      ['indent','<ul><li>x</li><ul><li>foo<ul><li>bar</li></ul>baz</li></ul></ul>','0.1.0.2:1','0.1.0.2:2','..........'],
    ]],
  ];

  for (const [name,from,to,steps] of cases.filter(([name]) => ['mixed end','nested','css'].includes(name))) {
    cases.push([name+' backwards',from,to,steps.map(([op,html,a,f,...rest]) => [op,html,f,a,...rest]),true]);
  }
  const failures = [];
  for (const [name,from,to,steps,backward=false] of cases) {
    await page.setContent('<!doctype html><div contenteditable id="edit">'+steps[0][1]+'</div>');
    const rows = await page.evaluate(({from,to,commands,backward}) => {
      const host = document.querySelector('#edit'), sel = getSelection();
      const point = (offset,end) => {
        const walk = document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
        for (let n; (n=walk.nextNode());) {
          if (offset < n.length || (end && offset === n.length)) return [n,offset];
          offset -= n.length;
        }
      };
      const path = (n,i) => {
        const parts = [];
        for (; n !== host; n=n.parentNode) parts.unshift([...n.parentNode.childNodes].indexOf(n));
        return parts.join('.')+':'+i;
      };
      host.focus();
      const start = point(from,false), end = point(to,true);
      if (backward) sel.setBaseAndExtent(...end,...start);
      else sel.setBaseAndExtent(...start,...end);
      document.execCommand('styleWithCSS',false,'false');
      const queries = ['bold','italic','styleWithCSS','formatBlock','justifyCenter','foreColor','indent','outdent','removeFormat','strikeThrough'];
      return [...commands,'undo','redo'].map(command => {
        const [op,arg=''] = command.split(' ');
        const ok = !op || document.execCommand(op,false,arg);
        const state = queries.map(q => [document.queryCommandState(q),document.queryCommandIndeterm(q),document.queryCommandValue(q)]);
        const walk = document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
        let styles = '';
        const colors = [];
        for (let n; (n=walk.nextNode());) {
          const style = getComputedStyle(n.parentElement);
          const strong = Number(style.fontWeight) >= 600, italic = style.fontStyle === 'italic';
          styles += (strong ? italic ? 'x' : 'b' : italic ? 'i' : '.').repeat(n.length);
          colors.push(...Array(n.length).fill(style.color));
        }
        const quote = host.querySelector('blockquote');
        const margins = quote && ['Top','Right','Bottom','Left'].map(side => getComputedStyle(quote)['margin'+side]);
        return {op,ok,html:host.innerHTML,anchor:path(sel.anchorNode,sel.anchorOffset),focus:path(sel.focusNode,sel.focusOffset),
          text:sel.toString(),plain:host.textContent,state,styles,colors,margins};
      });
    },{from,to,commands:steps.map(row => row[0]),backward});
    console.log('format steps',name,JSON.stringify(rows));
    const expected = [...steps,steps.at(-2),steps.at(-1)];
    const black = 'rgb(0, 0, 0)', blue = 'rgb(0, 0, 255)', brown = 'rgb(165, 42, 42)';
    for (const [i,[,html,anchor,focus,styles,flags={}]] of expected.entries()) {
      const row = rows[i], label = name+' '+(row.op || 'initial');
      const color = name === 'color' ? flags.brown ? brown : blue : black;
      const value = state => reference ? String(!!state) : '';
      const plain = rows[0].plain;
      const state = [
        [!!flags.bold,!!flags.mixed,value(flags.bold)],[!!flags.italic,false,value(flags.italic)],
        [!!flags.css,false,''],[false,false,name === 'strike' || name === 'list tail' ? '' : flags.heading ? 'h2' : 'p'],
        [!!flags.center,false,flags.center ? 'center' : 'left'],[false,false,color],
        [false,false,''],[false,false,''],[false,false,''],[!!flags.strike,!!flags.mixedStrike,value(flags.strike)],
      ];
      const colors = name === 'color' ? [blue,blue,color,color,blue,blue] : Array(plain.length).fill(black);
      try {
        assert.deepEqual(row,{op:row.op,ok:true,html,anchor,focus,text:plain.slice(from,to),plain,state,styles,colors,
          margins:html === indent ? ['0px','0px','0px','40px'] : null},label);
      } catch (error) { failures.push(error.message); }
    }
  }
  assert.equal(failures.length,0,failures.join('\n'));

  // One bold slice rejects this range and another clips it. Neither
  // behavior may change the protected text or replace its nodes.
  const locked = '<span contenteditable="false">def</span>';
  await page.setContent('<!doctype html><div contenteditable>abc'+locked+'</div>');
  const boundary = await page.evaluate(() => {
    const host = document.querySelector('div'), span = host.lastChild, text = span.firstChild;
    host.focus();
    const sel = getSelection();
    sel.setBaseAndExtent(host.firstChild,2,text,1);
    document.execCommand('styleWithCSS',false,'false');
    const enabled = document.queryCommandEnabled('bold'), ok = document.execCommand('bold');
    return [enabled,ok,host.innerHTML,host.lastChild === span,span.firstChild === text,sel.getRangeAt(0).toString()];
  });
  console.log('format boundary',JSON.stringify(boundary));
  assert.deepEqual(boundary,reference ? [true,true,'ab<b>c</b>'+locked,true,true,'c']
    : [false,false,'abc'+locked,true,true,'cd']);
}
