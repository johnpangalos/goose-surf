import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// The sizes boxes take from the room they are given and from their contents,
// and where they fit beside floats.
const cases = [];
const add = (label, body) => cases.push([label, `<!doctype html>
  <style>
    body { margin: 0; font: 0/0 serif }
    p { margin: 0; width: 50px; height: 80px }
    b { display: inline-block; width: 33px; height: 8px; background: navy }
    #t { background: khaki }
  </style>${body}`]);

// Independent contexts beside floats.
const left = `<div style="float:left;width:60px;height:50px;background:teal"></div>`;
const right = `<div style="float:right;width:40px;height:30px;background:teal"></div>`;
const lower = `<div style="float:left;clear:left;width:120px;height:20px;background:teal"></div>`;
const floats = {'left float': left, 'both sides': left + right, 'two left floats': left + lower, 'right float': right};
const boxes = [
  ['margin-left:-10px;height:25px'], ['margin:0 50px;height:25px'], ['margin-left:20px', '<p></p>'],
  ['width:80px;margin-left:10px;height:25px'], ['width:80px;margin-left:70px;height:25px'],
  ['width:80px;margin:0 auto;height:25px'], ['width:80px;margin-left:auto;height:25px'],
  ['max-width:50px;height:20px;margin:auto'], ['width:100px;margin-left:90px;height:9px'],
  ['width:140px;margin-left:61px;height:9px'], ['min-width:150px;height:9px;margin-left:20px'],
  ['margin-left:210px;height:9px'], ['width:210px;height:9px'], ['width:70px;margin-left:90px;height:90px'],
  ['width:fit-content;margin:0 auto;padding:4px', '<b></b>'], ['display:flex;margin-left:10px', '<p></p>'],
  ['display:table;width:90px;margin:0 auto;height:9px'], ['width:stretch;margin-left:10px;height:80px'],
  ['width:9px;min-width:stretch;height:80px'], ['width:900px;max-width:stretch;height:9px'],
  ['margin-top:45px;margin-left:10px;height:9px'], ['', '<p></p>'],
];
for (const [name, list] of Object.entries(floats)) {
  for (const [style, inner = ''] of boxes) {
    add(`${name}: ${style}`, `<main style="width:200px">${list}<div id="t" style="display:flow-root;${style}">${inner}</div></main>`);
  }
  for (const style of ['height:20px;margin-left:10px', 'height:9px;width:50px;margin:0 170px', 'width:250px;height:9px']) {
    add(`${name}, right to left: ${style}`, `<main style="width:200px;direction:rtl">${list}<div id="t" style="display:flow-root;${style}"></div></main>`);
  }
}

const canvas = (width, height, style) => `<canvas width="${width}" height="${height}" style="background:green;${style}"></canvas>`;
const svg = (style, box = '0 0 4 2') => `<svg viewBox="${box}" style="background:green;${style}"></svg>`;
const bodies = {
  // Filling the room there is.
  'stretched between insets': `<main style="position:relative;width:120px;height:90px;padding:5px"><div id="t" style="position:absolute;left:10px;bottom:7px;width:stretch;height:stretch;margin:3px"></div></main>`,
  'stretched from its static place': `<main style="position:relative;width:120px;height:90px;padding:5px"><div id="t" style="position:absolute;width:9px;min-width:stretch;height:500px;max-height:stretch"></div></main>`,
  'margins at open edges': `<main style="width:100px;height:100px"><div id="t" style="height:stretch;margin:10px"></div></main>`,
  'margins inside a border': `<main style="width:100px;height:100px;border-top:3px solid"><div id="t" style="height:stretch;margin:10px"></div></main>`,
  'stretched on a flex line': `<main style="display:flex;flex-flow:column wrap;align-content:start;width:100px;height:100px"><div id="t" style="width:stretch;height:75px"></div><i style="width:150px"></i><div style="width:stretch;height:75px;background:navy"></div></main>`,
  'stretched main size limits': `<main style="display:flex;width:100px;height:50px"><div id="t" style="width:9px;min-width:stretch;margin:0 5px"></div></main>`,
  'stretched in a grid row': `<main style="display:inline-grid;height:50px"><div id="t" style="width:20px;height:stretch;margin:2px"></div></main>`,
  'fixed table that fills': `<main style="width:100px"><div id="t" style="display:table;table-layout:fixed;width:stretch"><div style="display:table-cell;width:100px"><i style="display:block;width:180px;height:20px"></i></div></div></main>`,
  // Limits taken from the contents.
  'least height of the contents': `<div id="t" style="width:90px;height:0;min-height:max-content"><p></p></div>`,
  'greatest height of the contents': `<div id="t" style="width:90px;height:150px;max-height:min-content"><p></p></div>`,
  'contents that are a share of the height': `<div id="t" style="float:left;height:120px;max-height:min-content">${canvas(10, 20, 'height:100%;display:block')}</div>`,
  'least width in a measured box': `<div style="float:left;border:2px solid"><div id="t" style="width:9px;min-width:fit-content"><b></b> <b></b></div></div>`,
  'fixed part of a percentage': `<div style="width:0"><div style="float:left;border:2px solid"><div id="t" style="min-width:calc(70px + 10%);height:9px"></div></div></div>`,
  'item with a content width': `<main style="display:flex;width:100px"><div id="t" style="flex:none;width:fit-content;margin:5px"><b></b><b></b><b></b></div></main>`,
  'item with a content height': `<main style="display:flex;height:100px"><div id="t" style="height:min-content"><b></b></div></main>`,
  // Pictures.
  'share of the height left by padding': `<main style="width:25px;height:50px"><div id="t" style="box-sizing:border-box;width:max-content;height:100%;padding-top:100%">${canvas(40, 10, 'height:100%;display:block')}</div></main>`,
  'share of a cell height': `<table style="border-collapse:collapse;width:max-content"><tr><td id="t" style="height:60px;padding:0">${canvas(40, 20, 'width:100%;height:100%;display:block')}</td></tr></table>`,
  'limited by its own width': `<div id="t" style="float:left">${canvas(60, 60, 'width:50%;max-width:min-content')}</div>`,
  'ratio alone in a measured box': `<div id="t" style="float:left;border:2px solid">${svg('display:block')}</div>`,
  'ratio alone with a least height': `<div id="t" style="float:left">${svg('display:block;min-height:30px')}</div>`,
  'ratio alone beside text': `<main style="display:flex;width:240px">${svg("")}<div id="t" style="width:80px"></div></main>`,
  'ratio alone in a flex column': `<main style="display:flex;flex-flow:column;width:200px">${svg('max-width:90px;margin:5px auto')}</main>`,
  'ratio alone with a content limit': `<main style="width:200px">${svg('max-width:max-content;display:block')}</main>`,
  // Floats.
  'floats count beside a picture': `<div id="t" style="float:left"><i style="float:right;width:30px;height:9px"></i>${canvas(50, 30, 'display:block')}</div>`,
  'float below a tall line': `<main style="width:200px">${canvas(190, 60, '')}<i style="float:left;width:30px;height:9px;background:navy"></i></main>`,
  'float in a table': `<div id="t" style="display:table"><i style="float:right;width:30px;height:9px;background:navy"></i><b></b></div>`,
  'float after a table row': `<div id="t" style="display:table"><div style="display:table-row"><b></b></div><i style="float:left;width:60px;height:9px;background:navy"></i></div>`,
  'positioned box in a table': `<div id="t" style="display:table;border:3px solid"><i style="position:absolute;width:30px;height:9px;background:navy"></i></div>`,
  // An edge that doesn't fit takes its box to the next line.
  'edge at the end of a line': `<div id="t" style="width:90px"><b></b> <span style="padding-right:40px;background:teal"><b></b></span></div>`,
  'edge after a space': `<div id="t" style="float:left;width:min-content"><span style="padding-right:20px;background:teal"><b></b> </span><span><b></b></span></div>`,
};
for (const [name, body] of Object.entries(bodies)) add(name, body);

const viewport = {width: 260, height: 200};
const measure = `[...document.querySelectorAll('body *')].map(e =>
  [...e.getClientRects()].map(({x,y,width,height}) => [x,y,width,height]))`;
let seen = 0;
const failures = [];
for await (const {label, got, want, actual, expected} of capturePairs(cases, viewport, measure, process.env.RUNTIME)) {
  seen++;
  const diff = pixelDiff(actual, expected, viewport.width);
  if (JSON.stringify(got) !== JSON.stringify(want) || diff.differentPixels) {
    failures.push({label, got, want, pixels: diff.differentPixels});
  }
}
assert.equal(seen, cases.length);
assert.equal(failures.length, 0, JSON.stringify(failures, null, 1));
console.log(`${seen} box sizes match Chromium`);
