// Cases for the css tasks.
export default {
 "svg-viewport-percent-ctm": {
  "a percentage width reads in pixels": "css('body{margin:0}'); html(\"<svg width=\\\"200\\\" height=\\\"100\\\" style=\\\"display:block\\\"><rect width=\\\"50%\\\" height=\\\"10\\\"/></svg>\"); const M = m => [m.a, m.b, m.c, m.d, m.e, m.f].map(v => Math.round(v * 100) / 100); same($('rect').width.baseVal.value, 100);",
  "getCTM includes a group's transform": "css('body{margin:0}'); html(\"<svg width=\\\"200\\\" height=\\\"100\\\" style=\\\"display:block\\\"><g transform=\\\"translate(10 20) scale(2)\\\"><rect width=\\\"5\\\" height=\\\"5\\\"/></g></svg>\"); const M = m => [m.a, m.b, m.c, m.d, m.e, m.f].map(v => Math.round(v * 100) / 100); same(M($('rect').getCTM()), [2, 0, 0, 2, 10, 20]);",
 },
 "svg-image-use-styles": {
  "a class rule paints the copy": "const c = document.createElement('canvas'); c.width = c.height = 40; const i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(\"<svg xmlns=\\\"http://www.w3.org/2000/svg\\\" width=\\\"40\\\" height=\\\"40\\\"><style>.a{fill:lime}</style><defs><rect id=\\\"r\\\" class=\\\"a\\\" width=\\\"20\\\" height=\\\"20\\\"/></defs><use href=\\\"#r\\\"/></svg>\"); await i.decode(); const g = c.getContext('2d'); g.drawImage(i, 0, 0); same([...g.getImageData(5, 5, 1, 1).data], [0, 255, 0, 255]);",
 },
 "css-text-transform-case": {
  "uppercase of a ligature": "html(\"<p style=\\\"text-transform:uppercase\\\" lang=\\\"\\\">\\ufb01n</p>\"); same($('p').innerText, \"FIN\");",
  "final sigma": "html(\"<p style=\\\"text-transform:lowercase\\\" lang=\\\"\\\">\\u039f\\u0394\\u039f\\u03a3</p>\"); same($('p').innerText, \"οδος\");",
  "capitalize after a hyphen": "html(\"<p style=\\\"text-transform:capitalize\\\" lang=\\\"\\\">hello-world</p>\"); same($('p').innerText, \"Hello-World\");",
 },
 "css-filter-interpolation": {
  "blur halfway": "html('<div id=a>x</div>'); const e = $('#a'); const an = e.animate([{ filter: \"blur(0px)\" }, { filter: \"blur(4px)\" }], { duration: 1000, fill: 'both' }); an.pause(); an.currentTime = 500; same(cs(e, 'filter'), \"blur(2px)\");",
  "from none": "html('<div id=a>x</div>'); const e = $('#a'); const an = e.animate([{ filter: \"none\" }, { filter: \"brightness(3)\" }], { duration: 1000, fill: 'both' }); an.pause(); an.currentTime = 500; same(cs(e, 'filter'), \"brightness(2)\");",
 },
 "css-spacing-normal-interpolation": {
  "letter-spacing from normal": "html('<div id=a>x</div>'); const e = $('#a'); const an = e.animate([{ letterSpacing: \"normal\" }, { letterSpacing: \"4px\" }], { duration: 1000, fill: 'both' }); an.pause(); an.currentTime = 500; same(cs(e, 'letterSpacing'), \"2px\");",
 },
 "css-details-content": {
  "color is inherited by the content": "css(\"body{margin:0;font:10px/10px monospace} .d::details-content{color:red}\"); html(\"<details open class=d><summary>s</summary><div class=r>x</div></details>\"); same(cs('.r', 'color'), 'rgb(255, 0, 0)');",
  "padding moves the content": "css(\"body{margin:0;font:10px/10px monospace} .d::details-content{padding-left:20px}\"); html(\"<details open class=d><summary>s</summary><div class=r>x</div></details>\"); same(box('.r').x, 20);",
 },
};
