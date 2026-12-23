// Cases each task must pass.
export default {
  "css-mathml-fractions-rows": {
    "a fraction stacks numerator over denominator": "const m=b=>html('<math>'+b+'</math>'); const r=id=>box('#'+id); const mid=id=>(r(id).top+r(id).bottom)/2; m('<mfrac><mn id=a>1</mn><mn id=b>2</mn></mfrac>'); need(r('b').top>=r('a').bottom-1,r('a').bottom+' '+r('b').top)",
    "mspace takes its width and hidden parts hide": "const m=b=>html('<math>'+b+'</math>'); const r=id=>box('#'+id); const mid=id=>(r(id).top+r(id).bottom)/2; m('<mspace id=a width=\"30px\" height=\"10px\"></mspace><mphantom id=p><mi>x</mi></mphantom>'); same(r('a').width,30); same(cs('#p','visibility'),'hidden')",
  },
  "css-mathml-scripts-roots": {
    "superscript and subscript are raised and lowered": "const m=b=>html('<math>'+b+'</math>'); const r=id=>box('#'+id); const mid=id=>(r(id).top+r(id).bottom)/2; m('<msup><mi id=a>x</mi><mn id=b>2</mn></msup><msub><mi id=c>y</mi><mn id=d>1</mn></msub>'); need(r('b').left>=r('a').right-1 && mid('b')<mid('a')-2,'sup'); need(r('d').left>=r('c').right-1 && mid('d')>mid('c')+2,'sub')",
    "over and under scripts sit above and below": "const m=b=>html('<math>'+b+'</math>'); const r=id=>box('#'+id); const mid=id=>(r(id).top+r(id).bottom)/2; m('<munderover><mi id=a>x</mi><mn id=u>1</mn><mn id=o>2</mn></munderover>'); need(mid('u')>mid('a')+4,'under'); need(mid('o')<mid('a')-4,'over')",
  },
  "svg-use-symbol-geometry": {
    "a use of a symbol has the size it asks for": "const sym='<svg width=200 height=200><symbol id=s viewBox=\"0 0 10 10\"><rect width=10 height=10 /></symbol>'; html(sym+'<use href=\"#s\" width=40 height=30 /></svg>'); const b=$('use').getBBox(); same([b.x,b.width,b.height],[5,30,30])",
    "a symbol without a viewBox keeps its content size": "const sym='<svg width=200 height=200><symbol id=s viewBox=\"0 0 10 10\"><rect width=10 height=10 /></symbol>'; html('<svg width=200 height=200><symbol id=t><rect width=10 height=12 /></symbol><use href=\"#t\" x=3 /></svg>'); const b=$('use').getBBox(); same([b.x,b.width,b.height],[3,10,12])",
  },
  "svg-image-foreignobject": {
    "html in a foreignObject is drawn": "const draw=async (body,w=20,h=20,url)=>{const s='<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"'+w+'\" height=\"'+h+'\">'+body+'</svg>'; const i=new Image(); i.src=url==='blob'?URL.createObjectURL(new Blob([s],{type:'image/svg+xml'})):'data:image/svg+xml,'+encodeURIComponent(s); await i.decode(); const c=document.createElement('canvas'); c.width=w; c.height=h; const g=c.getContext('2d'); g.drawImage(i,0,0); return (x,y)=>[...g.getImageData(x,y,1,1).data];}; const fo=(inner,a='x=\"0\" y=\"0\" width=\"20\" height=\"20\"')=>'<foreignObject '+a+'><div xmlns=\"http://www.w3.org/1999/xhtml\">'+inner+'</div></foreignObject>'; const RED=[255,0,0,255], NONE=[0,0,0,0], BLUE=[0,0,255,255], sq=(c,w=10,h=10)=>'<div style=\"width:'+w+'px;height:'+h+'px;background:'+c+'\"></div>'; const p=await draw(fo(sq('red'))); same([p(5,5),p(15,15)],[RED,NONE])",
    "its own style sheet applies": "const draw=async (body,w=20,h=20,url)=>{const s='<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"'+w+'\" height=\"'+h+'\">'+body+'</svg>'; const i=new Image(); i.src=url==='blob'?URL.createObjectURL(new Blob([s],{type:'image/svg+xml'})):'data:image/svg+xml,'+encodeURIComponent(s); await i.decode(); const c=document.createElement('canvas'); c.width=w; c.height=h; const g=c.getContext('2d'); g.drawImage(i,0,0); return (x,y)=>[...g.getImageData(x,y,1,1).data];}; const fo=(inner,a='x=\"0\" y=\"0\" width=\"20\" height=\"20\"')=>'<foreignObject '+a+'><div xmlns=\"http://www.w3.org/1999/xhtml\">'+inner+'</div></foreignObject>'; const RED=[255,0,0,255], NONE=[0,0,0,0], BLUE=[0,0,255,255], sq=(c,w=10,h=10)=>'<div style=\"width:'+w+'px;height:'+h+'px;background:'+c+'\"></div>'; const p=await draw('<style>.q{width:20px;height:20px;background:blue}</style>'+fo('<div class=\"q\"></div>')); same(p(15,15),BLUE)",
  },
  "css-shape-outside-floats": {
    "text wraps an inset shape": "const wrap=(shape,extra='',side='left',txt='<span>a</span>')=>html('<div style=\"width:200px;line-height:20px;font-size:10px;text-align:'+side+'\"><i style=\"float:'+side+';width:100px;height:100px;shape-outside:'+shape+';'+extra+'\"></i>'+txt+'</div>'); const L=(s='span')=>box(s).left-box('div').left; wrap('inset(0 80px 0 0)'); same(L(),20)",
    "text wraps a polygon": "const wrap=(shape,extra='',side='left',txt='<span>a</span>')=>html('<div style=\"width:200px;line-height:20px;font-size:10px;text-align:'+side+'\"><i style=\"float:'+side+';width:100px;height:100px;shape-outside:'+shape+';'+extra+'\"></i>'+txt+'</div>'); const L=(s='span')=>box(s).left-box('div').left; wrap('polygon(0 0,40px 0,40px 100px,0 100px)'); same(L(),40)",
  },
  "css-font-load-network-error": {
    "load() rejects with a NetworkError": "const bad=()=>new FontFace('nn','url(/no.woff)'); same(await rejects(bad().load()),'NetworkError')",
    "document.fonts.load rejects the same way": "const bad=()=>new FontFace('nn','url(/no.woff)'); css('@font-face{font-family:nf;src:url(/no2.woff)}'); same(await rejects(document.fonts.load('10px nf')),'NetworkError')",
  },
};
