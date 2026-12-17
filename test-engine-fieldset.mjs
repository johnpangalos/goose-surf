import { compareLayout } from './tools/compare-layout.mjs';

const viewport = {width: 320, height: 240};
const legend='<legend></legend>';
const child='<div class="child"></div>';
const build=(css='',content=legend+child) => '<!doctype html><style>body{margin:0}'+
  'fieldset{margin:0;width:180px;padding:8px 12px;border:4px solid #aa371f}'+
  'legend{width:50px;height:20px;padding:0;background:#24805f}'+
  '.child{height:20px;background:#5166ab}'+css+'</style><fieldset>'+content+'</fieldset>';
const cases=[
  ['legend cuts a gap in the top border',build()],
  ['no legend leaves a continuous border',build('',child)],
  ['legend centers in the padding box',build('legend{margin-inline:auto}')],
  ['RTL aligns the legend to inline start',build('fieldset{direction:rtl}')],
  ['legend shorter than the border',build('fieldset{border-top-width:12px}legend{height:8px}')],
  ['only the first eligible legend goes on the border',build('',legend+legend+child)],
  ['explicit legend after a regular child still moves to the border',build('',child+legend)],
  ['percentage legend displaces the remaining content',build(
    'fieldset{height:100px}legend{height:60%}.child{height:100%}')],
  ['size containment keeps the legend out of the automatic height',build(
    'fieldset{contain:size}')],
  ['size containment preserves a specified intrinsic height',build(
    'fieldset{contain:size;contain-intrinsic-size:100px 80px}')],
];
const expression = `[...document.querySelectorAll('fieldset,legend,.child')].map(e=>{
  const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];
})`;
await compareLayout(cases, viewport, expression);
console.log('Offline fieldsets: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');
