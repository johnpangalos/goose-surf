// Cases for the css tasks.
export default {
  "css-svg-paint-animation": {
    "fill halfway": "css('#a{width:100px;height:100px}'); html('<div id=a></div>'); const e = $('#a'); const an = e.animate([{ fill: 'red' }, { fill: 'blue' }], { duration: 1000, fill: 'both' }); an.pause(); an.currentTime = 500; same(cs(e, 'fill'), 'rgb(128, 0, 128)');",
    "unitless dashoffset keyframes": "css('@keyframes k { from { stroke-dashoffset: 0 } to { stroke-dashoffset: 10 } } path { animation: k 1s linear }'); html('<svg><path d=\"M0 0H10\"/></svg>'); const a = $('path').getAnimations()[0]; a.pause(); a.currentTime = 500; same(cs('path', 'strokeDashoffset'), '5px');",
    "background position": "css('#a{width:100px;height:100px}'); html('<div id=a></div>'); const e = $('#a'); const an = e.animate([{ backgroundPosition: '0px 0px' }, { backgroundPosition: '10px 20px' }], { duration: 1000, fill: 'both' }); an.pause(); an.currentTime = 500; same(cs(e, 'backgroundPosition'), '5px 10px');",
  },
  "css-svg-computed-units": {
    "unitless width and dasharray": "html('<svg><rect style=\"stroke-width:3;stroke-dasharray:5 10\"/></svg>'); same([cs('rect', 'strokeWidth'), cs('rect', 'strokeDasharray')], ['3px', '5px, 10px']);",
    "presentation attribute": "html('<svg><rect stroke-width=\"4\"/></svg>'); same(cs('rect', 'strokeWidth'), '4px');",
  },
  "canvas-draw-svg-image": {
    "a red rect": "\nconst load = async (body, attrs = 'width=\"20\" height=\"20\"', url) => { const t = '<svg xmlns=\"http://www.w3.org/2000/svg\" ' + attrs + '>' + body + '</svg>'; const i = new Image(); i.src = url ?? 'data:image/svg+xml,' + encodeURIComponent(t); await i.decode(); return i; };\nconst canvas = () => { const c = document.createElement('canvas'); c.width = c.height = 40; return [c, c.getContext('2d')]; };\nconst near = (g, x, y, want) => { const got = [...g.getImageData(x, y, 1, 1).data]; need(got.every((v, i) => Math.abs(v - want[i]) <= 4), 'pixel ' + x + ',' + y + ': got ' + got + ', want ' + want); };\nconst [c, g] = canvas(); g.drawImage(await load('<rect width=\"10\" height=\"20\" fill=\"red\"/>'), 0, 0); near(g, 5, 5, [255,0,0,255]); near(g, 15, 5, [0,0,0,0]);",
    "viewBox scaled by drawImage": "\nconst load = async (body, attrs = 'width=\"20\" height=\"20\"', url) => { const t = '<svg xmlns=\"http://www.w3.org/2000/svg\" ' + attrs + '>' + body + '</svg>'; const i = new Image(); i.src = url ?? 'data:image/svg+xml,' + encodeURIComponent(t); await i.decode(); return i; };\nconst canvas = () => { const c = document.createElement('canvas'); c.width = c.height = 40; return [c, c.getContext('2d')]; };\nconst near = (g, x, y, want) => { const got = [...g.getImageData(x, y, 1, 1).data]; need(got.every((v, i) => Math.abs(v - want[i]) <= 4), 'pixel ' + x + ',' + y + ': got ' + got + ', want ' + want); };\nconst [c, g] = canvas(); g.drawImage(await load('<circle cx=\"1\" cy=\"1\" r=\"1\" fill=\"#00f\"/>', 'viewBox=\"0 0 2 2\" width=\"2\" height=\"2\"'), 0, 0, 40, 40); near(g, 20, 20, [0,0,255,255]); near(g, 1, 1, [0,0,0,0]); near(g, 20, 3, [0,0,255,255]);",
  },
  "canvas-filter": {
    "invert": "\nconst paint = (filter, color = 'rgb(200,100,50)', g = document.createElement('canvas').getContext('2d')) => { g.filter = filter; g.fillStyle = color; g.fillRect(5, 5, 10, 10); return g; };\nconst near = (g, x, y, want) => { const got = [...g.getImageData(x, y, 1, 1).data]; need(got.every((v, i) => Math.abs(v - want[i]) <= 4), 'pixel ' + x + ',' + y + ': got ' + got + ', want ' + want); };\nconst g = paint('invert(1)', '#000'); near(g, 10, 10, [255,255,255,255]); near(g, 25, 10, [0,0,0,0]);",
    "invalid is ignored": "const g = document.createElement('canvas').getContext('2d'); same(g.filter, 'none'); g.filter = 'blur(2px)'; g.filter = 'nonsense'; same(g.filter, 'blur(2px)');",
    "drop shadow": "\nconst paint = (filter, color = 'rgb(200,100,50)', g = document.createElement('canvas').getContext('2d')) => { g.filter = filter; g.fillStyle = color; g.fillRect(5, 5, 10, 10); return g; };\nconst near = (g, x, y, want) => { const got = [...g.getImageData(x, y, 1, 1).data]; need(got.every((v, i) => Math.abs(v - want[i]) <= 4), 'pixel ' + x + ',' + y + ': got ' + got + ', want ' + want); };\nconst g = paint('drop-shadow(10px 0 0 blue)'); near(g, 10, 10, [200,100,50,255]); near(g, 20, 10, [0,0,255,255]);",
  },
  "css-font-family-serialization": {
    "computed keeps quotes": "css(\"p { font-family: 'Segoe UI', sans-serif }\"); html('<p>a</p>'); same(cs('p', 'fontFamily'), '\"Segoe UI\", sans-serif');",
    "specified keeps quotes": "const e = html('<p>a</p>'); e.style.fontFamily = '\"My Font 2\", monospace'; same(e.style.fontFamily, '\"My Font 2\", monospace');",
  },
  "css-img-attr-aspect-ratio": {
    "height follows the width": "css('body{margin:0} .b { width: 40px; height: auto }'); html('<img class=b width=20 height=10>'); same([box('img').width, box('img').height], [40, 20]);",
    "computed aspect ratio": "css('body{margin:0} '); html('<img width=20 height=10>'); same(cs('img', 'aspectRatio'), 'auto 20 / 10');",
  },
};
