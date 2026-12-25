// CSS: value parsing, style sheets, the cascade and computed values.
import ks_hints;
import ks_container;
import ks_fontrules;
import ks_color;
import ks_counter;
import ks_css_tables;
import ks_math;
import ks_html;
import es_math;

const KEEP_FONT_FEATURE: i64 = 8;
const KEEP_MOTION: i64 = 13;
const KEEP_CLONE: i64 = 20;
const KEEP_MATH: i64 = 14;

// Value kinds CV_* are defined in es_core.goose.

const U_VI: i64 = 31; const U_VB: i64 = 32;
const U_DPI: i64 = 33; const U_DPCM: i64 = 34; const U_DPPX: i64 = 35;
const U_CQW: i64 = 90; const U_CQH: i64 = 91; const U_CQMIN: i64 = 92; const U_CQMAX: i64 = 93;
const U_PX: i64 = 0; const U_PCT: i64 = 1; const U_EM: i64 = 2; const U_REM: i64 = 3; const U_VW: i64 = 4;
const U_VH: i64 = 5; const U_VMIN: i64 = 6; const U_VMAX: i64 = 7; const U_CH: i64 = 8; const U_EX: i64 = 9;
const U_PT: i64 = 10; const U_PC: i64 = 11; const U_IN: i64 = 12; const U_CM: i64 = 13; const U_MM: i64 = 14;
const U_Q: i64 = 15; const U_FR: i64 = 16; const U_DEG: i64 = 17; const U_S: i64 = 18; const U_MS: i64 = 19;
const U_RAD: i64 = 20; const U_TURN: i64 = 21; const U_LH: i64 = 22; const U_GRAD: i64 = 23;
const U_RLH: i64 = 24; const U_CAP: i64 = 25; const U_IC: i64 = 26; const U_RCH: i64 = 27; const U_REX: i64 = 28; const U_RCAP: i64 = 29; const U_RIC: i64 = 30;

// Token kinds.
const VT_IDENT: i64 = 1;   // s = lowercase atom
const VT_NUM: i64 = 2;     // a
const VT_DIM: i64 = 3;     // a, s = unit
const VT_HASH: i64 = 4;    // lo..hi without '#'
const VT_STR: i64 = 5;     // s = string
const VT_FUNC: i64 = 6;    // s = name atom; lo..hi inner text
const VT_CHAR: i64 = 7;    // s = code unit

const SH_MARGIN: i64 = 1; const SH_PADDING: i64 = 2; const SH_BORDER: i64 = 3; const SH_BTOP: i64 = 4;
const SH_BRIGHT: i64 = 5; const SH_BBOTTOM: i64 = 6; const SH_BLEFT: i64 = 7; const SH_BWIDTH: i64 = 8;
const SH_BSTYLE: i64 = 9; const SH_BCOLOR: i64 = 10; const SH_RADIUS: i64 = 11; const SH_BACKGROUND: i64 = 12;
const SH_FONT: i64 = 13; const SH_FLEX: i64 = 14; const SH_FLOW: i64 = 15; const SH_GAP: i64 = 16;
const SH_OVERFLOW: i64 = 17; const SH_INSET: i64 = 18; const SH_LIST: i64 = 19; const SH_OUTLINE: i64 = 20;
const SH_DECO: i64 = 21; const SH_GCOL: i64 = 22; const SH_GROW: i64 = 23; const SH_GAREA: i64 = 24;
const SH_PITEMS: i64 = 25; const SH_PCONTENT: i64 = 26; const SH_PSELF: i64 = 27; const SH_MINLINE: i64 = 28;
const SH_MBLOCK: i64 = 29; const SH_PINLINE: i64 = 30; const SH_PBLOCK: i64 = 31; const SH_IINLINE: i64 = 32;
const SH_IBLOCK: i64 = 33; const SH_ALIAS: i64 = 34; const SH_GTEMPLATE: i64 = 35; const SH_BINLINE: i64 = 36;
const SH_BBLOCK: i64 = 37; const SH_ALL: i64 = 38; const SH_GRID: i64 = 41; const SH_TRANSITION: i64 = 39; const SH_ANIMATION: i64 = 40;
const SH_MASK: i64 = 42; const SH_CORNER: i64 = 43; const SH_BIMAGE: i64 = 44;
const SH_PAIRS: i64 = 45; // border-block-width .. border-inline-color
const SH_SCROLL_MARGIN: i64 = 58;
const SH_SCROLL_BLOCK: i64 = 59;
const SH_SCROLL_INLINE: i64 = 60;
const SH_COLUMNS: i64 = 61;
const SH_TEXT_WRAP: i64 = 62;
const SH_LINE_CLAMP: i64 = 63;
const SH_WEBKIT_CLAMP: i64 = 64;
const SH_FONT_SYNTHESIS: i64 = 65;
const CSS_SHORTS = "font-synthesis 65 scroll-margin 58 scroll-margin-block 59 scroll-margin-inline 60 columns 61 -webkit-columns 61 margin 1 padding 2 border 3 border-top 4 border-right 5 border-bottom 6 border-left 7 border-width 8 border-style 9 border-color 10 border-radius 11 background 12 font 13 flex 14 flex-flow 15 gap 16 grid-gap 16 overflow 17 inset 18 list-style 19 outline 20 text-decoration 21 grid-column 22 grid-row 23 grid-area 24 place-items 25 place-content 26 place-self 27 margin-inline 28 margin-block 29 padding-inline 30 padding-block 31 inset-inline 32 inset-block 33 grid-template 35 grid 41 border-inline 36 border-block 37 all 38 transition 39 animation 40 -webkit-transition 39 -webkit-animation 40 mask 42 -webkit-mask 42 corner-shape 43 corner-top-shape 52 corner-right-shape 53 corner-bottom-shape 54 corner-left-shape 55 corner-block-start-shape 52 corner-inline-end-shape 53 corner-block-end-shape 54 corner-inline-start-shape 55 line-clamp 63 -webkit-line-clamp 64 text-wrap 62 text-wrap-mode 56 white-space-collapse 57 border-image 44 border-block-width 45 border-inline-width 46 border-block-style 47 border-inline-style 48 border-block-color 49 border-inline-color 50 container 51 border-block-start 4 border-inline-end 5 border-block-end 6 border-inline-start 7";
const SH_WRAP: i64 = 56; const SH_COLLAPSE: i64 = 57;
const SH_CORNERS: i64 = 52; // corner-top-shape and so on around
// Aliases: name and the longhand it stands for.
const CSS_ALIASES = "scroll-margin-block-start scroll-margin-top scroll-margin-inline-end scroll-margin-right scroll-margin-block-end scroll-margin-bottom scroll-margin-inline-start scroll-margin-left -webkit-mask-image mask-image -webkit-mask-position mask-position -webkit-mask-size mask-size -webkit-mask-repeat mask-repeat -webkit-mask-origin mask-origin -webkit-mask-clip mask-clip -webkit-mask-composite mask-composite -webkit-mask-mode mask-mode -webkit-clip-path clip-path -webkit-filter filter -webkit-background-clip background-clip -webkit-background-size background-size -webkit-background-origin background-origin -webkit-backdrop-filter backdrop-filter word-wrap overflow-wrap grid-row-gap row-gap grid-column-gap column-gap margin-inline-start margin-left margin-inline-end margin-right margin-block-start margin-top margin-block-end margin-bottom padding-inline-start padding-left padding-inline-end padding-right padding-block-start padding-top padding-block-end padding-bottom inset-inline-start left inset-inline-end right inset-block-start top inset-block-end bottom border-inline-start-width border-left-width border-inline-end-width border-right-width border-start-start-radius border-top-left-radius border-start-end-radius border-top-right-radius border-end-start-radius border-bottom-left-radius border-end-end-radius border-bottom-right-radius inline-size width block-size height min-inline-size min-width max-inline-size max-width min-block-size min-height max-block-size max-height -webkit-user-select user-select -webkit-appearance appearance -webkit-box-shadow box-shadow -webkit-transform transform -webkit-text-fill-color color -webkit-flex-grow flex-grow overflow-inline overflow-x overflow-block overflow-y border-block-start-width border-top-width border-block-end-width border-bottom-width border-inline-start-color border-left-color border-inline-end-color border-right-color border-inline-start-style border-left-style border-inline-end-style border-right-style border-block-start-color border-top-color border-block-end-color border-bottom-color border-block-start-style border-top-style border-block-end-style border-bottom-style corner-start-start-shape corner-top-left-shape corner-start-end-shape corner-top-right-shape corner-end-start-shape corner-bottom-left-shape corner-end-end-shape corner-bottom-right-shape";

// The user agent style sheet.
// The number of a namespace beyond the known ones.
fn ns_index(es: Es&, uri: i64) -> i64 {
    let a = intern(es, uri);
    for i in es.ns_uris.len { if es.ns_uris[i] == a { return 7 + i; } }
    es.ns_uris.push(a);
    return 6 + es.ns_uris.len;
}
fn ua_css(b: u8[>..]&) {
    b.append("@namespace url(http://www.w3.org/1999/xhtml);\n@namespace math url(http://www.w3.org/1998/Math/MathML);\nstyle,script,title,desc,metadata{display:none}*|*:root{color:canvastext}\n");
    b.append("html,address,blockquote,body,center,dialog,dir,div,dl,dt,dd,fieldset,figcaption,figure,footer,form,header,hgroup,hr,legend,listing,main,menu,nav,ol,optgroup,option,p,plaintext,pre,search,section,article,aside,summary,ul,xmp,h1,h2,h3,h4,h5,h6,details{display:block}\n");
    b.append("area,base,basefont,datalist,head,link,meta,noembed,noframes,param,rp,script,style,template,title{display:none}@media (scripting:enabled){noscript{display:none}}\n");
    b.append("[hidden]:not([hidden=until-found i]){display:none}[hidden=until-found i]{content-visibility:hidden}embed[hidden]{display:inline;width:0;height:0}\n");
    b.append("frame{display:block!important;position:static!important;overflow:clip}frameset{display:block!important;position:static!important;width:auto!important;height:100vh!important}\n");
    b.append("[dir]:dir(ltr),bdi:dir(ltr),input[type=tel i]:dir(ltr){direction:ltr}[dir]:dir(rtl),bdi:dir(rtl){direction:rtl}\n");
    b.append("address,blockquote,center,div,figure,figcaption,footer,form,header,hr,legend,listing,main,p,plaintext,pre,search,summary,xmp,article,aside,h1,h2,h3,h4,h5,h6,hgroup,nav,section,table,caption,colgroup,col,thead,tbody,tfoot,tr,td,th,dir,dd,dl,dt,menu,ol,ul,li,bdi,output,[dir=ltr i],[dir=rtl i],[dir=auto i]{unicode-bidi:isolate}\n");
    b.append("bdo,bdo[dir]{unicode-bidi:isolate-override}\n");
    b.append("input[dir=auto i]:is([type=search i],[type=tel i],[type=url i],[type=email i]),textarea[dir=auto i],pre[dir=auto i]{unicode-bidi:plaintext}\n");
    b.append("legend{display:block;padding-inline:2px}\n");
    b.append("details>summary:first-of-type{display:list-item;counter-increment:list-item 0;list-style:disclosure-closed inside}details[open]>summary:first-of-type{list-style-type:disclosure-open}\n");
    b.append("input[type=hidden i]{display:none}\n");
    b.append("body{margin:8px}\n");
    b.append("p,dl,blockquote,figure,ul,ol,menu,dir,pre{margin-block:1em}\n");
    b.append(":is(dir,dl,menu,ol,ul) :is(dir,dl,menu,ol,ul){margin-block:0}\n");
    b.append("blockquote,figure{margin-inline:40px}\n");
    b.append("dd{margin-inline-start:40px}\n");
    b.append("ul,ol,menu,dir{padding-inline-start:40px}\n");
    b.append("ol{list-style-type:decimal}\n");
    b.append("dir,menu,ul{list-style-type:disc}\n");
    b.append("ol,ul,menu{counter-reset:list-item}\n");
    b.append("q::before{content:open-quote}\nq::after{content:close-quote}\n");
    b.append(":is(dir,menu,ol,ul) :is(dir,menu,ul){list-style-type:circle}\n:is(dir,menu,ol,ul) :is(dir,menu,ol,ul) :is(dir,menu,ul){list-style-type:square}\n");
    b.append("li{display:list-item;text-align:match-parent}\n");
    b.append("nobr{white-space:nowrap}\n");
    b.append("summary{display:block}\n");
    b.append("h1{font-size:2em;margin-block:.67em;font-weight:bold}\n");
    b.append("h2{font-size:1.5em;margin-block:.83em;font-weight:bold}\n");
    b.append("h3{font-size:1.17em;margin-block:1em;font-weight:bold}\n");
    b.append("h4{margin-block:1.33em;font-weight:bold}\n");
    b.append("h5{font-size:.83em;margin-block:1.67em;font-weight:bold}\n");
    b.append("h6{font-size:.67em;margin-block:2.33em;font-weight:bold}\n");
    b.append("b,strong,th{font-weight:bold}\n");
    b.append("i,em,cite,dfn,var,address{font-style:italic}\n");
    b.append("u,ins{text-decoration:underline}\n");
    b.append("s,del,strike{text-decoration:line-through}\n");
    b.append("code,kbd,samp,tt,pre,xmp,listing{font-family:monospace}\n");
    b.append("pre,xmp,listing{white-space:pre}\n");
    b.append("small{font-size:smaller}\n");
    b.append("big{font-size:larger}\n");
    b.append("sub{vertical-align:sub;font-size:smaller}\n");
    b.append("sup{vertical-align:super;font-size:smaller}\n");
    b.append("mark{background-color:yellow;color:black}\n");
    b.append("center{text-align:center}\n");
    b.append("a:link{color:linktext;text-decoration:underline;cursor:pointer}\n");
    b.append("hr{color:gray;border:1px inset;margin:.5em auto;overflow:hidden}\n");
    b.append("table{display:table;border-spacing:2px;box-sizing:border-box;text-indent:0}\n");
    b.append("caption{display:table-caption;text-align:-webkit-center}\n");
    b.append("thead{display:table-header-group;vertical-align:middle}\n");
    b.append("tbody{display:table-row-group;vertical-align:middle}\n");
    b.append("tfoot{display:table-footer-group;vertical-align:middle}\n");
    b.append("tr{display:table-row;vertical-align:inherit}\n");
    b.append("td,th{display:table-cell;vertical-align:inherit;padding:1px}\n");
    b.append("th{text-align:center}\n");
    b.append("col{display:table-column}\n");
    b.append("colgroup{display:table-column-group}\n");
    b.append("geolocation,usermedia,install{display:inline-block;vertical-align:middle;background-color:buttonface;color:buttontext;border:1px solid;border-radius:3px;padding:8px 16px;cursor:pointer}\n");
    b.append("input,textarea,select,button,meter,progress{appearance:auto}input[type=hidden i]{appearance:none}\n");
    b.append("input,textarea,select,button{font:10pt sans-serif;margin:0;display:inline-block;color:fieldtext;letter-spacing:normal;word-spacing:normal;line-height:normal;text-transform:none;text-indent:0;text-shadow:none;text-align:start;cursor:default}\n");
    b.append("input,textarea{background-color:field;border:2px inset #767676;padding-block:1px;padding-inline:2px;cursor:text}\n");
    b.append("input[type=search i]{box-sizing:border-box}input:is([type=date i],[type=time i],[type=month i],[type=week i],[type=datetime-local i]){font-family:monospace;padding:0;padding-inline-start:1px}\n");
    b.append("textarea{white-space:pre-wrap;overflow-wrap:break-word;font-family:monospace;padding:2px;border:1px solid #767676;resize:both}\n");
    b.append("textarea[wrap=off i]{white-space:pre;overflow-wrap:normal}\n");
    b.append("select{overflow-inline:hidden;overflow-block:scroll;box-sizing:border-box;border:1px solid #767676;background-color:buttonface;border-radius:0;white-space:pre}option,optgroup{white-space:nowrap}option{font-weight:normal;padding-inline:2px;padding-block-end:1px;min-block-size:1.2em}\n");
    b.append("select:disabled{border-color:rgba(118,118,118,.3)}option:disabled,optgroup:disabled{color:graytext}optgroup{font-weight:bolder}optgroup option{padding-left:20px}select hr{margin:.5em 0 0;border:0}\n");
    b.append("select:is([size],[multiple]) option{line-height:normal}\n");
    // A focused list box keeps the selected foreground and background
    // even when an author sets important colors on the option.
    let list_box = "select:is([multiple]:not([size='1']),[size]:not([size='1'],[size='0'],[size=''])):not(:-ks-base)";
    b.append(list_box); b.append(" option:checked{background-color:#cecece;color:#101010}\n");
    b.append(list_box); b.append(" option:checked:disabled,");
    b.append(list_box); b.append(":disabled option:checked{color:graytext}\n");
    b.append(list_box); b.append(":focus option:checked{background-color:#1967d2!important;color:#fff!important}\n");
    b.append(list_box); b.append(":focus option:checked:disabled,");
    b.append(list_box); b.append(":focus:disabled option:checked{background-color:#c8c8c8!important}\n");
    b.append("button,input[type=submit i],input[type=button i],input[type=reset i]{padding-block:1px;padding-inline:6px;border:2px outset buttonborder;background-color:buttonface;color:buttontext;text-align:center;box-sizing:border-box;cursor:default}\n");
    b.append("input[type=checkbox i],input[type=radio i]{margin:3px 3px 3px 4px;padding:0;border:0;box-sizing:border-box;background-color:transparent;cursor:default}\n");
    b.append("input[type=radio i]{margin:3px 3px 0 5px}\n");
    b.append("input[type=file i],input[type=image i]{border:0;padding:0;background-color:transparent}\n");
    b.append("input[type=color i]{inline-size:50px;block-size:27px;box-sizing:border-box;border:1px solid buttonborder;background-color:buttonface;padding-block:1px;padding-inline:2px}\n");
    b.append("input[type=range i]{border:0;padding:0;margin:2px;background-color:transparent}\n");
    b.append("input:is([type=button i],[type=submit i],[type=reset i],[type=color i]){overflow-clip-margin:0px!important}input[type=image i]{overflow-clip-margin:content-box!important}\n");
    b.append("input:not([type=range i],[type=checkbox i],[type=radio i]){overflow:clip!important}textarea{overflow:auto}:is(input,textarea,button):disabled{color:#545454}select:disabled,select:disabled option{color:graytext}\n");
    b.append(":is(input,textarea):disabled{border-color:rgba(118,118,118,.3);background-color:rgba(239,239,239,.3)}input:is([type=checkbox i],[type=radio i],[type=range i],[type=file i]):disabled{background-color:transparent}\n");
    b.append(":is(button,input[type=submit i],input[type=button i],input[type=reset i],input[type=color i]):disabled{color:rgba(16,16,16,.3);border-color:rgba(118,118,118,.3);background-color:rgba(239,239,239,.3)}\n");
    b.append("*|marker,*|foreignObject{overflow:hidden}img,*|svg,canvas,video,iframe,embed,object{overflow:clip}\n");
    b.append("progress,meter{display:inline-block;box-sizing:border-box;inline-size:10em;block-size:1em;vertical-align:-.2em}meter{inline-size:5em}\n");
    b.append("audio:not([controls]){display:none}\n");
    b.append("iframe{border:2px inset}\n");
    b.append("fieldset{margin-inline:2px;border:2px groove rgb(239,239,239);padding:.35em .75em .625em;min-inline-size:min-content}\n");
    b.append("details::details-content{display:block;content-visibility:hidden}details[open]::details-content{content-visibility:visible}\n");
    b.append("::scroll-marker-group{display:block;contain:size layout}::scroll-marker,::column::scroll-marker{color:linktext;text-decoration:underline;cursor:pointer}\n");
    b.append("::scroll-button(*){display:inline-block;appearance:auto;box-sizing:border-box;padding-block:1px;padding-inline:6px;border:2px outset buttonborder;background-color:buttonface;color:buttontext;font:10pt sans-serif;letter-spacing:normal;word-spacing:normal;line-height:normal;text-transform:none;text-indent:0;text-shadow:none;text-align:center;cursor:default}\n");
    b.append("::scroll-button(*):disabled{color:rgba(16,16,16,.3);border-color:rgba(118,118,118,.3);background-color:rgba(239,239,239,.3)}::scroll-button(*):focus-visible,::scroll-marker:focus-visible,::column::scroll-marker:focus-visible{outline:2px auto #101010}\n");
    b.append("details::-internal-summary{display:list-item;counter-increment:list-item 0;list-style:disclosure-closed inside}details[open]::-internal-summary{list-style-type:disclosure-open}details::-internal-summary:focus-visible{outline:2px auto #101010}\n");
    b.append("dialog{position:absolute;inset-inline:0;width:fit-content;height:fit-content;margin:auto;border:3px solid;padding:1em;background-color:canvas;color:canvastext}\n");
    b.append("dialog:not([open]):not(:popover-open){display:none}\n");
    b.append("dialog:modal{position:fixed;visibility:visible;inset-block:0;max-width:calc(100% - 2em - 6px);max-height:calc(100% - 2em - 6px);overflow:auto}\n");
    b.append("::backdrop{display:block;position:fixed;inset:0}\n");
    b.append("dialog::backdrop{background-color:rgba(0,0,0,.1)}\n");
    b.append("[popover]{position:fixed;inset:0;width:fit-content;height:fit-content;margin:auto;border:solid;padding:.25em;overflow:auto;color:canvastext;background-color:canvas}\n");
    b.append("[popover]:not(:popover-open):not(dialog[open]){display:none}\n");
    b.append("[popover]:popover-open::backdrop{pointer-events:none}\n");
    b.append("option,optgroup{display:block}\n");
    b.append("slot{display:contents}\n");
    ua_base_select(b);
    b.append("marquee{display:inline-block;width:-webkit-fill-available;overflow:hidden;white-space:nowrap;text-align:initial}\n");
    b.append("ruby{display:ruby}rb{display:ruby-base}rtc{display:ruby-text-container;font-size:50%}rtc>rt{font-size:inherit}rt{display:ruby-text;font-size:50%;line-height:normal;text-align:start;text-emphasis:none}ruby,rt{text-indent:0}\n");
    b.append("rt:lang(zh){ruby-align:center}rt:lang(zh-TW){font-size:30%}\n");
    b.append("br[clear=left i]{clear:left}br[clear=right i]{clear:right}br[clear=all i],br[clear=both i]{clear:both}\n");
    b.append(":focus-visible{outline:2px auto #101010}\n");
    b.append("::view-transition{display:block;position:absolute;inset:0}::view-transition-group(*){display:block;position:absolute;top:0;left:0;animation-duration:.25s;animation-fill-mode:both}\n");
    b.append("::view-transition-image-pair(*){display:block;position:absolute;inset:0}::view-transition-group-children(*){display:block;position:absolute;inset:0;border-style:solid;border-color:transparent}\n");
    b.append("::view-transition-old(*),::view-transition-new(*){display:block;position:absolute;inset-block-start:0;inline-size:100%;block-size:auto}\n");
    b.append("::view-transition-image-pair(*),::view-transition-group-children(*),::view-transition-old(*),::view-transition-new(*){animation-duration:inherit;animation-fill-mode:inherit;animation-delay:inherit;animation-timing-function:inherit;animation-iteration-count:inherit;animation-direction:inherit;animation-play-state:inherit}\n");
}

fn ua_base_select(b: u8[>..]&) {
    // Controls that ask for `appearance: base-select`. What is written here
    // is in the standard, so that a page can count on it.
    b.append("select:-ks-base{box-sizing:border-box;display:inline-flex;gap:.5em;padding-block:.25em;padding-inline:.5em;border:1px solid currentColor;border-radius:.5em;background-color:transparent;color:inherit;font:inherit;letter-spacing:inherit;word-spacing:inherit;text-transform:inherit;text-indent:inherit;text-shadow:inherit;text-align:inherit;white-space:initial;overflow:visible;user-select:none;min-inline-size:calc-size(auto,max(size,24px));min-block-size:calc-size(auto,max(size,24px,1lh))}\n");
    b.append("select:-ks-base:enabled:hover{background-color:color-mix(in oklab,currentColor 10%,transparent)}select:-ks-base:enabled:active{background-color:color-mix(in oklab,currentColor 20%,transparent)}\n");
    b.append("select:-ks-base:disabled{color:color-mix(in oklab,currentColor 50%,transparent)}\n");
    b.append("select>button:-ks-select-button:-ks-base{all:unset;display:contents!important}\n");
    b.append("select::picker-icon{content:counter(fake-counter-name,disclosure-open);display:block;margin-inline-start:auto}\n");
    b.append("::picker(select){display:block}::picker(select):not(:popover-open){display:none}::picker(select):not(:-ks-base){display:none!important}::picker(select)::backdrop{display:block;position:fixed;inset:0;pointer-events:none}\n");
    b.append("::picker(select):-ks-base{position:fixed;inset:auto;box-sizing:border-box;width:fit-content;height:fit-content;margin:0;border:1px solid;padding:0;color:canvastext;background-color:canvas;overflow:auto;min-inline-size:anchor-size(self-inline);min-block-size:1lh;max-block-size:stretch;position-area:block-end span-inline-end;position-try-order:most-block-size;position-try-fallbacks:block-start span-inline-end,block-end span-inline-start,block-start span-inline-start}\n");
    b.append("option:-ks-base{font-weight:inherit;min-inline-size:24px;min-block-size:max(24px,1lh);padding-inline:.5em;padding-block-end:0;display:flex;align-items:center;gap:.5em;white-space:nowrap;line-height:inherit}\n");
    b.append("option:-ks-base::checkmark{content:'\\2713'/''}option:-ks-base:not(:checked)::checkmark{visibility:hidden}\n");
    b.append("option:-ks-base:enabled:hover{background-color:color-mix(in oklab,currentColor 10%,transparent)}option:-ks-base:enabled:active{background-color:color-mix(in oklab,currentColor 20%,transparent)}\n");
    b.append("option:-ks-base:disabled{color:color-mix(in oklab,currentColor 50%,transparent)}\n");
    b.append("select:-ks-base[hidden],option:-ks-base[hidden]{display:none}optgroup:-ks-base{color:inherit;white-space:inherit}optgroup:-ks-base:disabled{color:color-mix(in oklab,currentColor 50%,transparent)}optgroup option:-ks-base{padding-left:.5em;font-weight:normal}optgroup legend:-ks-base{padding-inline:.5em;min-block-size:1lh}select hr:-ks-base{margin:.5em auto;border:1px inset}\n");
    // A list is a box that scrolls, as tall as its size says.
    b.append("select:-ks-base:-ks-list{display:inline-block;box-sizing:content-box;padding:0;border-radius:0;overflow:auto;gap:normal;white-space:normal;vertical-align:baseline;background-color:transparent;cursor:auto}\n");
    b.append("select:-ks-list:disabled option:-ks-base:disabled,select:-ks-list optgroup:disabled option:-ks-base:not([disabled]):disabled{color:inherit}select:-ks-list option:-ks-base{line-height:inherit;cursor:auto}\n");
}

var W_PERSPECTIVE: i64 = -1;
var W_WEBKIT_PERSPECTIVE: i64 = -1;
var W_FONT_PROP: i64 = -1;
var W_VIEW_TRANSITION_NAME: i64 = -1;

fn css_str_holds_ci(es: const Es&, id: i64, w: const u8[:]) -> bool {
    let s = es.strs[id];
    var i: i64 = 0;
    while i + w.len <= s.len {
        var ok = true;
        for c, k in w { var u = es.units[s.start + i + k] as i64; if u >= 'A' && u <= 'Z' { u += 32; } if u != (c as i64) { ok = false; break; } }
        if ok { return true; }
        i += 1;
    }
    return false;
}

fn css_init(es: Es&) {
    // The initial values and the browser's own sheet say nothing of the page.
    let sizes = es.has_intrinsic_sizes;
    let flow = es.has_reading_flow;
    let parts = es.any_parts; let column = es.any_column;
    css_keywords(es);
    W_PERSPECTIVE = atom(es, "perspective");
    W_WEBKIT_PERSPECTIVE = atom(es, "-webkit-perspective");
    W_FONT_PROP = atom(es, "font");
    W_VIEW_TRANSITION_NAME = atom(es, "view-transition-name");
    for w in [W_TRANSLATE, W_ROTATE, W_SCALE] { es.keep_bits.insert(w, 1); }
    for w in [W_MATH_STYLE, W_MATH_DEPTH, W_MATH_SHIFT] { es.keep_bits.insert(w, KEEP_MATH); }
    for w in ["box-decoration-break", "-webkit-box-decoration-break"] { es.keep_bits.insert(atom(es, w), KEEP_CLONE); }
    for w in [W_OFFSET, W_OFFSET_PATH] { es.keep_bits.insert(w, KEEP_MOTION); }
    for w in [W_PERSPECTIVE, atom(es, "transform-style"), atom(es, "backface-visibility"), W_WEBKIT_PERSPECTIVE, atom(es, "-webkit-transform-style"), atom(es, "-webkit-backface-visibility"), W_VIEW_TRANSITION_NAME] { es.keep_bits.insert(w, 4); }
    for w in [atom(es, "columns"), atom(es, "column-width"), atom(es, "-webkit-columns"), atom(es, "-webkit-column-width"), atom(es, "-webkit-column-count")] { es.keep_bits.insert(w, 2); }
    for w in ["font-variant", "font-variant-caps", "font-variant-ligatures", "font-variant-numeric", "font-variant-position", "font-variant-alternates", "font-variant-east-asian", "font-kerning", "font-feature-settings", "-webkit-font-feature-settings", "font-width", "font-stretch", "font-variation-settings", "font-optical-sizing", "font-size-adjust", "font-palette", "font"] {
        es.keep_bits.insert(atom(es, w), KEEP_FONT_FEATURE);
    }
    es.keep_bits.insert(atom(es, "column-height"), 12);
    es.keep_bits.insert(atom(es, "frame-sizing"), 21);
    es.keep_bits.insert(atom(es, "text-box-trim"), 5);
    for w in [atom(es, "rule"), atom(es, "column-rule"), atom(es, "row-rule"), atom(es, "rule-style"), atom(es, "column-rule-style"), atom(es, "row-rule-style"), atom(es, "-webkit-column-rule"), atom(es, "-webkit-column-rule-style")] { es.keep_bits.insert(w, 11); }
    es.keep_bits.insert(atom(es, "alignment-baseline"), 6);
    for w in [atom(es, "text-emphasis-style"), atom(es, "text-emphasis"), atom(es, "-webkit-text-emphasis-style"), atom(es, "-webkit-text-emphasis")] { es.keep_bits.insert(w, 7); }
    es.keep_bits.insert(atom(es, "scroll-snap-type"), 9);
    es.keep_bits.insert(atom(es, "scroll-initial-target"), 24);
    es.keep_bits.insert(atom(es, "interactivity"), 23);
    for w in ["scroll-marker-group", "scroll-target-group"] { es.keep_bits.insert(atom(es, w), 22); }
    for w in ["contain-intrinsic-width", "contain-intrinsic-height", "contain-intrinsic-inline-size", "contain-intrinsic-block-size", "contain-intrinsic-size"] {
        es.keep_bits.insert(atom(es, w), 10);
    }
    for w in [atom(es, "page-break-before"), atom(es, "page-break-after"), atom(es, "break-before"), atom(es, "break-after"), atom(es, "break-inside"), atom(es, "page-break-inside"), atom(es, "column-span"), atom(es, "-webkit-column-span"), atom(es, "-webkit-column-break-before"), atom(es, "-webkit-column-break-after"), atom(es, "-webkit-column-break-inside")] { es.keep_bits.insert(w, 3); }
    var i: i64 = 0;
    let t = CSS_PROPS;
    var id: i64 = 0;
    while i < t.len {
        // name type initial [i]
        let a = css_word_end(t, i);
        let name = atom(es, t[i..a]);
        let ty = t[a + 1];
        let b0 = a + 3;
        let b = css_word_end(t, b0);
        var txt: u8[>..] = [];
        for k in b0..b { if t[k] == '_' { txt.push(' '); } else { txt.push(t[k]); } }
        let inh = b < t.len && t[b] == ' ';
        es.css_ids.insert(name, id);
        es.css_names.push(name);
        es.css_types.push(ty);
        es.css_worded.push(false);
        es.css_inh.push(inh);
        if inh { es.css_inh_list.push(id as i32); }
        es.css_init.push(CVal {});
        let s = atom(es, txt[..]);
        let mark = es.decls.len;
        let st = es.strs[s];
        css_decl(es, name, st.start, st.start + st.len, false);
        if es.decls.len > mark { let v = css_absolute(es.decls[mark].v); es.css_init[id] = v; }
        es.decls.resize(mark);
        i = b;
        if inh { i += 2; }
        i += 1;
        id += 1;
    }
    // Distinguish an inherited initial family from an authored serif.
    // The inspector can override the standard and serif faces separately.
    es.css_init[X_FONT_FAMILY].a = 1.0;
    es.css_ids.insert(atom(es, "-webkit-text-orientation"), X_TEXT_ORIENTATION);
    es.css_ids.insert(atom(es, "text-align-all"), X_TEXT_ALIGN);
    es.css_ids.insert(atom(es, "-webkit-hyphens"), X_HYPHENS);
    es.css_ids.insert(atom(es, "-webkit-hyphenate-character"), X_HYPHENATE_CHARACTER);
    let ws = CSS_WORDS;
    i = 0;
    while i < ws.len {
        // the words come after the names
        var w0 = i;
        while ws[w0] != ' ' { w0 += 1; }
        var end = w0;
        while end < ws.len && ws[end] != ';' { end += 1; }
        var a = i;
        while a < w0 {
            var z = a;
            while z < w0 && ws[z] != ',' { z += 1; }
            let prop = dict_or(es.css_ids, atom(es, ws[a..z]), -1);
            if prop >= 0 {
                es.css_worded[prop] = true;
                var p = w0 + 1;
                while p < end {
                    let q = min(css_word_end(ws, p), end);
                    var word: u8[>..] = [];
                    for k in p..q { if ws[k] == '_' { word.push(' '); } else { word.push(ws[k]); } }
                    let key = (prop << 32) | atom(es, word[..]);
                    es.css_words.insert(key, 1);
                    p = q + 1;
                }
            }
            a = z + 1;
        }
        i = end + 1;
    }
    let sh = CSS_SHORTS;
    i = 0;
    while i < sh.len {
        let a = css_word_end(sh, i);
        let name = atom(es, sh[i..a]);
        let b = css_word_end(sh, a + 1);
        var n: i64 = 0;
        for k in (a + 1)..b { n = n * 10 + (sh[k] as i64) - 48; }
        es.css_short.insert(name, n);
        i = b + 1;
    }
    let al = CSS_ALIASES;
    i = 0;
    while i < al.len {
        let a = css_word_end(al, i);
        let b = css_word_end(al, a + 1);
        let name = atom(es, al[i..a]);
        let target = atom(es, al[(a + 1)..b]);
        let pid = dict_or(es.css_ids, target, -1);
        es.css_ids.insert(name, pid);
        i = b + 1;
    }
    let cs = CSS_COLORS;
    i = 0;
    while i < cs.len {
        let a = css_word_end(cs, i);
        let name = atom(es, cs[i..a]);
        var v: i64 = 0;
        for k in (a + 1)..(a + 7) { v = v * 16 + css_hex(cs[k] as i64); }
        es.css_colors.insert(name, v * 256 + 255);
        i = a + 8;
    }
    // Colours were unknown while the initial values were read.
    var ub: u8[>..] = [];
    ua_css(ub);
    es.w_base_select = atom(es, "base-select");
    let ua = str_new(es, ub[..]);
    es.ua_sheet = css_sheet(es, ua, 0);
    es.has_intrinsic_sizes = sizes;
    es.has_reading_flow = flow;
    es.any_parts = parts; es.any_column = column;
    var mb: u8[>..] = [];
    ua_math_css(mb);
    math_tags(es);
    let math = str_new(es, mb[..]);
    es.ua_math = css_sheet(es, math, 0);
    var qb: u8[>..] = [];
    qb.append("@namespace url(http://www.w3.org/1999/xhtml);\n");
    qb.append("li{list-style-position:inside}\n");
    qb.append("li :is(dir,menu,ol,ul){list-style-position:outside}\n");
    qb.append(":is(dir,menu,ol,ul) :is(dir,menu,ol,ul,li){list-style-position:unset}\n");
    let qstr = str_new(es, qb[..]);
    es.ua_quirks = css_sheet(es, qstr, 0);
    es.ua_selectors = es.sel.len;
    es.ua_layers = es.layers.len;
    es.ua_conts = es.conts.len;
    es.ua_scopes = es.scopes.len;
    es.css_motion = false;
}
// Rules for MathML. They only join the cascade once a document has some,
// since several of them would otherwise be tried on every element.
fn ua_math_css(b: u8[>..]&) {
    b.append("@namespace url(http://www.w3.org/1998/Math/MathML);\n");
    b.append("math{direction:ltr;text-indent:0;letter-spacing:normal;line-height:normal;word-spacing:normal;font-family:math;font-size:inherit;font-style:normal;font-weight:normal;display:math;math-shift:normal;math-style:compact;math-depth:0}\n");
    b.append("math[display=block i]{display:block math;math-style:normal}math[display=inline i]{display:math;math-style:compact}\n");
    b.append("semantics>:not(:first-child),maction>:not(:first-child){display:none}\n");
    b.append("merror{border:1px solid red;background-color:#ffffe0}mphantom{visibility:hidden}\n");
    b.append("mi{text-transform:math-auto}mi[mathvariant=normal i]{text-transform:none}\n");
    b.append("mtable{display:inline-table;math-style:compact}mtr{display:table-row}mtd{display:table-cell;text-align:center;padding:.5ex .4em}\n");
    b.append("mfrac{padding-inline:1px}mfrac>*{math-depth:auto-add;math-style:compact}mfrac>:nth-child(2){math-shift:compact}\n");
    b.append("mroot>:not(:first-child){math-depth:add(2);math-style:compact}mroot,msqrt{math-shift:compact}\n");
    b.append(":is(msub,msup,msubsup,mmultiscripts,munder,mover,munderover)>:not(:first-child){math-depth:add(1);math-style:compact}\n");
    b.append("munder[accentunder=true i]>:nth-child(2),mover[accent=true i]>:nth-child(2),munderover[accentunder=true i]>:nth-child(2),munderover[accent=true i]>:nth-child(3){font-size:inherit}\n");
    b.append("msub>:nth-child(2),msubsup>:nth-child(2),mmultiscripts>:nth-child(even),mmultiscripts>mprescripts~:nth-child(odd),mover[accent=true i]>:first-child,munderover[accent=true i]>:first-child{math-shift:compact}\n");
    b.append("mmultiscripts>mprescripts~:nth-child(even){math-shift:inherit}\n");
}
fn css_word_end(t: const u8[:], i: i64) -> i64 {
    var k = i;
    while k < t.len && t[k] != ' ' && t[k] != ';' { k += 1; }
    return k;
}
fn css_absolute(v: CVal) -> CVal {
    if v.k == CV_DIM && v.s == U_PX { return CVal { k: CV_LEN, a: v.a }; }
    if v.k == CV_DIM && v.s == U_PCT { return CVal { k: CV_LEN, b: v.a }; }
    return v;
}
fn cv_kw(a: i64) -> CVal { return CVal { k: CV_KW, s: a as i32 }; }
fn cv_px(a: f64) -> CVal { return CVal { k: CV_LEN, a: a }; }

// ---------------------------------------------------------------- tokens
fn css_unit(es: const Es&, lo: i64, hi: i64) -> i64 {
    let n = hi - lo;
    var w: i64 = 0;
    if n == 0 { return -1; }
    if n > 5 { return -2; }
    if n == 5 {
        for i in lo..hi { w = w * 256 + ascii_lower(es.units[i] as i64); }
        let t = w & 0xFFFFFFFF;
        if (w >> 32) == 's' || (w >> 32) == 'l' || (w >> 32) == 'd' || (w >> 32) == 'c' { if t == 0x716d696e { return U_CQMIN; } if t == 0x716d6178 { return U_CQMAX; } if t == 0x766d696e { return U_VMIN; } if t == 0x766d6178 { return U_VMAX; } }
        return -2;
    }
    for i in lo..hi { w = w * 256 + ascii_lower(es.units[i] as i64); }
    if n == 1 {
        if w == '%' { return U_PCT; }
        if w == 'q' { return U_Q; }
        if w == 's' { return U_S; }
        if w == 'x' { return U_DPPX; }
        return -2;
    }
    if w == 0x7078 { return U_PX; }        // px
    if w == 0x656d { return U_EM; }        // em
    if w == 0x72656d { return U_REM; }     // rem
    if w == 0x7677 || w == 0x737677 || w == 0x647677 || w == 0x6c7677 { return U_VW; }
    if w == 0x7668 || w == 0x737668 || w == 0x647668 || w == 0x6c7668 { return U_VH; }
    if w == 0x7669 || w == 0x737669 || w == 0x647669 || w == 0x6c7669 { return U_VI; }
    if w == 0x7662 || w == 0x737662 || w == 0x647662 || w == 0x6c7662 { return U_VB; }
    if w == 0x67726164 { return U_GRAD; }
    if w == 0x726c68 { return U_RLH; }
    if w == 0x636170 { return U_CAP; }
    if w == 0x6963 { return U_IC; }
    if w == 0x726368 { return U_RCH; }
    if w == 0x726578 { return U_REX; }
    if w == 0x72636170 { return U_RCAP; }
    if w == 0x726963 { return U_RIC; }
    if w == 0x766d696e { return U_VMIN; }
    if w == 0x766d6178 { return U_VMAX; }
    if w == 0x637177 || w == 0x637169 { return U_CQW; }
    if w == 0x637168 || w == 0x637162 { return U_CQH; }
    if w == 0x6368 { return U_CH; }
    if w == 0x6578 { return U_EX; }
    if w == 0x7074 { return U_PT; }
    if w == 0x7063 { return U_PC; }
    if w == 0x696e { return U_IN; }
    if w == 0x636d { return U_CM; }
    if w == 0x6d6d { return U_MM; }
    if w == 0x6672 { return U_FR; }
    if w == 0x646567 { return U_DEG; }
    if w == 0x726164 { return U_RAD; }
    if w == 0x7475726e { return U_TURN; }
    if w == 0x6d73 { return U_MS; }
    if w == 0x6c68 || w == 0x726c68 { return U_LH; }
    if w == 0x647069 { return U_DPI; }
    if w == 0x6470636d { return U_DPCM; }
    if w == 0x64707078 { return U_DPPX; }
    return -2;
}
// Tokenize es.units[lo..hi] onto es.vt.
fn css_tokens(es: Es&, lo: i64, hi: i64) {
    var sp = SelP { pos: lo, end: hi };
    loop {
        sp_ws(es, sp);
        if sp.pos >= hi { break; }
        let c = es.units[sp.pos] as i64;
        let c1 = sp_unit(es, sp, 1);
        let c2 = sp_unit(es, sp, 2);
        let numeric = is_digit_unit(c) || (c == '.' && is_digit_unit(c1)) || ((c == '-' || c == '+') && (is_digit_unit(c1) || (c1 == '.' && is_digit_unit(c2))));
        if numeric {
            let st = sp.pos;
            sp.pos += 1;
            while is_digit_unit(sp_unit(es, sp, 0)) || (sp_unit(es, sp, 0) == '.' && is_digit_unit(sp_unit(es, sp, 1))) { sp.pos += 1; }
            let e = sp_unit(es, sp, 0);
            if (e == 'e' || e == 'E') && (is_digit_unit(sp_unit(es, sp, 1)) || ((sp_unit(es, sp, 1) == '-' || sp_unit(es, sp, 1) == '+') && is_digit_unit(sp_unit(es, sp, 2)))) {
                sp.pos += 2;
                while is_digit_unit(sp_unit(es, sp, 0)) { sp.pos += 1; }
            }
            let v = units_to_num(es.units[st..sp.pos]);
            let us = sp.pos;
            if sp_unit(es, sp, 0) == '%' { sp.pos += 1; }
            else {
                while is_css_ident(sp_unit(es, sp, 0)) && sp_unit(es, sp, 0) != '-' {
                    if sp_unit(es, sp, 0) == '\\' {
                        if is_css_nl(sp_unit(es, sp, 1)) { break; }
                        sp.pos += 1;
                        var hn: i64 = 0;
                        while hn < 6 && css_hex(sp_unit(es, sp, 0)) >= 0 { sp.pos += 1; hn += 1; }
                        if hn > 0 {
                            let ws = sp_unit(es, sp, 0);
                            if ws == 32 || ws == 9 || ws == 10 || ws == 12 || ws == 13 {
                                sp.pos += 1;
                                if ws == 13 && sp_unit(es, sp, 0) == 10 { sp.pos += 1; }
                            }
                        } else if sp.pos < sp.end { sp.pos += 1; }
                        continue;
                    }
                    sp.pos += 1;
                }
            }
            let u = css_unit(es, us, sp.pos);
            if u == -1 { es.vt.push(VTok { t: VT_NUM, a: v, lo: st, hi: sp.pos }); }
            else { es.vt.push(VTok { t: VT_DIM, a: v, s: u, lo: st, hi: sp.pos }); }
            continue;
        }
        if c == '#' {
            let st = sp.pos + 1;
            sp.pos += 1;
            while is_css_ident(sp_unit(es, sp, 0)) { sp.pos += 1; }
            es.vt.push(VTok { t: VT_HASH, lo: st, hi: sp.pos });
            continue;
        }
        if c == '"' || c == '\'' {
            let st = sp.pos;
            let s = sp_string(es, sp);
            es.vt.push(VTok { t: VT_STR, s: s, lo: st, hi: sp.pos });
            continue;
        }
        if is_css_ident_start(c) || (c == '-' && (is_css_ident_start(c1) || c1 == '-')) {
            let st = sp.pos;
            let id = sp_ident(es, sp, true);
            if sp_unit(es, sp, 0) == '(' {
                sp.pos += 1;
                let inner = sp.pos;
                sp_skip_paren(es, sp);
                var end = sp.pos;
                if end > inner && es.units[end - 1] as i64 == ')' { end -= 1; }
                es.vt.push(VTok { t: VT_FUNC, s: id, lo: inner, hi: end });
                continue;
            }
            es.vt.push(VTok { t: VT_IDENT, s: id, lo: st, hi: sp.pos });
            continue;
        }
        es.vt.push(VTok { t: VT_CHAR, s: c, lo: sp.pos, hi: sp.pos + 1 });
        sp.pos += 1;
    }
}

// ---------------------------------------------------------------- colours
fn css_byte(x: f64) -> i64 {
    if x <= 0.0 { return 0; }
    if x >= 255.0 { return 255; }
    return floor(x + 0.5) as! i64;
}
fn css_rgba(r: f64, g: f64, b: f64, a: f64) -> i64 {
    return (((css_byte(r) * 256 + css_byte(g)) * 256 + css_byte(b)) * 256) + css_byte(a * 255.0);
}
fn css_hue(p: f64, q: f64, t0: f64) -> f64 {
    var t = t0;
    if t < 0.0 { t += 1.0; }
    if t > 1.0 { t -= 1.0; }
    if t < 1.0 / 6.0 { return p + (q - p) * 6.0 * t; }
    if t < 0.5 { return q; }
    if t < 2.0 / 3.0 { return p + (q - p) * (2.0 / 3.0 - t) * 6.0; }
    return p;
}
// The colour named by a token, or -1; transparent and currentcolor are handled by the caller.
fn css_color(es: Es&, t: VTok) -> i64 {
    if t.t == VT_HASH {
        let n = t.hi - t.lo;
        var v: i64 = 0;
        for i in t.lo..t.hi { let h = css_hex(es.units[i] as i64); if h < 0 { return -1; } if n <= 4 { v = v * 256 + h * 17; } else { v = v * 16 + h; } }
        if n == 3 || n == 6 { return v * 256 + 255; }
        if n == 4 || n == 8 { return v; }
        return -1;
    }
    if t.t == VT_IDENT {
        if t.s == W_TRANSPARENT { return 0; }
        let hit = es.css_colors.get(t.s);
        if hit { return hit; }
        if es.quirks_color_prop {
            let s = es.strs[t.s];
            if s.len == 3 || s.len == 6 {
                var v: i64 = 0;
                var ok = true;
                for i in s.len {
                    let h = css_hex(es.units[s.start + i] as i64);
                    if h < 0 { ok = false; break; }
                    if s.len == 3 { v = v * 256 + h * 17; } else { v = v * 16 + h; }
                }
                if ok { return v * 256 + 255; }
            }
        }
        return -1;
    }
    if (t.t == VT_NUM || t.t == VT_DIM) && es.quirks_color_prop {
        if t.lo >= t.hi || es.units[t.lo] as i64 == '-' { return -1; }
        var p = t.lo;
        if es.units[p] as i64 == '+' { p += 1; }
        let d0 = p;
        while p < t.hi && is_digit_unit(es.units[p] as i64) { p += 1; }
        if p == d0 { return -1; }
        if p < t.hi {
            let c = es.units[p] as i64;
            if c == '.' || c == '%' { return -1; }
            if (c == 'e' || c == 'E') && p + 1 < t.hi {
                let c1 = es.units[p + 1] as i64;
                if is_digit_unit(c1) || ((c1 == '+' || c1 == '-') && p + 2 < t.hi && is_digit_unit(es.units[p + 2] as i64)) { return -1; }
            }
        }
        var buf: u16[>..] = [];
        for i in d0..p { buf.push(es.units[i]); }
        var sp = SelP { pos: p, end: t.hi };
        while sp.pos < sp.end {
            let c = sp_unit(es, sp, 0);
            if c == '\\' { sp.pos += 1; sp_escape(es, sp, buf); }
            else { buf.push(c as u16); sp.pos += 1; }
        }
        if buf.len < 1 || buf.len > 6 { return -1; }
        var v: i64 = 0;
        for i in buf.len {
            let h = css_hex(buf[i] as i64);
            if h < 0 { return -1; }
            v = v * 16 + h;
        }
        return v * 256 + 255;
    }
    if t.t != VT_FUNC { return -1; }
    let rgb = str_eq_ascii(es, t.s, "rgb") || str_eq_ascii(es, t.s, "rgba");
    let hsl = str_eq_ascii(es, t.s, "hsl") || str_eq_ascii(es, t.s, "hsla");
    if !rgb && !hsl { return -1; }
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    var v0 = 0.0; var v1 = 0.0; var v2 = 0.0; var al = 1.0;
    var n: i64 = 0;
    for i in mark..es.vt.len {
        let k = es.vt[i];
        if k.t == VT_CHAR { continue; }
        var x = 0.0;
        if k.t == VT_NUM || k.t == VT_DIM { x = k.a; }
        else { es.vt.resize(mark); return -1; }
        let pct = k.t == VT_DIM && k.s == U_PCT;
        if n == 3 { al = x; if pct { al = x / 100.0; } }
        else {
            if rgb && pct { x = x * 2.55; }
            if hsl && n == 0 && k.t == VT_DIM && k.s == U_TURN { x = x * 360.0; }
            if n == 0 { v0 = x; } else if n == 1 { v1 = x; } else if n == 2 { v2 = x; }
        }
        n += 1;
    }
    es.vt.resize(mark);
    if n < 3 { return -1; }
    if rgb { return css_rgba(v0, v1, v2, al); }
    var h = v0 / 360.0;
    h = h - floor(h);
    let sat = min(1.0, max(0.0, v1 / 100.0));
    let l = min(1.0, max(0.0, v2 / 100.0));
    var q = l + sat - l * sat;
    if l < 0.5 { q = l * (1.0 + sat); }
    let p = 2.0 * l - q;
    return css_rgba(css_hue(p, q, h + 1.0 / 3.0) * 255.0, css_hue(p, q, h) * 255.0, css_hue(p, q, h - 1.0 / 3.0) * 255.0, al);
}
const CSS_MATH = "calc -webkit-calc min max clamp round mod rem sin cos tan asin acos atan atan2 pow sqrt hypot log exp abs sign sibling-index sibling-count progress random calc-mix";
fn css_is_math(es: const Es&, name: i64) -> bool { return css_math_at(es, name) >= 0; }
// Which math function a name is: its place in the list.
fn css_math_at(es: const Es&, name: i64) -> i64 {
    let t = CSS_MATH;
    var i: i64 = 0;
    var k: i64 = 0;
    while i < t.len {
        var e = i;
        while e < t.len && t[e] != ' ' { e += 1; }
        if str_eq_ascii(es, name, t[i..e]) { return k; }
        k += 1;
        i = e + 1;
    }
    return -1;
}

// The innermost basis determines intrinsic sizing and percentage
// dependencies. A percentage in the calculation alone never makes the
// basis indefinite. Nonnegative bases are ordinary keyword atoms.
const SIZE_LENGTH: i64 = -1;
const SIZE_PERCENT: i64 = -2;
const SIZE_ANY: i64 = -3;
const SIZE_CONTENT: i64 = -4;
const SIZE_INVALID: i64 = -5;
recursive fn css_size_basis(es: Es&, t: VTok, depth: i64) -> i64 {
    if depth > 64 { return SIZE_INVALID; }
    let m = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    var sep = m;
    while sep < end && !(es.vt[sep].t == VT_CHAR && es.vt[sep].s == ',') { sep += 1; }
    var k = SIZE_INVALID;
    if sep > m && sep + 1 < end {
        let first = es.vt[m];
        if sep == m + 1 && first.t == VT_IDENT {
            if first.s == W_AUTO || first.s == W_STRETCH || first.s == W_MIN_CONTENT || first.s == W_MAX_CONTENT || first.s == W_FIT_CONTENT { k = first.s; }
            else if str_eq_ascii(es, first.s, "any") { k = SIZE_ANY; }
            else if str_eq_ascii(es, first.s, "content") { k = SIZE_CONTENT; }
        } else if sep == m + 1 && first.t == VT_FUNC && str_eq_ascii(es, first.s, "calc-size") {
            k = css_size_basis(es, first, depth + 1);
        } else if sep > m + 1 || first.t == VT_DIM || first.t == VT_FUNC && css_is_math(es, first.s) {
            k = SIZE_LENGTH;
            for i in t.lo..es.vt[sep].lo { if es.units[i] as i64 == '%' { k = SIZE_PERCENT; break; } }
        }
        for i in sep + 1..end {
            let x = es.vt[i];
            if x.t == VT_CHAR && x.s == ',' || x.t == VT_FUNC && !css_is_math(es, x.s) ||
               x.t == VT_IDENT && (!str_eq_ascii(es, x.s, "size") || k == SIZE_ANY && first.t == VT_IDENT) ||
               x.t == VT_NUM && end == sep + 2 { k = SIZE_INVALID; break; }
        }
    }
    es.vt.resize(m);
    return k;
}

// One token as a value of the given property type. CV_NONE when it does not fit.
fn css_value(es: Es&, t: VTok, ty: u8) -> CVal {
    if ty == 'c' {
        if t.t == VT_IDENT && t.s == W_CURRENTCOLOR { return cv_kw(W_CURRENTCOLOR); }
        let c = css_color(es, t);
        if c >= 0 { return CVal { k: CV_COLOR as u8, s: c as! i32 }; }
        // kept as it is, when it's one
        es.col_cur = 255;
        es.col_night = false;
        if !col_token(es, t).ok { return CVal {}; }
        es.col_any = true;
        if t.t == VT_IDENT { return CVal { k: CV_STR, s: css_text(es, t.lo, t.hi) as i32 }; }
        let nm = es.strs[t.s];
        let u0 = es.units.len;
        for i in nm.len { es.units.push(es.units[nm.start + i]); }
        es.units.push('(');
        for i in t.lo..t.hi { es.units.push(es.units[i]); }
        es.units.push(')');
        return CVal { k: CV_STR, s: str_from_tail(es, u0) as i32 };
    }
    let sizing = t.t == VT_FUNC && ty == 'l' && str_eq_ascii(es, t.s, "calc-size");
    let anchoring = css_value_anchor_check(es, t, ty);
    if t.t == VT_FUNC && (sizing || anchoring || css_is_math(es, t.s)) && ty != 'k' {
        var basis: i64 = 0;
        if sizing {
            basis = css_size_basis(es, t, 0);
            if basis == SIZE_INVALID { return CVal {}; }
        }
        // keep the whole function text
        let nm = es.strs[t.s];
        let u0 = es.units.len;
        for i in nm.len { es.units.push(es.units[nm.start + i]); }
        es.units.push('(');
        for i in t.lo..t.hi { es.units.push(es.units[i]); }
        es.units.push(')');
        if sizing { return CVal { k: CV_SIZE, b: basis as f64, s: str_from_tail(es, u0) as i32 }; }
        if anchoring { es.anchor_vals = true; return CVal { k: CV_ANCHOR, s: str_from_tail(es, u0) as i32 }; }
        return CVal { k: CV_CALC, s: str_from_tail(es, u0) as i32 };
    }
    if ty == 'k' {
        if t.t == VT_IDENT { return cv_kw(t.s); }
        return CVal {};
    }
    if ty == 'n' {
        if t.t == VT_NUM { return CVal { k: CV_NUM, a: t.a }; }
        if t.t == VT_DIM && t.s == U_PCT { return CVal { k: CV_NUM, a: t.a / 100.0 }; }
        if t.t == VT_IDENT { return cv_kw(t.s); }
        return CVal {};
    }
    if ty == 'h' && t.t == VT_NUM { return CVal { k: CV_NUM, a: t.a }; }
    if ty == 'w' && t.t == VT_IDENT {
        if t.s == W_THIN { return CVal { k: CV_DIM, a: 1.0, s: U_PX as i32 }; }
        if t.s == W_MEDIUM { return CVal { k: CV_DIM, a: 3.0, s: U_PX as i32 }; }
        if t.s == W_THICK { return CVal { k: CV_DIM, a: 5.0, s: U_PX as i32 }; }
        return CVal {};
    }
    // l, f, w, h: lengths
    if t.t == VT_DIM { if t.s < 0 || t.s == U_FR || t.s == U_DEG || t.s == U_S || t.s == U_MS || t.s == U_RAD || t.s == U_TURN || t.s == U_GRAD || t.s == U_DPI || t.s == U_DPCM || t.s == U_DPPX { return CVal {}; } return CVal { k: CV_DIM, a: t.a, s: t.s as i32 }; }
    if t.t == VT_NUM { if t.a == 0.0 { return CVal { k: CV_DIM, a: 0.0, s: U_PX as i32 }; } return CVal {}; }
    if t.t == VT_IDENT { return cv_kw(t.s); }
    if t.t == VT_FUNC && str_eq_ascii(es, t.s, "fit-content") { return cv_kw(W_FIT_CONTENT); }
    return CVal {};
}

// ------------------------------------------------------------ declarations
// The least a property may be.
fn css_least(p: i64) -> f64 {
    if (p >= X_PADDING_TOP && p <= X_MAX_HEIGHT) || (p >= X_FLEX_GROW && p <= X_OPACITY) || (p >= X_BORDER_TOP_WIDTH && p <= X_BORDER_LEFT_WIDTH) || (p >= X_BORDER_TOP_LEFT_RADIUS && p <= X_BORDER_BOTTOM_LEFT_RADIUS) { return 0.0; }
    if p == X_HYPHENATE_LIMIT_LINES || p == X_FONT_SIZE || p == X_LINE_HEIGHT || p == X_OUTLINE_WIDTH || p == X_TAB_SIZE || p == X_BORDER_SPACING || p == X_BORDER_SPACING_Y { return 0.0; }
    if p == X_FONT_WEIGHT || p == X_COLUMN_COUNT || p == X_MAX_LINES { return 1.0; }
    return -1.0e300;
}
fn css_whole(p: i64) -> bool { return p == X_ORDER || p == X_Z_INDEX || p == X_COLUMN_COUNT || p == X_HYPHENATE_LIMIT_LINES || p == X_MAX_LINES; }
// May a property be this, if it's a keyword?
fn css_takes(es: const Es&, prop: i64, v: CVal) -> bool {
    if v.k == CV_SIZE {
        if prop == X_FLEX_BASIS { return true; }
        if prop < X_WIDTH || prop > X_MAX_HEIGHT || v.b == SIZE_CONTENT as f64 { return false; }
        return v.b != W_AUTO as f64 || prop != X_MAX_WIDTH && prop != X_MAX_HEIGHT;
    }
    if v.k != CV_KW || prop < 0 || !es.css_worded[prop] { return v.k != CV_NONE; }
    let s = v.s;
    return s == W_INHERIT || s == W_INITIAL || s == W_UNSET || css_reverts(s) || dict_or(es.css_words, (prop << 32) | s, 0) == 1;
}
fn css_has_anchor_tok(es: const Es&, lo: i64, hi: i64) -> bool {
    var i = lo;
    while i + 6 < hi {
        if ascii_lower(es.units[i] as i64) == 'a' && ascii_lower(es.units[i + 1] as i64) == 'n' &&
           ascii_lower(es.units[i + 2] as i64) == 'c' && ascii_lower(es.units[i + 3] as i64) == 'h' &&
           ascii_lower(es.units[i + 4] as i64) == 'o' && ascii_lower(es.units[i + 5] as i64) == 'r' {
            let prev_ok = i == lo || !is_css_ident(es.units[i - 1] as i64);
            if prev_ok {
                if es.units[i + 6] as i64 == '(' { return true; }
                if i + 11 < hi && es.units[i + 6] as i64 == '-' &&
                   ascii_lower(es.units[i + 7] as i64) == 's' && ascii_lower(es.units[i + 8] as i64) == 'i' &&
                   ascii_lower(es.units[i + 9] as i64) == 'z' && ascii_lower(es.units[i + 10] as i64) == 'e' &&
                   es.units[i + 11] as i64 == '(' { return true; }
            }
        }
        i += 1;
    }
    return false;
}
fn css_value_anchor_check(es: const Es&, t: VTok, ty: i64) -> bool {
    if t.t != VT_FUNC || ty != 'l' { return false; }
    if str_eq_ascii(es, t.s, "anchor") || str_eq_ascii(es, t.s, "anchor-size") { return true; }
    return css_is_math(es, t.s) && css_has_anchor_tok(es, t.lo, t.hi);
}
fn css_flows(es: const Es&, name: i64) -> bool {
    let z = es.strs[name];
    if z.len < 10 { return false; }
    // Include a trailing five-letter "block" in logical shorthands.
    for i in z.len - 4 {
        let c = es.units[z.start + i] as i64;
        if c != 'b' && c != 'i' && c != 's' && c != 'e' { continue; }
        if i > 0 && es.units[z.start + i - 1] as i64 != '-' { continue; }
        if units_at(es, name, i, W_INLINE, false) || units_at(es, name, i, W_BLOCK, false) { return true; }
        // Only the logical radius shorthands begin with border-start-
        // or border-end-. A physical border-style also starts with an s.
        if i == 7 && es.units[z.start] as i64 == 'b' && (units_at(es, name, i, W_START, false) || units_at(es, name, i, W_END, false)) { return true; }
    }
    return false;
}
// The longhand a declaration is of on an element with style st.
fn decl_prop(es: const Es&, st: i64, d: CssDecl) -> i64 {
    if !d.flow { return d.prop; }
    return flow_prop(es, st, d.prop);
}
const SCROLL_SIDES: i64[4] = [X_SCROLL_MARGIN_TOP, X_SCROLL_MARGIN_RIGHT, X_SCROLL_MARGIN_BOTTOM, X_SCROLL_MARGIN_LEFT];
const FLOW_GROUPS: i64[6] = [X_MARGIN_TOP, X_PADDING_TOP, X_TOP, X_BORDER_TOP_WIDTH, X_BORDER_TOP_STYLE, X_BORDER_TOP_COLOR];
// A longhand by its place when text goes right and down, as it is.
fn flow_prop(es: const Es&, st: i64, p: i64) -> i64 {
    // Formulas are always horizontal, whatever writing-mode says.
    let node = es.styles[st].node as i64;
    let mode = if es.has_math && node >= 0 && es.nodes[node].ns == 2 { W_HORIZONTAL_TB } else { s_kw(es, st, X_WRITING_MODE) };
    return flow_prop_for(p, mode, s_kw(es, st, X_DIRECTION) == W_RTL);
}
fn flow_prop_for(p: i64, mode: i64, rtl: bool) -> i64 {
    let across = mode == W_HORIZONTAL_TB;
    if across && !rtl { return p; }
    // where the block's start and the line's are: 0 top to 3 left
    var bs: i64 = 0;
    var is: i64 = 3;
    if !across {
        bs = 1;
        if mode == W_VERTICAL_LR || mode == W_SIDEWAYS_LR { bs = 3; }
        is = 0;
        if mode == W_SIDEWAYS_LR { is = 2; }
    }
    if rtl { is = (is + 2) % 4; }
    if p == X_SCROLL_MARGIN_TOP { return SCROLL_SIDES[bs]; }
    if p == X_SCROLL_MARGIN_BOTTOM { return SCROLL_SIDES[(bs + 2) % 4]; }
    if p == X_SCROLL_MARGIN_LEFT { return SCROLL_SIDES[is]; }
    if p == X_SCROLL_MARGIN_RIGHT { return SCROLL_SIDES[(is + 2) % 4]; }
    for g in FLOW_GROUPS {
        if p < g || p > g + 3 { continue; }
        let i = p - g;
        if i == 0 { return g + bs; }
        if i == 2 { return g + (bs + 2) % 4; }
        if i == 3 { return g + is; }
        return g + (is + 2) % 4;
    }
    if p >= X_BORDER_TOP_LEFT_RADIUS && p <= X_BORDER_BOTTOM_LEFT_RADIUS { return X_BORDER_TOP_LEFT_RADIUS + flow_corner(p - X_BORDER_TOP_LEFT_RADIUS, bs, is); }
    if p >= X_CORNER_TOP_LEFT_SHAPE && p <= X_CORNER_BOTTOM_LEFT_SHAPE { return X_CORNER_TOP_LEFT_SHAPE + flow_corner(p - X_CORNER_TOP_LEFT_SHAPE, bs, is); }
    if across { return p; }
    if p == X_WIDTH { return X_HEIGHT; }
    if p == X_HEIGHT { return X_WIDTH; }
    if p == X_MIN_WIDTH { return X_MIN_HEIGHT; }
    if p == X_MIN_HEIGHT { return X_MIN_WIDTH; }
    if p == X_MAX_WIDTH { return X_MAX_HEIGHT; }
    if p == X_MAX_HEIGHT { return X_MAX_WIDTH; }
    if p == X_OVERFLOW_X { return X_OVERFLOW_Y; }
    if p == X_OVERFLOW_Y { return X_OVERFLOW_X; }
    return p;
}
// Corners go around from the top left.
fn flow_corner(k: i64, bs: i64, is: i64) -> i64 {
    var v = bs;
    if k >= 2 { v = (bs + 2) % 4; }
    var h = is;
    if k == 1 || k == 2 { h = (is + 2) % 4; }
    let top = v == 0 || h == 0;
    let left = v == 3 || h == 3;
    if top { if left { return 0; } return 1; }
    if left { return 3; }
    return 2;
}
fn css_push(es: Es&, prop: i64, v: CVal, imp: bool) {
    if v.k == CV_NONE || prop < 0 || prop >= es.css_types.len || !css_takes(es, prop, v) { return; }
    if (v.k == CV_DIM || v.k == CV_NUM) && v.a < css_least(prop) && prop != X_OPACITY { return; }
    if v.k == CV_NUM && css_whole(prop) && floor(v.a) != v.a { return; }
    es.decls.push(CssDecl { prop: prop as i16, name: -1, v: v, imp: imp, flow: es.css_flow });
}
fn css_text(es: Es&, lo: i64, hi: i64) -> i64 {
    let u0 = es.units.len;
    for i in lo..hi { es.units.push(es.units[i]); }
    return str_from_tail(es, u0);
}
// Desktop viewport with no cutout or overlaid keyboard. The inspector
// and env() substitution read from this same list.
const CSS_ENV_NAMES: const u8[:][15] = [
    "safe-area-inset-top", "safe-area-inset-left", "safe-area-inset-bottom", "safe-area-inset-right",
    "safe-area-max-inset-top", "safe-area-max-inset-left", "safe-area-max-inset-bottom", "safe-area-max-inset-right",
    "keyboard-inset-top", "keyboard-inset-left", "keyboard-inset-bottom", "keyboard-inset-right",
    "keyboard-inset-width", "keyboard-inset-height", "preferred-text-scale"
];
fn css_env_value(es: Es&, i: i64) -> i64 {
    if i == 14 { return css_ascii(es, "1"); }
    return css_ascii(es, "0px");
}

fn css_has_var(es: const Es&, lo: i64, hi: i64) -> bool { return var_next(es, lo, hi) >= 0; }
// Where the next var(, attr(, if( or env( is, or -1.
fn var_next(es: const Es&, lo: i64, hi: i64) -> i64 {
    var i = lo;
    while i + 3 < hi {
        let c = es.units[i] as i64;
        if c == '\\' { i += 2; continue; }
        if c == '"' || c == '\'' {
            i += 1;
            while i < hi && es.units[i] as i64 != c { if es.units[i] as i64 == '\\' { i += 1; } i += 1; }
            i += 1;
            continue;
        }
        if c == '/' && es.units[i + 1] as i64 == '*' {
            i += 2;
            while i + 1 < hi && !(es.units[i] as i64 == '*' && es.units[i + 1] as i64 == '/') { i += 1; }
            i += 2;
            continue;
        }
        if is_css_ident(c) {
            let p = i;
            if c == '-' && i + 1 < hi && es.units[i + 1] as i64 == '-' {
                i += 2;
                while i < hi {
                    let ch = es.units[i] as i64;
                    if ch == '\\' {
                        i += 1;
                        if i < hi { i += 1; }
                        continue;
                    }
                    if is_css_ident(ch) { i += 1; continue; }
                    break;
                }
                if i - p > 2 && i < hi && es.units[i] as i64 == '(' { return p; }
                continue;
            }
            while i < hi && is_css_ident(es.units[i] as i64) && es.units[i] as i64 != '\\' { i += 1; }
            if i - p == 2 && i < hi && es.units[i] as i64 == '(' && ascii_lower(es.units[p] as i64) == 'i' && ascii_lower(es.units[p + 1] as i64) == 'f' { return p; }
            if i - p == 3 && i < hi && es.units[i] as i64 == '(' && ascii_lower(es.units[p] as i64) == 'v' && ascii_lower(es.units[p + 1] as i64) == 'a' && ascii_lower(es.units[p + 2] as i64) == 'r' { return p; }
            if i - p == 3 && i < hi && es.units[i] as i64 == '(' && ascii_lower(es.units[p] as i64) == 'e' && ascii_lower(es.units[p + 1] as i64) == 'n' && ascii_lower(es.units[p + 2] as i64) == 'v' { return p; }
            if i - p == 4 && i < hi && es.units[i] as i64 == '(' && ascii_lower(es.units[p] as i64) == 'a' && ascii_lower(es.units[p + 1] as i64) == 't' && ascii_lower(es.units[p + 2] as i64) == 't' && ascii_lower(es.units[p + 3] as i64) == 'r' { return p; }
            if i - p == 5 && i < hi && es.units[i] as i64 == '(' && ascii_lower(es.units[p] as i64) == 'i' && ascii_lower(es.units[p + 1] as i64) == 'd' && ascii_lower(es.units[p + 2] as i64) == 'e' && ascii_lower(es.units[p + 3] as i64) == 'n' && ascii_lower(es.units[p + 4] as i64) == 't' { return p; }
            if i - p == 7 && i < hi && es.units[i] as i64 == '(' && ascii_lower(es.units[p] as i64) == 'i' && ascii_lower(es.units[p + 1] as i64) == 'n' && ascii_lower(es.units[p + 2] as i64) == 'h' && ascii_lower(es.units[p + 3] as i64) == 'e' && ascii_lower(es.units[p + 4] as i64) == 'r' && ascii_lower(es.units[p + 5] as i64) == 'i' && ascii_lower(es.units[p + 6] as i64) == 't' { return p; }
            if i - p == 11 && i < hi && es.units[i] as i64 == '(' && css_is(es.units[p..i], "random-item") { return p; }
            if i == p { i += 1; }
            continue;
        }
        i += 1;
    }
    return -1;
}
// May es.units[lo..hi] be the value of a custom property, or of another with
// var() in it? Brackets match, strings end, every var() has a name.
fn css_value_sound(es: const Es&, lo: i64, hi: i64) -> bool {
    var want: i64[64] = [0; 64];
    var depth: i64 = 0;
    var in_var: i64 = 0; // brackets that are var(): nothing at their top level may be ; or !
    var i = lo;
    while i < hi {
        let c = es.units[i] as i64;
        if c == '\\' { i += 2; continue; }
        if c == '"' || c == '\'' {
            i += 1;
            while i < hi && es.units[i] as i64 != c {
                if es.units[i] as i64 == 10 || es.units[i] as i64 == 12 || es.units[i] as i64 == 13 { return false; }
                if es.units[i] as i64 == '\\' { i += 1; }
                i += 1;
            }
            i += 1;
            continue;
        }
        if c == '/' && i + 1 < hi && es.units[i + 1] as i64 == '*' {
            i += 2;
            while i + 1 < hi && !(es.units[i] as i64 == '*' && es.units[i + 1] as i64 == '/') { i += 1; }
            i += 2;
            continue;
        }
        if c == '(' || c == '[' || c == '{' {
            if depth >= 64 { return false; }
            want[depth] = c + 2;
            if c == '(' {
                want[depth] = ')';
                let v = i - lo >= 3 && ascii_lower(es.units[i - 3] as i64) == 'v' && ascii_lower(es.units[i - 2] as i64) == 'a' && ascii_lower(es.units[i - 1] as i64) == 'r' && (i - lo == 3 || !is_css_ident(es.units[i - 4] as i64));
                let inh_fn = i - lo >= 7 && ascii_lower(es.units[i - 7] as i64) == 'i' && ascii_lower(es.units[i - 6] as i64) == 'n' && ascii_lower(es.units[i - 5] as i64) == 'h' && ascii_lower(es.units[i - 4] as i64) == 'e' && ascii_lower(es.units[i - 3] as i64) == 'r' && ascii_lower(es.units[i - 2] as i64) == 'i' && ascii_lower(es.units[i - 1] as i64) == 't' && (i - lo == 7 || !is_css_ident(es.units[i - 8] as i64));
                if v || inh_fn {
                    want[depth] = 1000;
                    let k = css_skip(es, i + 1, hi);
                    if k >= hi || es.units[k] as i64 == ')' || es.units[k] as i64 == ',' { return false; }
                }
                let ri_fn = i - lo >= 11 && css_is(es.units[(i - 11)..i], "random-item") && (i - lo == 11 || !is_css_ident(es.units[i - 12] as i64));
                if ri_fn {
                    want[depth] = 1000;
                    if !css_random_item_sound(es, i + 1, hi) { return false; }
                }
                let e = i - lo >= 3 && ascii_lower(es.units[i - 3] as i64) == 'e' && ascii_lower(es.units[i - 2] as i64) == 'n' && ascii_lower(es.units[i - 1] as i64) == 'v' && (i - lo == 3 || !is_css_ident(es.units[i - 4] as i64));
                if e {
                    // a name, and nothing in braces
                    var k = css_skip(es, i + 1, hi);
                    if k >= hi || es.units[k] as i64 == ')' || es.units[k] as i64 == ',' { return false; }
                    while k < hi && es.units[k] as i64 != ')' && es.units[k] as i64 != ',' { if es.units[k] as i64 == '{' { return false; } k += 1; }
                }
                let u = i - lo >= 3 && ascii_lower(es.units[i - 3] as i64) == 'u' && ascii_lower(es.units[i - 2] as i64) == 'r' && ascii_lower(es.units[i - 1] as i64) == 'l' && (i - lo == 3 || !is_css_ident(es.units[i - 4] as i64));
                if u {
                    var k = i + 1;
                    while k < hi && is_css_space(es.units[k] as i64) { k += 1; }
                    if k < hi && es.units[k] as i64 != '"' && es.units[k] as i64 != '\'' {
                        while k < hi && es.units[k] as i64 != ')' {
                            let q = es.units[k] as i64;
                            if q == '"' || q == '\'' || q == '(' { return false; }
                            if is_css_space(q) {
                                while k < hi && is_css_space(es.units[k] as i64) { k += 1; }
                                if k < hi && es.units[k] as i64 != ')' { return false; }
                                break;
                            }
                            if q == '\\' { k += 1; }
                            k += 1;
                        }
                        i = k + 1;
                        continue;
                    }
                }
            }
            depth += 1;
        }
        else if c == ')' || c == ']' || c == '}' {
            if depth == 0 { return false; }
            depth -= 1;
            if want[depth] != c && !(want[depth] == 1000 && c == ')') { return false; }
        }
        else if c == '<' && i + 3 < hi && es.units[i + 1] as i64 == '!' && es.units[i + 2] as i64 == '-' && es.units[i + 3] as i64 == '-' { i += 3; }
        else if c == ';' || c == '!' { if depth == 0 || want[depth - 1] == 1000 { return false; } }
        i += 1;
    }
    return true;
}
// Quirks mode permits a bare number as a pixel length only on these
// physical properties. A number inside a calculation remains a number.
fn css_legacy_length(id: i64) -> bool {
    return (id >= X_MARGIN_TOP && id <= X_LEFT) ||
        (id >= X_BORDER_TOP_WIDTH && id <= X_BORDER_LEFT_WIDTH) ||
        id == X_FONT_SIZE || id == X_TEXT_INDENT || id == X_VERTICAL_ALIGN ||
        id == X_LETTER_SPACING || id == X_WORD_SPACING || id == X_BORDER_SPACING;
}
fn css_length_list(es: Es&, mark: i64, n: i64) -> bool {
    for i in mark..(mark+n) {
        let t = es.vt[i];
        if t.t == VT_NUM && t.a != 0.0 && es.doc_quirks && !es.css_flow {
            es.vt[i].t = VT_DIM;
            es.vt[i].s = U_PX;
        } else if t.t == VT_FUNC && css_is_math(es,t.s) && !css_has_anchor_tok(es, t.lo, t.hi) && cq_dimension(es,t) == CQ_NUMBER { return false; }
    }
    return true;
}
fn css_quirky_color_prop(id: i64) -> bool {
    return id == X_COLOR || id == X_BACKGROUND_COLOR || (id >= X_BORDER_TOP_COLOR && id <= X_BORDER_LEFT_COLOR);
}
fn css_paint_ok(es: Es&, m: i64, n: i64) -> bool {
    if n < 1 || n > 2 { return false; }
    let t = es.vt[m];
    let saved = es.quirks_color_prop;
    es.quirks_color_prop = false;
    var ok = false;
    if n == 1 {
        if t.t == VT_IDENT && (t.s == W_NONE || str_eq_ascii(es, t.s, "context-fill") || str_eq_ascii(es, t.s, "context-stroke")) { ok = true; }
        else if t.t == VT_FUNC && str_eq_ascii(es, t.s, "url") { ok = true; }
        else if css_value(es, t, 'c').k != CV_NONE { ok = true; }
    } else if t.t == VT_FUNC && str_eq_ascii(es, t.s, "url") {
        let u = es.vt[m + 1];
        if (u.t == VT_IDENT && u.s == W_NONE) || css_value(es, u, 'c').k != CV_NONE { ok = true; }
    }
    es.quirks_color_prop = saved;
    return ok;
}
// Resolve a URL introduced by substitution relative to the sheet that
// consumes the variable, even when imports share a single parsed string.
fn css_decl_base(es: const Es&, pos: i64) -> i64 {
    if es.cur_sheet_owner >= 0 && es.sheet_sources.count > 0 {
        let offset = pos - es.cur_sheet_start;
        var key = es.cur_sheet_owner << 32;
        while true {
            let range = es.sheet_sources.get(key);
            if !range { break; }
            let source: CssSourceRange = range;
            if offset < source.lo { break; }
            if offset < source.hi { return source.base; }
            key += 1;
        }
    }
    return es.cur_sheet_base;
}
// A resolved URL alone loses the referrer. Carry the consuming sheet
// with each image longhand, including shorthand and var() expansions.
fn css_image_sources(es: Es&, first: i64, pos: i64, base: i64) {
    for i in first..es.decls.len {
        if es.decls[i].v.k != CV_STR { continue; }
        let p = es.decls[i].prop;
        if p == X_BACKGROUND_IMAGE || p == X_MASK_IMAGE || p == X_BORDER_IMAGE_SOURCE || p == X_LIST_STYLE_IMAGE ||
           p == X_CONTENT || p == X_FILTER || p == X_BACKDROP_FILTER {
            es.decls[i].v.source = (if base >= 0 { base } else { css_decl_base(es, pos) }) as i32;
        }
    }
}
fn units_eq_ci(es: const Es&, lo: i64, hi: i64, w: const u8[:]) -> bool {
    if hi - lo != w.len { return false; }
    for i in w.len { if ascii_lower(es.units[lo + i] as i64) != (w[i] as i64) { return false; } }
    return true;
}
fn css_has_keyword(es: const Es&, s: i64, w: const u8[:]) -> bool {
    if s < 0 { return false; }
    let x = es.strs[s];
    var i = x.start;
    let end = x.start + x.len;
    while i < end {
        while i < end && is_css_space(es.units[i] as i64) { i += 1; }
        let lo = i;
        while i < end && !is_css_space(es.units[i] as i64) { i += 1; }
        if units_eq_ci(es, lo, i, w) { return true; }
    }
    return false;
}
// Expand text-box here so each longhand participates in the cascade.
// The trim keyword may come before or after a contiguous edge pair.
fn css_text_box(es: Es&, m: i64, n: i64, imp: bool) {
    if n > 3 { return; }
    var trim = atom(es, "trim-both");
    var edge = W_AUTO;
    let t = es.vt[m];
    if n == 1 && css_wide(es, t) { trim = t.s; edge = t.s; }
    else if n == 1 && t.t == VT_IDENT && t.s == W_NORMAL { trim = W_NONE; }
    else {
        var lo = m;
        var hi = m + n;
        for i in m..hi {
            let w = es.vt[i].s;
            if es.vt[i].t != VT_IDENT { return; }
            if w == W_NONE || str_eq_ascii(es, w, "trim-start") || str_eq_ascii(es, w, "trim-end") || str_eq_ascii(es, w, "trim-both") {
                if i == m { lo += 1; }
                else if i == m + n - 1 { hi -= 1; }
                else { return; }
                trim = w;
                break;
            }
        }
        if hi - lo > 2 { return; }
        if lo < hi {
            let x = es.vt[lo];
            if x.t != VT_IDENT { return; }
            edge = x.s;
            if !str_eq_ascii(es, edge, "text") && !str_eq_ascii(es, edge, "cap") && !str_eq_ascii(es, edge, "ex") &&
               !str_eq_ascii(es, edge, "ideographic") && !str_eq_ascii(es, edge, "ideographic-ink") &&
               !(hi - lo == 1 && (edge == W_AUTO || str_eq_ascii(es, edge, "alphabetic"))) { return; }
            if hi - lo == 2 {
                let y = es.vt[lo + 1];
                if y.t != VT_IDENT || (!str_eq_ascii(es, y.s, "text") && !str_eq_ascii(es, y.s, "alphabetic") &&
                   !str_eq_ascii(es, y.s, "ideographic") && !str_eq_ascii(es, y.s, "ideographic-ink")) { return; }
                edge = concat_units(es, concat_units(es, edge, atom(es, " ")), y.s);
            }
        }
    }
    for value, i in [trim, edge] {
        let name = if i == 0 { atom(es, "text-box-trim") } else { atom(es, "text-box-edge") };
        es.decls.push(CssDecl { prop: -4, name: name as i32, v: CVal { k: CV_STR, s: value as i32 }, imp: imp });
    }
}
// Parse `name: es.units[lo..hi]` into longhand declarations on es.decls.
fn css_decl(es: Es&, name: i64, lo0: i64, hi0: i64, imp: bool) {
    var lo = lo0;
    var hi = hi0;
    while lo < hi && is_css_space(es.units[lo] as i64) { lo += 1; }
    while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
    let nm = es.strs[name];
    // Documents share what was parsed, so these count for all of them.
    if (nm.len >= 22 && str_starts_ascii(es, name, "contain-intrinsic-")) ||
        (nm.len == 18 && str_eq_ascii(es, name, "content-visibility")) { es.has_intrinsic_sizes = true; }
    if nm.len == 12 && str_eq_ascii(es, name, "reading-flow") { es.has_reading_flow = true; }
    if nm.len == 22 && str_eq_ascii(es, name, "position-try-fallbacks") || nm.len == 12 && str_eq_ascii(es, name, "position-try") { es.has_position_tries = true; }
    if nm.len == 11 && str_eq_ascii(es, name, "anchor-name") { es.has_anchor_names = true; }
    es.css_flow = css_flows(es, name);
    if nm.len == 2 && es.units[nm.start] as i64 == '-' && es.units[nm.start + 1] as i64 == '-' { return; }
    let custom = nm.len > 2 && es.units[nm.start] as i64 == '-' && es.units[nm.start + 1] as i64 == '-';
    if custom {
        if !css_value_sound(es, lo, hi0) { return; }
        var val: i64 = -1;
        if lo >= hi {
            var has_ws = false;
            for k in lo0..hi0 { if is_css_space(es.units[k] as i64) { has_ws = true; break; } }
            val = if has_ws { css_ascii(es, " ") } else { css_text(es, lo, hi) };
        } else {
            val = css_text(es, lo, hi);
        }
        es.decls.push(CssDecl { prop: -2, name: name as i32, v: CVal { k: CV_STR, s: val as i32 }, imp: imp });
        return;
    }
    if lo >= hi { return; }
    if css_has_var(es, lo, hi) {
        if !css_value_sound(es, lo, hi0) { return; }
        let pid = dict_or(es.css_ids, name, -1);
        if pid == X_ANIMATION_NAME || pid == X_TRANSITION_DURATION { es.css_motion = true; }
        else if pid < 0 {
            let code = dict_or(es.css_short, name, 0);
            if code == SH_TRANSITION || code == SH_ANIMATION || code == SH_ALL { es.css_motion = true; }
        }
        es.decls.push(CssDecl { prop: -3, name: name as i32, v: CVal { k: CV_VAR, s: css_text(es, lo, hi) as i32 }, imp: imp, base: css_decl_base(es, lo) as i32 });
        return;
    }
    if css_span_has_random(es, lo, hi) {
        let raw_s = css_text(es, lo, hi);
        var ridx: i64 = 0;
        let canon, ok = css_random_canon(es, raw_s, css_random_canon_prop(es, name), ridx);
        if !ok { return; }
        let cs = es.strs[canon];
        lo = cs.start;
        hi = cs.start + cs.len;
    }
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    let n = es.vt.len - mark;
    if n > 0 && nm.len == 8 && str_eq_ascii(es, name, "text-box") { css_text_box(es, mark, n, imp); }
    else if n > 0 && nm.len == 12 && str_eq_ascii(es, name, "position-try") {
        // Keep both longhands in the normal cascade, including when the
        // shorthand resets a previously specified ordering to normal.
        let first = es.vt[mark];
        let wide = n == 1 && css_wide(es, first);
        let order = first.t == VT_IDENT && (first.s == W_NORMAL || position_order_axis(es, first.s, false) != 0);
        if !order || n > 1 {
            let sort = if order || wide { first.s } else { W_NORMAL };
            let start = if order { es.vt[mark + 1].lo } else { lo };
            let list = css_text(es, start, hi);
            es.decls.push(CssDecl { prop: -4, name: atom(es, "position-try-order") as i32, v: CVal { k: CV_STR, s: sort as i32 }, imp: imp });
            es.decls.push(CssDecl { prop: -4, name: atom(es, "position-try-fallbacks") as i32, v: CVal { k: CV_STR, s: list as i32 }, imp: imp });
        }
    }
    else if n > 0 {
        let id = dict_or(es.css_ids, name, -1);
        if id >= 0 {
            if css_legacy_length(id) && !css_length_list(es,mark,n) { es.vt.resize(mark); return; }
            if (id == X_BACKGROUND_POSITION || id == X_MASK_POSITION || id == X_OBJECT_POSITION) && !css_positions_ok(es, id, mark, n) { es.vt.resize(mark); return; }
            if css_whole(id) && css_has_point(es, es.vt[mark]) { es.vt.resize(mark); return; }
            let first = es.decls.len;
            es.quirks_color_prop = es.doc_quirks && css_quirky_color_prop(id);
            if id == X_TEXT_ALIGN && !str_eq_ascii(es, name, "text-align-all") {
                if n == 1 { css_text_align(es, es.vt[mark], imp); }
            } else { css_longhand(es, id, mark, n, lo, hi, imp); }
            es.quirks_color_prop = false;
            // Keep the accepted pair in cascade order alongside the separate
            // axes. A later position shorthand resets both of them.
            if id == X_BACKGROUND_POSITION && es.decls.len > first {
                let pair = es.decls[first].v;
                es.decls.push(CssDecl { prop: -4, name: name as i32, v: pair, imp: imp });
            }
            // layout takes less than all of these
            let t = es.vt[mark];
            if id == X_TEXT_TRANSFORM || id == X_TEXT_OVERFLOW || (id == X_MIN_WIDTH || id == X_MAX_WIDTH || id == X_MIN_HEIGHT || id == X_MAX_HEIGHT) && t.t == VT_FUNC && str_eq_ascii(es, t.s, "fit-content") {
                es.decls.push(CssDecl { prop: -4, name: name as i32, v: CVal { k: CV_STR, s: css_text(es, lo, hi) as i32 }, imp: imp });
            }
        }
        else {
            let code = dict_or(es.css_short, name, 0);
            if (code == SH_MARGIN || code == SH_PADDING || code == SH_BWIDTH) &&
                !css_length_list(es,mark,n) { es.vt.resize(mark); return; }
            es.quirks_color_prop = es.doc_quirks && code == SH_BCOLOR;
            if code > 0 { css_shorthand(es, code, mark, n, lo, hi, imp); }
            es.quirks_color_prop = false;
            if code <= 0 && (!scrollbar_decl(es, name, mark, n) || !columns_decl(es, name, mark, n)) { es.vt.resize(mark); return; }
            if nm.len == 21 && str_starts_ascii(es, name, "background-position-") &&
                !background_axis_ok(es, name, mark, n) { es.vt.resize(mark); return; }
            // what layout knows nothing of is kept for getComputedStyle
            if code <= 0 || code == SH_BACKGROUND || code == SH_FONT || code == SH_DECO || code == SH_BORDER || code == SH_ANIMATION || code == SH_ALL || code == SH_LIST || code == SH_MASK || code == SH_BIMAGE || code == SH_LINE_CLAMP || code == SH_TEXT_WRAP || code == SH_WRAP || code == SH_COLLAPSE {
                es.decls.push(CssDecl { prop: -4, name: name as i32, v: CVal { k: CV_STR, s: css_text(es, lo, hi) as i32 }, imp: imp });
            }
        }
    }
    es.vt.resize(mark);
}
// An axis is a list of offsets, optionally measured from an edge.
// Reject the whole declaration if any entry is malformed.
fn background_axis_ok(es: Es&, name: i64, m: i64, n: i64) -> bool {
    let x = str_eq_ascii(es, name, "background-position-x");
    if !x && !str_eq_ascii(es, name, "background-position-y") { return true; }
    if n == 1 && css_wide(es, es.vt[m]) { return true; }
    var start = m;
    for i in m..(m + n + 1) {
        if i < m + n && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ',') { continue; }
        let count = i - start;
        if count < 1 || count > 2 { return false; }
        let a = es.vt[start];
        start = i + 1;
        if a.t == VT_IDENT {
            if count == 1 && a.s == W_CENTER { continue; }
            let side = if x { a.s == W_LEFT || a.s == W_RIGHT || str_eq_ascii(es,a.s,"x-start") || str_eq_ascii(es,a.s,"x-end") }
                else { a.s == W_TOP || a.s == W_BOTTOM || str_eq_ascii(es,a.s,"y-start") || str_eq_ascii(es,a.s,"y-end") };
            if !side { return false; }
            if count == 1 { continue; }
        } else if count != 1 { return false; }
        let t = es.vt[i - 1];
        if t.t == VT_NUM && t.a == 0.0 || t.t == VT_DIM && (t.s == U_PCT || css_len_unit(t.s)) { continue; }
        if t.t != VT_FUNC || !css_is_math(es,t.s) { return false; }
        let dim = cq_dimension(es,t);
        // A mixed length and percentage has no single dimension.
        if dim >= 0 && dim != CQ_LENGTH && dim != CQ_PERCENT { return false; }
    }
    return true;
}
// Is t a number that is written with a decimal point? No integer is.
fn css_has_point(es: const Es&, t: VTok) -> bool {
    if t.t != VT_NUM { return false; }
    for i in t.lo..t.hi { if es.units[i] as i64 == '.' { return true; } }
    return false;
}
fn column_length(es: const Es&, t: VTok) -> bool {
    return t.t == VT_NUM && t.a == 0.0 || t.t == VT_DIM && css_len_unit(t.s) && t.a >= 0.0 || t.t == VT_FUNC && css_is_math(es, t.s);
}
// Whether a declaration about columns that is kept as text means anything.
// A single width, style and colour make a column rule. Lists of them are
// left to the code that reads them.
fn columns_decl(es: Es&, name: i64, mark: i64, n: i64) -> bool {
    let nm = es.strs[name];
    let at = nm.start + (if str_starts_ascii(es, name, "-webkit-column") { 8 } else { 0 });
    if !str_starts_ascii(es, name, "column-") && at == nm.start { return true; }
    let u = es.units[at..nm.start + nm.len];
    let width = units_are(u, "column-width");
    let rule = units_are(u, "column-rule");
    if !width && !rule || n == 1 && css_wide(es, es.vt[mark]) { return true; }
    if width { return n == 1 && (es.vt[mark].t == VT_IDENT && es.vt[mark].s == W_AUTO || column_length(es, es.vt[mark])); }
    var seen: i64[3] = [0; 3];
    for i in mark..mark + n {
        let t = es.vt[i];
        if t.t == VT_CHAR || t.t == VT_FUNC && str_eq_ascii(es, t.s, "repeat") { return true; }
        if column_length(es, t) || t.t == VT_IDENT && (t.s == W_THIN || t.s == W_THICK || str_eq_ascii(es, t.s, "medium")) { seen[0] += 1; }
        else if t.t == VT_IDENT && rule_style(es, t.s) { seen[1] += 1; }
        else if css_value(es, t, 'c').k != CV_NONE { seen[2] += 1; }
        else { return false; }
    }
    return seen[0] < 2 && seen[1] < 2 && seen[2] < 2;
}
fn units_are(u: const u16[:], t: const u8[:]) -> bool {
    if u.len != t.len { return false; }
    for j in t.len { if u[j] as i64 != (t[j] as i64) { return false; } }
    return true;
}
fn rule_style(es: const Es&, w: i64) -> bool {
    return w == W_NONE || w == W_HIDDEN || w == W_SOLID || w == W_DASHED || w == W_DOTTED || w == W_DOUBLE || w == W_INSET || w == W_OUTSET ||
        str_eq_ascii(es, w, "ridge") || str_eq_ascii(es, w, "groove");
}
// These properties stay in the cascade's text store. Reject invalid
// declarations before they can hide an earlier valid gutter.
fn scrollbar_decl(es: const Es&, name: i64, mark: i64, n: i64) -> bool {
    if es.strs[name].len != 16 && es.strs[name].len != 15 { return true; }
    let gutter = str_eq_ascii(es, name, "scrollbar-gutter");
    if !gutter && !str_eq_ascii(es, name, "scrollbar-width") { return true; }
    let t = es.vt[mark];
    if t.t != VT_IDENT || n > 2 { return false; }
    if n == 1 {
        if t.s == W_AUTO || css_wide(es, t) { return true; }
        if gutter { return str_eq_ascii(es, t.s, "stable"); }
        return t.s == W_NONE || str_eq_ascii(es, t.s, "thin");
    }
    let u = es.vt[mark + 1];
    if !gutter || u.t != VT_IDENT { return false; }
    return str_eq_ascii(es, t.s, "stable") && str_eq_ascii(es, u.s, "both-edges") ||
        str_eq_ascii(es, t.s, "both-edges") && str_eq_ascii(es, u.s, "stable");
}
// A declaration's text with var() put in, or -1 when it means nothing: there
// is no <!-- or --> in a value.
fn css_subst_decl(es: Es&, d: CssDecl, vars: i64) -> i64 {
    es.sub_units = 0;
    es.sub_image = false;
    es.sub_taint = false;
    let saved_rp = es.rand_prop;
    let saved_ri = es.rand_idx;
    let saved_re = es.rand_early_idx;
    let saved_rit = es.rand_item_idx;
    es.rand_prop = css_random_canon_prop(es, d.name);
    es.rand_idx = 0;
    es.rand_early_idx = 0;
    es.rand_item_idx = 0;
    let t = css_subst(es, d.v.s, vars, true);
    es.rand_prop = saved_rp;
    es.rand_idx = saved_ri;
    es.rand_early_idx = saved_re;
    es.rand_item_idx = saved_rit;
    if t < 0 { return -1; }
    // A computed registered length cannot feed back into its own basis.
    let self_font = (es.sub_units & DEP_FONT) != 0 || ((es.sub_units & DEP_RFONT) != 0 && es.reg_st >= 0 && es.styles[es.reg_st].parent < 0);
    if self_font && dict_or(es.css_ids, d.name, -1) == X_FONT_SIZE { return -1; }
    if (es.sub_units & DEP_VIEW) != 0 && es.reg_st >= 0 && es.styles[es.reg_st].parent < 0 &&
       (str_eq_ascii(es, d.name, "overflow") || str_eq_ascii(es, d.name, "overflow-x") || str_eq_ascii(es, d.name, "overflow-y")) { return -1; }
    let s = es.strs[t];
    for i in s.len {
        if es.units[s.start + i] as i64 != '-' || i + 2 >= s.len && i < 3 { continue; }
        let at = s.start + i;
        if i + 2 < s.len && es.units[at + 1] as i64 == '-' && es.units[at + 2] as i64 == '>' { return -1; }
        if i >= 3 && es.units[at - 1] as i64 == '-' && es.units[at - 2] as i64 == '!' && es.units[at - 3] as i64 == '<' { return -1; }
    }
    return t;
}
// Are n tokens shadows?
fn css_shadow_ok(es: Es&, boxed: bool, m: i64, n: i64) -> bool {
    if n == 1 && es.vt[m].t == VT_IDENT && es.vt[m].s == W_NONE { return true; }
    var most: i64 = 3;
    if boxed { most = 4; }
    var lens: i64 = 0;
    var open = false; // lengths may follow the last
    var color = false;
    var inset = false;
    for i in m..(m + n + 1) {
        if i == m + n || es.vt[i].t == VT_CHAR && es.vt[i].s == ',' {
            if lens < 2 { return false; }
            lens = 0; color = false; inset = false; open = false;
            continue;
        }
        let t = es.vt[i];
        if t.t == VT_DIM || t.t == VT_NUM || t.t == VT_FUNC && css_is_math(es, t.s) {
            if lens > 0 && !open || lens == most || t.t == VT_NUM && t.a != 0.0 || t.t == VT_DIM && (t.s == U_PCT || t.s < 0) { return false; }
            if lens == 2 && t.t == VT_DIM && t.a < 0.0 { return false; }
            lens += 1;
            open = true;
            continue;
        }
        open = false;
        if boxed && t.t == VT_IDENT && str_eq_ascii(es, t.s, "inset") { if inset { return false; } inset = true; continue; }
        if color || css_value(es, t, 'c').k == CV_NONE { return false; }
        color = true;
    }
    return true;
}
// What lines a word of text-decoration-line draws: 1 under, 2 over, 4 through,
// 8 blinking; 0 for none, -1 when it's not one.
fn css_deco_line(es: const Es&, t: VTok) -> i64 {
    if t.t != VT_IDENT { return -1; }
    if t.s == W_NONE { return 0; }
    if t.s == W_UNDERLINE { return 1; }
    if t.s == W_OVERLINE { return 2; }
    if t.s == W_LINE_THROUGH { return 4; }
    if str_eq_ascii(es, t.s, "blink") { return 8; }
    if str_eq_ascii(es, t.s, "spelling-error") { return 16; }
    if str_eq_ascii(es, t.s, "grammar-error") { return 32; }
    return -1;
}
fn css_deco(lines: i64) -> CVal {
    var w = W_NONE;
    if (lines & 4) != 0 { w = W_LINE_THROUGH; }
    if (lines & 2) != 0 { w = W_OVERLINE; }
    if lines % 2 == 1 { w = W_UNDERLINE; }
    return CVal { k: CV_KW, a: lines as f64, s: w as i32 };
}
// Retain the canonical keyword for CSSOM and its edge flags for layout.
fn trim_value(es: Es&, bits: i64) -> CVal {
    var id = W_NONE;
    if bits == 1 { id = atom(es, "discard-before"); }
    else if bits == 2 { id = atom(es, "discard-after"); }
    else if bits == 3 { id = atom(es, "discard-before discard-after"); }
    else if bits == 4 { id = atom(es, "discard-inner"); }
    else if bits == 5 { id = atom(es, "discard-before discard-inner"); }
    else if bits == 6 { id = atom(es, "discard-after discard-inner"); }
    else if bits == 7 { id = atom(es, "discard-before discard-after discard-inner"); }
    var v = cv_kw(id);
    v.a = bits as f64;
    return v;
}
// Is this word of white-space one for wrapping, 1, or for white space, 2?
fn css_space_word(es: const Es&, t: VTok) -> i64 {
    if t.t != VT_IDENT { return 0; }
    if t.s == W_NOWRAP || str_eq_ascii(es, t.s, "wrap") { return 1; }
    if str_eq_ascii(es, t.s, "collapse") || str_eq_ascii(es, t.s, "preserve") || str_eq_ascii(es, t.s, "preserve-breaks") || str_eq_ascii(es, t.s, "preserve-spaces") || t.s == W_BREAK_SPACES { return 2; }
    return 0;
}
// Reject malformed transform functions before the cascade. Skipping one
// during placement would already have displaced an earlier valid value.
fn css_transform_args(es: Es&, name: i64, mark: i64) -> bool {
    let n = es.vt.len - mark;
    if n == 0 || n % 2 == 0 { return false; }
    let count = (n + 1) / 2;
    let scale = name_is(es, name, "scale") || name_is(es, name, "scale3d") || name_is(es, name, "scalex") ||
        name_is(es, name, "scaley") || name_is(es, name, "scalez");
    let depth = name_is(es, name, "perspective");
    let z = name_is(es, name, "translatez");
    let translate = z || name_is(es, name, "translate") || name_is(es, name, "translatex") ||
        name_is(es, name, "translatey") || name_is(es, name, "translate3d");
    let axis = name_is(es, name, "rotate3d");
    let matrix = name_is(es, name, "matrix") || name_is(es, name, "matrix3d");
    if name_is(es, name, "scale") || name_is(es, name, "translate") || name_is(es, name, "skew") {
        if count > 2 { return false; }
    } else if name_is(es, name, "scale3d") || name_is(es, name, "translate3d") {
        if count != 3 { return false; }
    } else if axis {
        if count != 4 { return false; }
    } else if matrix {
        if count != (if name_is(es, name, "matrix") { 6 } else { 16 }) { return false; }
    } else if count != 1 || !(scale || translate || depth || name_is(es, name, "rotate") ||
        name_is(es, name, "rotatex") || name_is(es, name, "rotatey") || name_is(es, name, "rotatez") ||
        name_is(es, name, "skewx") || name_is(es, name, "skewy")) { return false; }
    for i in count {
        if i > 0 {
            let comma = es.vt[mark + 2 * i - 1];
            if comma.t != VT_CHAR || comma.s != ',' { return false; }
        }
        let v = es.vt[mark + 2 * i];
        if v.t == VT_FUNC && css_is_math(es, v.s) { continue; }
        if matrix || axis && i < 3 {
            if v.t != VT_NUM { return false; }
        } else if scale {
            if v.t != VT_NUM && !(v.t == VT_DIM && v.s == U_PCT) { return false; }
        } else if translate || depth {
            if depth && v.t == VT_IDENT && v.s == W_NONE { continue; }
            if v.t == VT_NUM && v.a == 0.0 { continue; }
            if v.t != VT_DIM || (depth || z || i == 2) && v.s == U_PCT || depth && v.a < 0.0 ||
                css_value(es, v, 'l').k != CV_DIM { return false; }
        } else if !(v.t == VT_DIM && css_angle(v.s) || v.t == VT_NUM && v.a == 0.0) { return false; }
    }
    return true;
}
// Two words of transform-origin must be for different axes, and a length
// takes the place it is written in.
fn css_origin_ok(es: const Es&, m: i64, n: i64) -> bool {
    if n > 3 { return false; }
    let a = es.vt[m]; let b = es.vt[m + 1];
    let ax = a.t == VT_IDENT && (a.s == W_LEFT || a.s == W_RIGHT); let ay = a.t == VT_IDENT && (a.s == W_TOP || a.s == W_BOTTOM);
    let bx = b.t == VT_IDENT && (b.s == W_LEFT || b.s == W_RIGHT); let by = b.t == VT_IDENT && (b.s == W_TOP || b.s == W_BOTTOM);
    if ax && bx || ay && by { return false; }
    return !(ay && b.t != VT_IDENT) && !(bx && a.t != VT_IDENT);
}
fn css_transform_ok(es: Es&, m: i64, n: i64) -> bool {
    if n == 1 && es.vt[m].t == VT_IDENT && es.vt[m].s == W_NONE { return true; }
    let mark = es.vt.len;
    for i in m..(m + n) {
        let t = es.vt[i];
        if t.t != VT_FUNC { return false; }
        css_tokens(es, t.lo, t.hi);
        let ok = css_transform_args(es, t.s, mark);
        es.vt.resize(mark);
        if !ok { return false; }
    }
    return true;
}
fn css_wide(es: const Es&, t: VTok) -> bool { return t.t == VT_IDENT && (t.s == W_INHERIT || t.s == W_INITIAL || t.s == W_UNSET || css_reverts(t.s)); }
// Do not widen every style slot for two text-indent modifiers. The
// specified dimension and calc() both have a spare b. Once resolved,
// the flags follow the percent bit in CV_LEN.s or the basis bit in
// CV_CALC.b. Inheritance and style snapshots copy the value as a unit.
const INDENT_HANGING: i32 = 2;
const INDENT_EACH_LINE: i32 = 4;
fn indent_flags(v: CVal) -> i32 {
    if v.k == CV_LEN && v.s > 1 { return v.s & 6; }
    if v.k == CV_CALC { return (v.b as! i32) & 6; }
    return 0;
}
// object-view-box accepts the three rectangular basic shapes. Reject
// malformed declarations here so they cannot displace an earlier crop.
fn css_view_box_ok(es: Es&, t: VTok) -> bool {
    if t.t == VT_IDENT { return t.s == W_NONE; }
    if t.t != VT_FUNC { return false; }
    let rect = str_eq_ascii(es, t.s, "rect");
    let xywh = str_eq_ascii(es, t.s, "xywh");
    if !rect && !xywh && t.s != W_INSET { return false; }
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    var part: i64 = 0;
    var count: i64 = 0;
    var ok = true;
    for i in mark..es.vt.len {
        let v = es.vt[i];
        if part == 0 && v.t == VT_IDENT && str_eq_ascii(es, v.s, "round") {
            if count == 0 || count != 4 && (rect || xywh) { ok = false; break; }
            part = 1; count = 0; continue;
        }
        if part == 1 && count > 0 && v.t == VT_CHAR && v.s == '/' { part = 2; count = 0; continue; }
        count += 1;
        if count > 4 { ok = false; break; }
        if part == 0 && rect && v.t == VT_IDENT && v.s == W_AUTO { continue; }
        if v.t == VT_NUM && v.a == 0.0 { continue; }
        if v.t == VT_FUNC && css_is_math(es, v.s) && css_calc_dim_tok(es, v) == 1 { continue; }
        if v.t != VT_DIM || !(v.s == U_PCT || css_len_unit(v.s)) ||
           (part > 0 || xywh && count > 2) && v.a < 0.0 { ok = false; break; }
    }
    es.vt.resize(mark);
    return ok && count > 0 && (part > 0 || count == 4 || t.s == W_INSET);
}
fn css_longhand(es: Es&, id: i64, m: i64, n: i64, lo: i64, hi: i64, imp: bool) {
    let t = es.vt[m];
    if id == X_MARGIN_TRIM && n == 2 {
        let u = es.vt[m + 1];
        if t.t == VT_IDENT && u.t == VT_IDENT && t.s != u.s &&
            (str_eq_ascii(es, t.s, "block-start") || str_eq_ascii(es, t.s, "block-end")) &&
            (str_eq_ascii(es, u.s, "block-start") || str_eq_ascii(es, u.s, "block-end")) {
            css_push(es, id, cv_kw(W_BLOCK), imp);
        }
        return;
    }
    if id == X_MAX_LINES && n == 2 {
        let other = es.vt[m + 1];
        let number = if t.t == VT_NUM { t } else { other };
        let keyword = if t.t == VT_NUM { other } else { t };
        if number.t == VT_NUM && number.a >= 1.0 && floor(number.a) == number.a &&
                keyword.t == VT_IDENT && keyword.s == W_AUTO {
            css_push(es, id, CVal { k: CV_NUM, a: number.a, b: 1.0 }, imp);
        }
        return;
    }
    if id == X_WRITING_MODE && n == 1 && t.t == VT_IDENT {
        // The SVG writing-mode aliases compute to CSS writing modes.
        if str_eq_ascii(es, t.s, "tb") || str_eq_ascii(es, t.s, "tb-rl") {
            css_push(es, id, cv_kw(W_VERTICAL_RL), imp);
            return;
        }
        if str_eq_ascii(es, t.s, "lr") || str_eq_ascii(es, t.s, "rl") ||
            str_eq_ascii(es, t.s, "lr-tb") || str_eq_ascii(es, t.s, "rl-tb") {
            css_push(es, id, cv_kw(W_HORIZONTAL_TB), imp);
            return;
        }
    }
    if id == X_WHITE_SPACE || id == X_SPACE_TRIM {
        var trims: i64 = 0;
        var base = W_NORMAL;
        var mode = W_AUTO;
        var collapse = W_AUTO;
        if n == 1 && (css_wide(es, t) || id == X_SPACE_TRIM && t.s == W_NONE ||
            id == X_WHITE_SPACE && css_space_word(es, t) == 0 && css_takes(es, id, cv_kw(t.s))) {
            if t.t != VT_IDENT { return; }
            base = t.s;
        } else {
            // Validate all three components before resetting any longhand.
            for i in m..m + n {
                let v = es.vt[i];
                let kind = css_space_word(es, v);
                if kind != 0 && id == X_SPACE_TRIM { return; }
                if kind == 1 && mode == W_AUTO { mode = v.s; continue; }
                if kind == 2 && collapse == W_AUTO { collapse = v.s; continue; }
                if v.t != VT_IDENT { return; }
                let bit: i64 = if str_eq_ascii(es, v.s, "discard-before") { 1 } else if str_eq_ascii(es, v.s, "discard-after") { 2 } else if str_eq_ascii(es, v.s, "discard-inner") { 4 } else { 0 };
                if bit == 0 || (trims & bit) != 0 { return; }
                trims = trims | bit;
            }
        }
        if id == X_WHITE_SPACE {
            css_push(es, id, cv_kw(base), imp);
            css_push(es, X_WRAP, cv_kw(mode), imp);
            css_push(es, X_COLLAPSE, cv_kw(collapse), imp);
        }
        let trim = if n == 1 && css_wide(es,t) { cv_kw(base) } else { trim_value(es,trims) };
        css_push(es, X_SPACE_TRIM, trim, imp);
        return;
    }
    if n == 1 && css_wide(es, t) { css_push(es, id, cv_kw(t.s), imp); return; }
    if id == X_OBJECT_VIEW_BOX && (n != 1 || !css_view_box_ok(es, t)) { return; }
    if id == X_IMAGE_ORIENTATION && (n != 1 || t.t != VT_IDENT || t.s != W_NONE && !str_eq_ascii(es, t.s, "from-image")) { return; }
    if id == X_OUTLINE_COLOR && n == 1 && t.t == VT_IDENT && t.s == W_AUTO { css_push(es, id, cv_kw(W_AUTO), imp); return; }
    let ty = es.css_types[id];
    if id == X_TEXT_DECORATION_LINE {
        var line: i64 = 0;
        for i in m..(m + n) {
            let l = css_deco_line(es, es.vt[i]);
            if l < 0 || (line & l) != 0 || l == 0 && n > 1 { return; }
            line |= l;
        }
        css_push(es, id, css_deco(line), imp);
        return;
    }
    if id == X_HYPHENATE_LIMIT_LINES {
        if n != 1 || !(css_is_int_tok(es, t) && t.a >= 0.0 || t.t == VT_IDENT && str_eq_ascii(es, t.s, "no-limit") ||
                t.t == VT_FUNC && css_is_math(es, t.s) && cq_dimension(es, t) == CQ_NUMBER) { return; }
    }
    if id == X_HYPHENATE_LIMIT_CHARS {
        if n > 3 { return; }
        for i in m..m + n {
            let u = es.vt[i];
            if !(css_is_int_tok(es, u) && u.a >= 1.0 || u.t == VT_IDENT && u.s == W_AUTO ||
                    u.t == VT_FUNC && css_is_math(es, u.s) && cq_dimension(es, u) == CQ_NUMBER) { return; }
        }
    }
    if id == X_TEXT_INDENT && n == 1 && t.t == VT_IDENT && !css_wide(es,t) { return; }
    if id == X_TEXT_INDENT && n > 1 {
        var length = CVal {};
        var hanging = false;
        var each_line = false;
        for i in m..(m + n) {
            let x = es.vt[i];
            if x.t == VT_IDENT {
                if !hanging && str_eq_ascii(es,x.s,"hanging") { hanging = true; }
                else if !each_line && str_eq_ascii(es,x.s,"each-line") { each_line = true; }
                else { return; }
            } else {
                if length.k != CV_NONE { return; }
                length = css_value(es,x,'l');
                if length.k == CV_NONE { return; }
            }
        }
        if length.k != CV_DIM && length.k != CV_CALC { return; }
        if hanging { length.b = INDENT_HANGING as f64; }
        if each_line { length.b += INDENT_EACH_LINE as f64; }
        css_push(es, id, length, imp);
        return;
    }
    if id == X_ANIMATION_NAME || id == X_TRANSITION_DURATION { es.css_motion = true; }
    if n == 2 && id >= X_BORDER_TOP_LEFT_RADIUS && id <= X_BORDER_BOTTOM_LEFT_RADIUS { css_radii(es, id, m, m + 1, imp); return; }
    if ty == 's' {
        if id == X_HYPHENATE_CHARACTER && !(n == 1 && (t.t == VT_STR || t.t == VT_IDENT && t.s == W_AUTO)) { return; }
        if id == X_TRANSFORM && !css_transform_ok(es, m, n) { return; }
        if id == X_TRANSFORM_ORIGIN && n > 1 && !css_origin_ok(es, m, n) { return; }
        if id == X_BACKGROUND_POSITION {
            var convert = false;
            for i in m..(m+n) {
                let v = es.vt[i];
                if v.t == VT_NUM && v.a != 0.0 && es.doc_quirks { convert = true; continue; }
                if v.t == VT_CHAR && v.s == ',' || v.t == VT_IDENT && (css_wide(es,v) ||
                    v.s == W_LEFT || v.s == W_RIGHT || v.s == W_CENTER || v.s == W_TOP || v.s == W_BOTTOM) { continue; }
                if v.t == VT_IDENT || v.t == VT_FUNC && css_is_math(es,v.s) && cq_dimension(es,v) == CQ_NUMBER ||
                    css_value(es,v,'l').k == CV_NONE { return; }
            }
            // This property stores a token list for both paint and CSSOM.
            // Copy it only after validation, preserving layer separators.
            if convert {
                var last = lo;
                let start = es.units.len;
                for i in m..(m+n) {
                    let v = es.vt[i];
                    if v.t != VT_NUM { continue; }
                    for j in last..v.hi { es.units.push(es.units[j]); }
                    units_ascii(es,"px");
                    last = v.hi;
                }
                for j in last..hi { es.units.push(es.units[j]); }
                let s = str_from_tail(es,start);
                css_push(es,id,CVal { k:CV_STR,s:s as i32 },imp);
                return;
            }
        }
        if (id == X_BOX_SHADOW || id == X_TEXT_SHADOW) && !css_shadow_ok(es, id == X_BOX_SHADOW, m, n) { return; }
        if (id == X_FILL || id == X_STROKE) && !css_paint_ok(es, m, n) { return; }
        if (id == X_BOX_SHADOW || id == X_TEXT_SHADOW || id == X_FILL || id == X_STROKE) && !(n == 1 && t.t == VT_IDENT && t.s == W_NONE) { es.col_any = true; }
        if (id == X_ANIMATION_NAME || id == X_CONTAINER_NAME) && !(n == 1 && t.t == VT_IDENT && t.s == W_NONE) { css_push(es, id, CVal { k: CV_STR, s: css_text(es, lo, hi) as i32 }, imp); return; }
        if (id == X_BACKGROUND_IMAGE || id == X_MASK_IMAGE || id == X_LIST_STYLE_IMAGE || id == X_BORDER_IMAGE_SOURCE) && !css_images_ok(es, m, n) { return; }
        if id == X_GRID_TEMPLATE_COLUMNS || id == X_GRID_TEMPLATE_ROWS {
            var ok = true;
            var tracks: i64 = 0;
            var auto_repeat = -1;
            for k in m..m + n {
                if track_is_auto_repeat(es, es.vt[k]) {
                    if auto_repeat >= 0 { return; }
                    auto_repeat = k;
                }
            }
            var sub = false;
            var j = m;
            while j < m + n {
                let tj = es.vt[j];
                if tj.t == VT_CHAR && tj.s == '[' {
                    j += 1;
                    while j < m + n && !(es.vt[j].t == VT_CHAR && es.vt[j].s == ']') { j += 1; }
                    if j >= m + n { ok = false; break; }
                    j += 1;
                    continue;
                }
                if tj.t == VT_IDENT {
                    if tj.s == W_NONE { if n != 1 { ok = false; } break; }
                    if str_eq_ascii(es, tj.s, "subgrid") || str_eq_ascii(es, tj.s, "masonry") {
                        if j != m { ok = false; break; }
                        sub = true; j += 1; continue;
                    }
                    if sub || auto_repeat >= 0 || !(tj.s == W_AUTO || tj.s == W_MIN_CONTENT || tj.s == W_MAX_CONTENT) { ok = false; break; }
                    tracks += 1; j += 1; continue;
                }
                if auto_repeat >= 0 && j != auto_repeat && !sub {
                    if tj.t == VT_FUNC && str_eq_ascii(es, tj.s, "repeat") {
                        if !grid_fixed_repeat(es, tj) { return; }
                    } else if !grid_fixed_track(es, tj) { return; }
                }
                if tj.t == VT_DIM {
                    if sub || tj.a < 0.0 { ok = false; break; }
                    tracks += 1; j += 1; continue;
                }
                if tj.t == VT_NUM {
                    if sub || tj.a != 0.0 { ok = false; break; }
                    tracks += 1; j += 1; continue;
                }
                if tj.t == VT_FUNC {
                    if sub && !str_eq_ascii(es, tj.s, "repeat") { ok = false; break; }
                    if !str_eq_ascii(es, tj.s, "repeat") && !str_eq_ascii(es, tj.s, "minmax") && !str_eq_ascii(es, tj.s, "fit-content") && !css_is_math(es, tj.s) { ok = false; break; }
                    tracks += 1; j += 1; continue;
                }
                ok = false; break;
            }
            if !ok || (!sub && tracks == 0 && !(n == 1 && t.t == VT_IDENT && t.s == W_NONE)) { return; }
        }
        if n == 1 && t.t == VT_IDENT {
            // the names of lines keep their case
            if id == X_FONT_FAMILY && !css_generic(es, t.s) { css_push(es, id, CVal { k: CV_STR, s: css_text(es, lo, hi) as i32 }, imp); return; }
            if id == X_LIST_STYLE_TYPE { css_push(es, id, cv_kw(cnt_style_name(es, t)), imp); return; }
            if id >= X_COUNTER_RESET && id <= X_COUNTER_SET && t.s != W_NONE { let a = cnt_name(es, t); css_push(es, id, cv_kw(a), imp); return; }
            if id == X_WILL_CHANGE && t.s != W_AUTO { css_push(es, id, CVal { k: CV_STR, s: css_text(es, lo, hi) as i32 }, imp); return; }
            if id >= X_GRID_COLUMN_START && id <= X_GRID_ROW_END && t.s != W_AUTO { let a = atom_units(es, es.units[t.lo..t.hi]); css_push(es, id, cv_kw(a), imp); return; }
            css_push(es, id, cv_kw(t.s), imp);
            return;
        }
        // Declarations and computed style rows are traced. Reuse a
        // sampled transform without making every old frame a native root.
        if id == X_TRANSFORM {
            let at = es.units.len;
            for i in lo..hi { es.units.push(es.units[i]); }
            css_push(es, id, CVal { k: CV_STR, s: js_tail(es, at) as i32 }, imp);
            return;
        }
        var value = css_text(es, lo, hi);
        if id == X_BACKGROUND_IMAGE && hi - lo >= 512 { value = js_text(es, value); }
        css_push(es, id, CVal { k: CV_STR, s: value as i32 }, imp);
        return;
    }
    if id == X_DISPLAY {
        if n == 2 || n == 3 {
            let d = css_display_pair(es, m, n);
            if d >= 0 { css_push(es, id, cv_kw(d), imp); }
            return;
        }
        if n == 1 && t.t == VT_IDENT && str_eq_ascii(es, t.s, "-webkit-flex") { css_push(es, id, cv_kw(W_FLEX), imp); return; }
        if n == 1 && t.t == VT_IDENT && str_eq_ascii(es, t.s, "-webkit-inline-flex") { css_push(es, id, cv_kw(W_INLINE_FLEX), imp); return; }
        if n > 1 || !css_display_ok(es, t) { return; }
        css_push(es, id, cv_kw(t.s), imp);
        return;
    }
    // The word for every control isn't known yet, so a declaration of it counts for nothing.
    if id == X_APPEARANCE && n == 1 && t.t == VT_IDENT && str_eq_ascii(es, t.s, "base") { return; }
    if id == X_FONT_WEIGHT && n != 1 { return; }
    if ty == 'l' && t.t == VT_FUNC && css_is_math(es, t.s) && cq_dimension(es, t) == CQ_NUMBER { return; }
    if id == X_FONT_WEIGHT && t.t == VT_IDENT && t.s == W_BOLD { css_push(es, id, CVal { k: CV_NUM, a: 700.0 }, imp); return; }
    if id == X_FONT_WEIGHT && t.t == VT_IDENT && t.s == W_NORMAL { css_push(es, id, CVal { k: CV_NUM, a: 400.0 }, imp); return; }
    if id == X_FONT_STYLE && n > 1 {
        let q = es.vt[m + 1];
        if n > 2 || t.t != VT_IDENT || t.s != W_OBLIQUE || q.t != VT_FUNC && (q.t != VT_DIM || !css_angle(q.s)) { return; }
        let v = css_oblique(es, q);
        if v.k != 0 { css_push(es, id, v, imp); }
        return;
    }
    // "safe center", "unsafe end", "underline dotted" and friends: last keyword wins
    if id == X_FLEX_WRAP && n == 2 {
        let how = flex_balance(es.vt[m], es.vt[m + 1]);
        if how >= 0 { css_push(es, id, cv_kw(how), imp); }
        return;
    }
    if id == X_CONTAINER_TYPE && n > 1 {
        let kinds = container_kinds(es, m, m + n);
        if kinds.k != 0 { css_push(es, id, kinds, imp); }
        return;
    }
    if css_aligns(id) {
        let v, used = css_align(es, id, m, m + n);
        if used == n { css_push(es, id, v, imp); }
        return;
    }
    let k = m;
    if n > 1 && ty == 'k' && es.css_worded[id] && id != X_TEXT_DECORATION_LINE && id != X_TEXT_TRANSFORM && id != X_FONT_STYLE { return; }
    if n > 1 && ty != 'k' && id != X_BORDER_SPACING { if es.vt[m + 1].t != VT_CHAR { return; } }
    if id == X_BORDER_SPACING {
        // across, and down
        if n > 2 { return; }
        let v = css_value(es, es.vt[k + n - 1], ty);
        let x = css_value(es, es.vt[k], ty);
        if v.k == 0 || x.k == 0 || n > 1 && (v.k == CV_KW || x.k == CV_KW) { return; }
        css_push(es, X_BORDER_SPACING_Y, v, imp);
    }
    css_push(es, id, css_value(es, es.vt[k], ty), imp);
}
fn list_display(d: i64) -> bool {
    return d == W_LIST_ITEM || d == W_INLINE_LIST || d == W_INLINE_ROOT_LIST || d == W_ROOT_LIST;
}
// A display of several words: one for the outside, the inside, and list-item.
fn css_display_pair(es: const Es&, m: i64, n: i64) -> i64 {
    var out: i64 = -1;
    var ins: i64 = -1;
    var item = false;
    for i in m..m + n {
        let t = es.vt[i];
        if t.t != VT_IDENT { return -1; }
        if (t.s == W_BLOCK || t.s == W_INLINE) && out < 0 { out = t.s; }
        else if t.s == W_LIST_ITEM && !item { item = true; }
        else if (t.s == W_FLEX || t.s == W_GRID || t.s == W_GRID_LANES || t.s == W_TABLE || t.s == W_RUBY || t.s == W_FLOW_ROOT || str_eq_ascii(es, t.s, "flow") || t.s == W_MATH) && ins < 0 { ins = t.s; }
        else { return -1; }
    }
    if item {
        if ins >= 0 && ins != W_FLOW_ROOT && !str_eq_ascii(es, ins, "flow") { return -1; }
        if out == W_INLINE { return if ins == W_FLOW_ROOT { W_INLINE_ROOT_LIST } else { W_INLINE_LIST }; }
        return if ins == W_FLOW_ROOT { W_ROOT_LIST } else { W_LIST_ITEM };
    }
    if ins == W_RUBY { return if out == W_BLOCK { W_BLOCK_RUBY } else { W_RUBY }; }
    if ins == W_MATH { return if out == W_BLOCK { W_BLOCK_MATH } else { W_MATH }; }
    if out == W_INLINE {
        if ins == W_FLEX { return W_INLINE_FLEX; }
        if ins == W_GRID { return W_INLINE_GRID; }
        if ins == W_GRID_LANES { return W_INLINE_GRID_LANES; }
        if ins == W_TABLE { return W_INLINE_TABLE; }
        if ins == W_FLOW_ROOT { return W_INLINE_BLOCK; }
        return W_INLINE;
    }
    if ins == W_FLEX || ins == W_GRID || ins == W_GRID_LANES || ins == W_TABLE || ins == W_FLOW_ROOT { return ins; }
    return W_BLOCK;
}
fn track_is_auto_repeat(es: const Es&, t: VTok) -> bool {
    if t.t != VT_FUNC || !str_eq_ascii(es, t.s, "repeat") { return false; }
    var p = t.lo;
    while p < t.hi && is_css_space(es.units[p] as i64) { p += 1; }
    return p < t.hi && (es.units[p] as i64 == 'a' || es.units[p] as i64 == 'A');
}
fn grid_fraction(es: const Es&, t: VTok) -> bool {
    return t.t == VT_DIM && t.hi - t.lo > 2 && (es.units[t.hi - 2] as i64 | 32) == 'f' && (es.units[t.hi - 1] as i64 | 32) == 'r';
}
// Outside an auto-repeat the other tracks must be fixed sizes. A
// minmax() track is fixed if either of its bounds is a length or percent.
fn grid_fixed_bound(es: const Es&, t: VTok) -> bool {
    if t.t == VT_NUM { return t.a == 0.0; }
    if t.t == VT_FUNC { return css_is_math(es, t.s); }
    return t.t == VT_DIM && !grid_fraction(es, t);
}
fn grid_fixed_track(es: Es&, t: VTok) -> bool {
    if t.t != VT_FUNC || !str_eq_ascii(es, t.s, "minmax") { return grid_fixed_bound(es, t); }
    let at = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let ok = es.vt.len == at + 3 && (grid_fixed_bound(es, es.vt[at]) || grid_fixed_bound(es, es.vt[at+2]));
    es.vt.resize(at);
    return ok;
}
fn grid_fixed_repeat(es: Es&, t: VTok) -> bool {
    let at = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    var ok = true;
    var names = false;
    for i in at+2..es.vt.len {
        let v = es.vt[i];
        if v.t == VT_CHAR && v.s == '[' { names = true; }
        else if v.t == VT_CHAR && v.s == ']' { names = false; }
        else if !names && !grid_fixed_track(es, v) { ok = false; break; }
    }
    es.vt.resize(at);
    return ok;
}

fn css_display_ok(es: const Es&, t: VTok) -> bool {
    if t.t != VT_IDENT { return false; }
    let s = t.s;
    return s == W_NONE || s == W_MATH || s == W_RUBY || s == W_RUBY_TEXT || s == W_BLOCK || s == W_INLINE || s == W_INLINE_BLOCK || s == W_FLEX || s == W_INLINE_FLEX || s == W_GRID || s == W_INLINE_GRID || s == W_GRID_LANES || s == W_INLINE_GRID_LANES || s == W_TABLE || s == W_INLINE_TABLE || s == W_TABLE_ROW || s == W_TABLE_CELL || s == W_TABLE_ROW_GROUP || s == W_TABLE_HEADER_GROUP || s == W_TABLE_FOOTER_GROUP || s == W_TABLE_CAPTION || s == W_TABLE_COLUMN || s == W_TABLE_COLUMN_GROUP || s == W_LIST_ITEM || s == W_CONTENTS || s == W_FLOW_ROOT || s == W_WEBKIT_BOX || s == W_INLINE_WEBKIT_BOX || s == W_RUBY_BASE || s == W_RUBY_BASE_CONTAINER || s == W_RUBY_TEXT_CONTAINER || str_eq_ascii(es, s, "run-in");
}
// CSS keeps the authored spelling in the declaration but computes both
// flex-* and flow-* to flow-relative alignment, including reversed axes.
fn alignment_word(s: i64) -> i64 {
    if s == W_FLOW_START { return W_FLEX_START; }
    if s == W_FLOW_END { return W_FLEX_END; }
    return s;
}
// The shorthand resets last-line alignment unless it explicitly
// requests justification on every line or follows the parent.
fn css_text_align(es: Es&, t: VTok, imp: bool) {
    if t.t != VT_IDENT { return; }
    if str_eq_ascii(es, t.s, "justify-all") {
        css_push(es, X_TEXT_ALIGN, cv_kw(W_JUSTIFY), imp);
        css_push(es, X_TEXT_ALIGN_LAST, cv_kw(W_JUSTIFY), imp);
    } else if css_takes(es, X_TEXT_ALIGN, cv_kw(t.s)) {
        let last = if css_wide(es,t) || str_eq_ascii(es,t.s,"match-parent") { t.s } else { W_AUTO };
        css_push(es, X_TEXT_ALIGN, cv_kw(t.s), imp);
        css_push(es, X_TEXT_ALIGN_LAST, cv_kw(last), imp);
    }
}
fn text_alignment(es: const Es&, st: i64) -> i64 {
    let v = s_kw(es, st, X_TEXT_ALIGN);
    if v == W_WEBKIT_LEFT { return W_LEFT; }
    if v == W_WEBKIT_CENTER { return W_CENTER; }
    if v == W_WEBKIT_RIGHT { return W_RIGHT; }
    return v;
}
// `wrap` or `wrap-reverse` with `balance`, in either order, or -1.
fn flex_balance(a: VTok, b: VTok) -> i64 {
    if a.t != VT_IDENT || b.t != VT_IDENT { return -1; }
    let other = if a.s == W_BALANCE { b.s } else if b.s == W_BALANCE { a.s } else { -1 };
    if other == W_WRAP { return W_BALANCE; }
    return if other == W_WRAP_REVERSE { W_REVERSE_BALANCE } else { -1 };
}
fn css_aligns(id: i64) -> bool { return id == X_JUSTIFY_CONTENT || id == X_ALIGN_CONTENT || id == X_ALIGN_ITEMS || id == X_ALIGN_SELF || id == X_JUSTIFY_ITEMS || id == X_JUSTIFY_SELF; }
// An alignment property's value from the tokens m..end, and how many it takes
// (none if it isn't one). A safe one has an a of 1, an unsafe one 2.
fn css_align(es: const Es&, id: i64, m: i64, end: i64) -> CVal, i64 {
    if m >= end || es.vt[m].t != VT_IDENT { return CVal {}, 0; }
    let s = alignment_word(es.vt[m].s);
    var next: i64 = -1;
    if m + 1 < end && es.vt[m + 1].t == VT_IDENT { next = alignment_word(es.vt[m + 1].s); }
    if next >= 0 && (s == W_SAFE || s == W_UNSAFE) {
        if next == W_NORMAL && (id == X_ALIGN_CONTENT || id == X_JUSTIFY_CONTENT) { return CVal {}, 0; }
        if next == W_STRETCH || next == W_BASELINE || next == W_AUTO || next == W_SPACE_BETWEEN || next == W_SPACE_AROUND || next == W_SPACE_EVENLY || next == W_LEGACY { return CVal {}, 0; }
        var how = 1.0;
        if s == W_UNSAFE { how = 2.0; }
        return CVal { k: CV_KW, a: how, s: next as i32 }, 2;
    }
    if next == W_BASELINE && str_eq_ascii(es, s, "last") { return cv_kw(W_LAST_BASELINE), 2; }
    if next == W_BASELINE && str_eq_ascii(es, s, "first") { return cv_kw(W_BASELINE), 2; }
    if id == X_JUSTIFY_ITEMS && next >= 0 && (s == W_LEGACY || next == W_LEGACY) {
        var o = s;
        if s == W_LEGACY { o = next; }
        if o == W_LEFT || o == W_RIGHT || o == W_CENTER { return CVal { k: CV_KW, a: 3.0, s: o as i32 }, 2; }
    }
    return cv_kw(s), 1;
}
// A place- shorthand.
fn css_place(es: Es&, p0: i64, p1: i64, m: i64, n: i64, imp: bool) {
    let a, k = css_align(es, p0, m, m + n);
    if k == 0 { return; }
    var b = a;
    if k < n { let v, j = css_align(es, p1, m + k, m + n); if k + j != n { return; } b = v; }
    else if p0 == X_ALIGN_CONTENT && (a.s == W_BASELINE || a.s == W_LAST_BASELINE) { b = cv_kw(W_START); }
    if !css_takes(es, p0, a) || !css_takes(es, p1, b) { return; }
    css_push(es, p0, a, imp);
    css_push(es, p1, b, imp);
}
fn css_four(es: Es&, p0: i64, p1: i64, p2: i64, p3: i64, ty: u8, m: i64, n: i64, imp: bool) {
    if n > 4 { return; }
    let a = css_value(es, es.vt[m], ty);
    var b = a;
    if n > 1 { b = css_value(es, es.vt[m + 1], ty); }
    var c = a;
    if n > 2 { c = css_value(es, es.vt[m + 2], ty); }
    var d = b;
    if n > 3 { d = css_value(es, es.vt[m + 3], ty); }
    if !css_takes(es, p0, a) || !css_takes(es, p1, b) || !css_takes(es, p2, c) || !css_takes(es, p3, d) { return; }
    css_push(es, p0, a, imp); css_push(es, p1, b, imp); css_push(es, p2, c, imp); css_push(es, p3, d, imp);
}
fn gap_ok(es: Es&, t: VTok) -> bool {
    let v = css_value(es, t, 'l');
    return v.k != CV_NONE && !(v.k == CV_DIM && v.a < 0.0);
}
fn css_two(es: Es&, p0: i64, p1: i64, ty: u8, m: i64, n: i64, imp: bool) {
    let a = css_value(es, es.vt[m], ty);
    var b = a;
    if n > 1 { b = css_value(es, es.vt[m + 1], ty); }
    if n > 2 || !css_takes(es, p0, a) || !css_takes(es, p1, b) { return; }
    css_push(es, p0, a, imp);
    css_push(es, p1, b, imp);
}
fn css_is_bstyle(s: i64) -> bool { return s == W_NONE || s == W_HIDDEN || s == W_SOLID || s == W_DASHED || s == W_DOTTED || s == W_DOUBLE; }
// "width style color" in any order for properties (pw, ps, pc).
fn css_line(es: Es&, pw: i64, ps: i64, pc: i64, m: i64, n: i64, imp: bool) {
    var w = CVal { k: CV_DIM, a: 3.0, s: U_PX as i32 };
    var s = cv_kw(W_NONE);
    var c = cv_kw(W_CURRENTCOLOR);
    var has_w = false;
    var has_s = false;
    var has_c = false;
    for i in m..(m + n) {
        let t = es.vt[i];
        if t.t == VT_IDENT && (css_is_bstyle(t.s) || str_eq_ascii(es, t.s, "inset") || str_eq_ascii(es, t.s, "outset") || str_eq_ascii(es, t.s, "groove") || str_eq_ascii(es, t.s, "ridge")) {
            if has_s { return; }
            s = cv_kw(t.s); has_s = true; continue;
        }
        if t.t == VT_IDENT && t.s == W_AUTO && ps == X_OUTLINE_STYLE {
            if !has_s { s = cv_kw(W_AUTO); has_s = true; continue; }
            if !has_c { c = cv_kw(W_AUTO); has_c = true; continue; }
            return;
        }
        let col = css_value(es, t, 'c');
        if col.k != CV_NONE { if has_c { return; } c = col; has_c = true; continue; }
        let x = css_value(es, t, 'w');
        if x.k != CV_NONE { if has_w { return; } w = x; has_w = true; }
        else { return; }
    }
    css_push(es, pw, w, imp);
    css_push(es, ps, s, imp);
    css_push(es, pc, c, imp);
}
fn css_wide_all(es: Es&, code: i64, v: CVal, imp: bool) {
    if code == SH_FONT_SYNTHESIS { for k in 4 { css_push(es, X_FONT_SYNTHESIS_WEIGHT + k, v, imp); } return; }
    if code == SH_LINE_CLAMP || code == SH_WEBKIT_CLAMP {
        css_push(es, X_MAX_LINES, v, imp);
        css_push(es, X_CONTINUE, v, imp);
        css_push(es, X_BLOCK_ELLIPSIS, v, imp);
        return;
    }
    if code == SH_TEXT_WRAP {
        css_push(es, X_WRAP_STYLE, v, imp);
        css_push(es, X_WRAP, if v.s == W_INITIAL { cv_kw(atom(es, "wrap")) } else { v }, imp);
        return;
    }
    if code == SH_WRAP { css_push(es, X_WRAP, if v.s == W_INITIAL { cv_kw(atom(es, "wrap")) } else { v }, imp); return; }
    if code == SH_COLLAPSE { css_push(es, X_COLLAPSE, if v.s == W_INITIAL { cv_kw(atom(es, "collapse")) } else { v }, imp); return; }
    if code == SH_COLUMNS {
        css_push(es, X_COLUMN_COUNT, v, imp);
        es.decls.push(CssDecl { prop: -4, name: atom(es, "column-width") as i32, v: CVal { k: CV_STR, s: v.s }, imp: imp });
        es.decls.push(CssDecl { prop: -4, name: atom(es, "column-height") as i32, v: CVal { k: CV_STR, s: v.s }, imp: imp });
        es.decls.push(CssDecl { prop: -4, name: atom(es, "column-wrap") as i32, v: CVal { k: CV_STR, s: v.s }, imp: imp });
        return;
    }
    var p0: i64 = -1; var n: i64 = 0;
    if code == SH_SCROLL_MARGIN { for side in SCROLL_SIDES { css_push(es, side, v, imp); } return; }
    if code == SH_SCROLL_BLOCK { css_push(es, X_SCROLL_MARGIN_TOP, v, imp); css_push(es, X_SCROLL_MARGIN_BOTTOM, v, imp); return; }
    if code == SH_SCROLL_INLINE { css_push(es, X_SCROLL_MARGIN_LEFT, v, imp); css_push(es, X_SCROLL_MARGIN_RIGHT, v, imp); return; }
    if code == SH_MARGIN { p0 = X_MARGIN_TOP; n = 4; }
    else if code == SH_MBLOCK { css_push(es, X_MARGIN_TOP, v, imp); css_push(es, X_MARGIN_BOTTOM, v, imp); return; }
    else if code == SH_MINLINE { css_push(es, X_MARGIN_LEFT, v, imp); css_push(es, X_MARGIN_RIGHT, v, imp); return; }
    else if code == SH_PBLOCK { css_push(es, X_PADDING_TOP, v, imp); css_push(es, X_PADDING_BOTTOM, v, imp); return; }
    else if code == SH_PINLINE { css_push(es, X_PADDING_LEFT, v, imp); css_push(es, X_PADDING_RIGHT, v, imp); return; }
    else if code == SH_IBLOCK { css_push(es, X_TOP, v, imp); css_push(es, X_BOTTOM, v, imp); return; }
    else if code >= SH_PAIRS && code < SH_PAIRS + 6 {
        let g = FLOW_GROUPS[3 + (code - SH_PAIRS) / 2];
        if (code - SH_PAIRS) % 2 == 0 { css_push(es, g, v, imp); css_push(es, g + 2, v, imp); }
        else { css_push(es, g + 3, v, imp); css_push(es, g + 1, v, imp); }
        return;
    }
    else if code == SH_IINLINE { css_push(es, X_LEFT, v, imp); css_push(es, X_RIGHT, v, imp); return; }
    else if code == SH_PITEMS { css_push(es, X_ALIGN_ITEMS, v, imp); css_push(es, X_JUSTIFY_ITEMS, v, imp); return; }
    else if code == SH_PCONTENT { css_push(es, X_ALIGN_CONTENT, v, imp); css_push(es, X_JUSTIFY_CONTENT, v, imp); return; }
    else if code == SH_PSELF { css_push(es, X_ALIGN_SELF, v, imp); css_push(es, X_JUSTIFY_SELF, v, imp); return; }
    else if code == SH_FLOW { css_push(es, X_FLEX_DIRECTION, v, imp); css_push(es, X_FLEX_WRAP, v, imp); return; }
    else if code == SH_GCOL { css_push(es, X_GRID_COLUMN_START, v, imp); css_push(es, X_GRID_COLUMN_END, v, imp); return; }
    else if code == SH_GROW { css_push(es, X_GRID_ROW_START, v, imp); css_push(es, X_GRID_ROW_END, v, imp); return; }
    else if code == SH_GAREA { p0 = X_GRID_COLUMN_START; n = 4; }
    else if code == SH_GTEMPLATE || code == SH_GRID {
        css_push(es, X_GRID_TEMPLATE_COLUMNS, v, imp); css_push(es, X_GRID_TEMPLATE_ROWS, v, imp); css_push(es, X_GRID_TEMPLATE_AREAS, v, imp);
        if code == SH_GRID { css_push(es, X_GRID_AUTO_FLOW, v, imp); css_push(es, X_GRID_AUTO_ROWS, v, imp); css_push(es, X_GRID_AUTO_COLUMNS, v, imp); }
        return;
    }
    else if code == SH_BTOP || code == SH_BRIGHT || code == SH_BBOTTOM || code == SH_BLEFT {
        let k = code - SH_BTOP;
        css_push(es, X_BORDER_TOP_COLOR + k, v, imp); css_push(es, X_BORDER_TOP_WIDTH + k, v, imp); css_push(es, X_BORDER_TOP_STYLE + k, v, imp);
        return;
    }
    else if code == SH_TRANSITION { css_push(es, X_TRANSITION_PROPERTY, v, imp); css_push(es, X_TRANSITION_DURATION, v, imp); css_push(es, X_TRANSITION_DELAY, v, imp); css_push(es, X_TRANSITION_TIMING_FUNCTION, v, imp); css_push(es, X_TRANSITION_BEHAVIOR, v, imp); return; }
    else if code == SH_ANIMATION { css_push(es, X_ANIMATION_NAME, v, imp); css_push(es, X_ANIMATION_DURATION, v, imp); css_push(es, X_ANIMATION_DELAY, v, imp); css_push(es, X_ANIMATION_TIMING_FUNCTION, v, imp); css_push(es, X_ANIMATION_ITERATION_COUNT, v, imp); css_push(es, X_ANIMATION_DIRECTION, v, imp); css_push(es, X_ANIMATION_FILL_MODE, v, imp); css_push(es, X_ANIMATION_PLAY_STATE, v, imp); return; }
    else if code == 51 { css_push(es, X_CONTAINER_NAME, v, imp); css_push(es, X_CONTAINER_TYPE, v, imp); return; }
    else if code == SH_PADDING { p0 = X_PADDING_TOP; n = 4; }
    else if code == SH_BORDER { p0 = X_BORDER_TOP_COLOR; n = 12; }
    else if code == SH_RADIUS { p0 = X_BORDER_TOP_LEFT_RADIUS; n = 4; }
    else if code == SH_INSET { p0 = X_TOP; n = 4; }
    else if code == SH_OVERFLOW { p0 = X_OVERFLOW_X; n = 2; }
    else if code == SH_FLEX { p0 = X_FLEX_GROW; n = 3; }
    else if code == SH_GAP { p0 = X_ROW_GAP; n = 2; }
    else if code == SH_FONT { css_push(es, X_FONT_FAMILY, v, imp); css_push(es, X_FONT_SIZE, v, imp); css_push(es, X_FONT_STYLE, v, imp); css_push(es, X_FONT_WEIGHT, v, imp); css_push(es, X_LINE_HEIGHT, v, imp); return; }
    else if code == SH_BACKGROUND { css_push(es, X_BACKGROUND_COLOR, v, imp); for f in 7 { css_push(es, BG_PARTS[f], v, imp); } return; }
    else if code == SH_MASK { for f in 8 { css_push(es, MASK_PARTS[f], v, imp); } return; }
    else if code >= SH_CORNERS && code < SH_CORNERS + 4 { css_push(es, corner_of(code, 0), v, imp); css_push(es, corner_of(code, 1), v, imp); return; }
    else if code == SH_CORNER { p0 = X_CORNER_TOP_LEFT_SHAPE; n = 4; }
    else if code == SH_BIMAGE { p0 = X_BORDER_IMAGE_SOURCE; n = 5; }
    else if code == SH_OUTLINE { p0 = X_OUTLINE_WIDTH; n = 3; }
    else if code == SH_LIST { css_push(es, X_LIST_STYLE_TYPE, v, imp); css_push(es, X_LIST_STYLE_IMAGE, v, imp); css_push(es, X_LIST_STYLE_POSITION, v, imp); return; }
    else if code == SH_DECO { css_push(es, X_TEXT_DECORATION_LINE, v, imp); css_push(es, X_TEXT_DECORATION_STYLE, v, imp); css_push(es, X_TEXT_DECORATION_THICKNESS, v, imp); css_push(es, X_TEXT_DECORATION_COLOR, v, imp); return; }
    else if code == SH_BWIDTH { p0 = X_BORDER_TOP_WIDTH; n = 4; }
    else if code == SH_BSTYLE { p0 = X_BORDER_TOP_STYLE; n = 4; }
    else if code == SH_BCOLOR { p0 = X_BORDER_TOP_COLOR; n = 4; }
    else if code == SH_ALL { p0 = 0; n = NX; }
    for i in n {
        if code == SH_ALL && (i == X_DIRECTION || i == X_UNICODE_BIDI) { continue; }
        css_push(es, p0 + i, v, imp);
    }
}
// Which part of a transition or animation a token is, given how many times
// came before it.
fn css_motion_part(es: const Es&, anim: bool, t: VTok, times: i64, named: bool) -> i64 {
    if t.t == VT_DIM { if times == 0 && t.a >= 0.0 { return 1; } return 3; }
    if t.t == VT_FUNC {
        if !css_is_math(es, t.s) { return 2; }
        // Time calculations occupy the same slots as dimensions. A
        // number calculation can instead supply the iteration count.
        for i in t.lo..t.hi {
            if ascii_lower(es.units[i] as i64) != 's' || i == t.lo { continue; }
            var prev = i - 1;
            if prev > t.lo && ascii_lower(es.units[prev] as i64) == 'm' { prev -= 1; }
            if es.units[prev] >= '0' && es.units[prev] <= '9' {
                if times == 0 { return 1; }
                return 3;
            }
        }
        if anim { return 4; }
        if times == 0 { return 1; }
        return 3;
    }
    if t.t == VT_NUM { return 4; }
    if t.t == VT_IDENT {
        if str_eq_ascii(es, t.s, "ease") || str_eq_ascii(es, t.s, "linear") || str_eq_ascii(es, t.s, "ease-in") || str_eq_ascii(es, t.s, "ease-out") || str_eq_ascii(es, t.s, "ease-in-out") || str_eq_ascii(es, t.s, "step-start") || str_eq_ascii(es, t.s, "step-end") { return 2; }
        if !anim {
            if str_eq_ascii(es, t.s, "normal") || str_eq_ascii(es, t.s, "allow-discrete") { return 4; }
            return 0;
        }
        if str_eq_ascii(es, t.s, "auto") && times == 0 { return 1; }
        if str_eq_ascii(es, t.s, "infinite") { return 4; }
        if str_eq_ascii(es, t.s, "normal") || str_eq_ascii(es, t.s, "reverse") || str_eq_ascii(es, t.s, "alternate") || str_eq_ascii(es, t.s, "alternate-reverse") { return 5; }
        if str_eq_ascii(es, t.s, "forwards") || str_eq_ascii(es, t.s, "backwards") || str_eq_ascii(es, t.s, "both") || str_eq_ascii(es, t.s, "none") { return 6; }
        if str_eq_ascii(es, t.s, "running") || str_eq_ascii(es, t.s, "paused") { return 7; }
        let _n = named;
        return 0;
    }
    if t.t == VT_STR { return 0; }
    return -1;
}
const MOTION_PROPS: i64[8] = [X_ANIMATION_NAME, X_ANIMATION_DURATION, X_ANIMATION_TIMING_FUNCTION, X_ANIMATION_DELAY, X_ANIMATION_ITERATION_COUNT, X_ANIMATION_DIRECTION, X_ANIMATION_FILL_MODE, X_ANIMATION_PLAY_STATE];
fn css_motion_parts(es: Es&, anim: bool, m: i64, n: i64, imp: bool) {
    es.css_motion = true;
    var fields: i64 = 5;
    if anim { fields = 8; }
    for f in fields {
        let u0 = es.units.len;
        var i = m;
        while i < m + n {
            if i > m { units_ascii(es, ", "); }
            var times: i64 = 0;
            var used: i64 = 0;
            var found = false;
            while i < m + n && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ',') {
                let t = es.vt[i];
                var part = css_motion_part(es, anim, t, times, found);
                if part == 1 { times += 1; }
                // a keyword whose part is taken is the name
                if anim && t.t == VT_IDENT && part > 0 { if used / (1 << part) % 2 == 1 { part = 0; } else { used += 1 << part; } }
                if part == f && !found {
                    found = true;
                    if t.t == VT_STR || t.t == VT_FUNC { units_add(es, t.s); }
                    if t.t == VT_FUNC { es.units.push('('); }
                    if t.t != VT_STR { for k in t.lo..t.hi { es.units.push(es.units[k]); } }
                    if t.t == VT_FUNC { es.units.push(')'); }
                }
                i += 1;
            }
            if !found {
                if f == 0 { if anim { units_ascii(es, "none"); } else { units_ascii(es, "all"); } }
                else if anim && f == 1 { units_ascii(es, "auto"); }
                else if f == 1 || f == 3 { units_ascii(es, "0s"); }
                else if f == 2 { units_ascii(es, "ease"); }
                else if f == 4 && !anim { units_ascii(es, "normal"); }
                else if f == 4 { units_ascii(es, "1"); }
                else if f == 5 { units_ascii(es, "normal"); }
                else if f == 6 { units_ascii(es, "none"); }
                else { units_ascii(es, "running"); }
            }
            i += 1;
        }
        let s = str_from_tail(es, u0);
        var prop = MOTION_PROPS[f];
        if !anim {
            if f == 0 { prop = X_TRANSITION_PROPERTY; } else if f == 1 { prop = X_TRANSITION_DURATION; } else if f == 2 { prop = X_TRANSITION_TIMING_FUNCTION; } else if f == 3 { prop = X_TRANSITION_DELAY; } else { prop = X_TRANSITION_BEHAVIOR; }
        }
        if anim && f == 0 && str_eq_ascii(es, s, "none") { css_push(es, prop, cv_kw(W_NONE), imp); }
        else { css_push(es, prop, CVal { k: CV_STR, s: s as i32 }, imp); }
    }
}
// Which of n values of a four-sided property is side i's.
fn css_side(i: i64, n: i64) -> i64 {
    if i < n { return i; }
    if i == 3 && n > 1 { return 1; }
    return 0;
}
fn css_radii(es: Es&, prop: i64, h: i64, v: i64, imp: bool) {
    let a = css_value(es, es.vt[h], 'l'); let b = css_value(es, es.vt[v], 'l');
    if a.k == CV_NONE || b.k == CV_NONE || a.k == CV_KW || b.k == CV_KW || (a.k == CV_DIM && a.a < 0.0) || (b.k == CV_DIM && b.a < 0.0) { return; }
    let u0 = es.units.len;
    css_tok_text(es, es.vt[h]);
    es.units.push(' ');
    css_tok_text(es, es.vt[v]);
    let s = str_from_tail(es, u0);
    css_push(es, prop, CVal { k: CV_STR, s: s as i32 }, imp);
}
// The text of a function's token.
fn css_func_text(es: Es&, t: VTok) -> i64 {
    let u0 = es.units.len;
    units_add(es, t.s);
    es.units.push('(');
    for i in t.lo..t.hi { es.units.push(es.units[i]); }
    es.units.push(')');
    return str_from_tail(es, u0);
}
fn css_is_image(es: const Es&, t: VTok) -> bool {
    if t.t != VT_FUNC { return false; }
    let q = es.strs[t.s];
    if q.len > 9 && es.units[q.start + q.len - 8] as i64 == 'g' && es.units[q.start + q.len - 1] as i64 == 't' && es.units[q.start + q.len - 2] as i64 == 'n' { return true; }
    return str_eq_ascii(es, t.s, "url") || str_eq_ascii(es, t.s, "image-set") || str_eq_ascii(es, t.s, "-webkit-image-set") || str_eq_ascii(es, t.s, "image") || str_eq_ascii(es, t.s, "cross-fade") || str_eq_ascii(es, t.s, "element") || str_eq_ascii(es, t.s, "paint");
}
fn css_is_set(es: const Es&, t: VTok) -> bool {
    return t.t == VT_FUNC && (str_eq_ascii(es, t.s, "image-set") || str_eq_ascii(es, t.s, "-webkit-image-set"));
}
// A literal negative density invalidates the declaration. Calculations
// are clamped later, so their result cannot revive an earlier declaration.
fn css_valid_set(es: Es&, t: VTok) -> bool {
    let m = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    var ok = es.vt.len > m;
    for i in m..es.vt.len {
        let v = es.vt[i];
        if v.t == VT_DIM && (v.a < 0.0 || cq_resolution(es, v) == 0.0) { ok = false; break; }
    }
    es.vt.resize(m);
    return ok;
}
// Are n tokens a list of images?
fn css_images_ok(es: Es&, m: i64, n: i64) -> bool {
    if n % 2 == 0 { return false; }
    for i in n {
        let t = es.vt[m + i];
        if i % 2 == 1 { if t.t != VT_CHAR || t.s != ',' { return false; } continue; }
        if t.t == VT_IDENT { if n > 1 && t.s != W_NONE { return false; } continue; }
        if t.t != VT_FUNC { return false; }
        if css_is_set(es, t) && !css_valid_set(es, t) { return false; }
        let z = es.strs[t.s];
        if z.len < 15 || es.units[z.start + z.len - 1] as i64 != 't' || !units_at(es, t.s, z.len - 15, atom(es, "linear-gradient"), false) { continue; }
        let mark = es.vt.len;
        css_tokens(es, t.lo, t.hi);
        var bad = false;
        if es.vt.len > mark { let a = es.vt[mark]; bad = a.t == VT_DIM && a.s != U_DEG && a.s != U_RAD && a.s != U_TURN && a.s != U_GRAD; }
        es.vt.resize(mark);
        if bad { return false; }
    }
    return true;
}
// What a token of a background or mask is: 0 image, 1 position, 2 size, 3 repeat,
// 4 a box, 5 a clip, 6 attachment or composite, 7 mode, 8 colour, -1 nothing.
fn css_layer_part(es: Es&, mask: bool, t: VTok) -> i64 {
    if t.t == VT_IDENT {
        let s = t.s;
        if s == W_NONE { return 0; }
        if s == W_LEFT || s == W_RIGHT || s == W_TOP || s == W_BOTTOM || s == W_CENTER { return 1; }
        if str_eq_ascii(es, s, "repeat") || str_eq_ascii(es, s, "repeat-x") || str_eq_ascii(es, s, "repeat-y") || str_eq_ascii(es, s, "no-repeat") || str_eq_ascii(es, s, "space") || str_eq_ascii(es, s, "round") { return 3; }
        if str_eq_ascii(es, s, "border-box") || str_eq_ascii(es, s, "padding-box") || str_eq_ascii(es, s, "content-box") { return 4; }
        if mask {
            if str_eq_ascii(es, s, "fill-box") || str_eq_ascii(es, s, "stroke-box") || str_eq_ascii(es, s, "view-box") { return 4; }
            if str_eq_ascii(es, s, "no-clip") { return 5; }
            if str_eq_ascii(es, s, "add") || str_eq_ascii(es, s, "subtract") || str_eq_ascii(es, s, "intersect") || str_eq_ascii(es, s, "exclude") { return 6; }
            if str_eq_ascii(es, s, "alpha") || str_eq_ascii(es, s, "luminance") || str_eq_ascii(es, s, "match-source") { return 7; }
            return -1;
        }
        if str_eq_ascii(es, s, "text") || str_eq_ascii(es, s, "border-area") { return 5; }
        if str_eq_ascii(es, s, "scroll") || str_eq_ascii(es, s, "fixed") || str_eq_ascii(es, s, "local") { return 6; }
    }
    if css_is_set(es, t) && !css_valid_set(es, t) { return -1; }
    if css_is_image(es, t) { return 0; }
    if css_value(es, t, 'l').k == CV_DIM || (t.t == VT_FUNC && css_is_math(es, t.s)) { return 1; }
    if !mask && css_value(es, t, 'c').k != CV_NONE { return 8; }
    return -1;
}
// Do the n words from m on make a place in a box? Beside an edge and its offset
// there is another edge or `center`, on the other axis.
fn css_position_ok(es: Es&, m: i64, n: i64) -> bool {
    var kinds: i64[4] = [0; 4]; // 0 an offset, 1 left or right, 2 top or bottom, 3 center
    if n < 1 || n > 4 { return false; }
    for i in n {
        let t = es.vt[m + i];
        if t.t == VT_IDENT { kinds[i] = if t.s == W_CENTER { 3 } else if t.s == W_LEFT || t.s == W_RIGHT { 1 } else { 2 }; }
    }
    if n == 1 { return true; }
    if n == 2 { return kinds[0] == 3 || kinds[1] == 3 || (if kinds[0] == 0 { kinds[1] != 1 } else if kinds[1] == 0 { kinds[0] == 1 } else { kinds[0] != kinds[1] }); }
    var i: i64 = 0; var axes: i64 = 0;
    for _k in 2 {
        if i >= n || kinds[i] == 0 { return false; }
        let k = kinds[i];
        i += 1;
        if k == 3 { continue; }
        if (axes & k) != 0 { return false; }
        axes |= k;
        if i < n && kinds[i] == 0 { i += 1; }
    }
    return i == n;
}
// A list of them. Three words are only for a background.
fn css_positions_ok(es: Es&, id: i64, m: i64, n: i64) -> bool {
    if n == 1 && css_wide(es, es.vt[m]) { return true; }
    var from = m;
    for i in m..(m + n + 1) {
        let last = i == m + n;
        if last || es.vt[i].t == VT_CHAR && es.vt[i].s == ',' {
            if !css_position_ok(es, from, i - from) || i - from == 3 && id != X_BACKGROUND_POSITION { return false; }
            if !last && id == X_OBJECT_POSITION { return false; }
            from = i + 1;
            continue;
        }
        let t = es.vt[i];
        if t.t == VT_IDENT && t.s != W_LEFT && t.s != W_RIGHT && t.s != W_TOP && t.s != W_BOTTOM && t.s != W_CENTER {
            // Edges by the direction of the text aren't told apart here.
            for w in ["x-start", "x-end", "y-start", "y-end", "block-start", "block-end", "inline-start", "inline-end", "start", "end"] {
                if str_eq_ascii(es, t.s, w) { return true; }
            }
            return false;
        }
        if t.t == VT_CHAR || t.t == VT_NUM && t.a != 0.0 && !(es.doc_quirks && id == X_BACKGROUND_POSITION) { return false; }
    }
    return true;
}
// The background and mask shorthands.
const BG_PARTS: i64[7] = [X_BACKGROUND_IMAGE, X_BACKGROUND_POSITION, X_BACKGROUND_SIZE, X_BACKGROUND_REPEAT, X_BACKGROUND_ORIGIN, X_BACKGROUND_CLIP, X_BACKGROUND_ATTACHMENT];
const MASK_PARTS: i64[8] = [X_MASK_IMAGE, X_MASK_POSITION, X_MASK_SIZE, X_MASK_REPEAT, X_MASK_ORIGIN, X_MASK_CLIP, X_MASK_COMPOSITE, X_MASK_MODE];
fn css_layers(es: Es&, mask: bool, m: i64, n: i64, imp: bool) {
    let end = m + n;
    var col = CVal { k: CV_COLOR as u8, s: 0 };
    var got: i64[9] = [0; 9];
    var last: i64 = -1;
    var any = false;
    for i in m..end {
        let t = es.vt[i];
        if t.t == VT_CHAR && t.s == ',' {
            if got[8] > 0 || !any { return; }
            got = [0; 9];
            any = false;
            last = -1;
            continue;
        }
        any = true;
        if t.t == VT_CHAR && t.s == '/' { if last != 1 || got[2] > 0 { return; } last = 20; continue; }
        var p = css_layer_part(es, mask, t);
        if last == 20 || (last == 2 && got[2] == 1) {
            let size = p == 1 && t.t != VT_IDENT || t.t == VT_IDENT && (t.s == W_AUTO || (last == 20 && (str_eq_ascii(es, t.s, "cover") || str_eq_ascii(es, t.s, "contain"))));
            if size { p = 2; } else if last == 20 { return; }
        }
        if p < 0 { return; }
        if p == 1 && got[1] > 0 && last != 1 { return; }
        if p == 3 && got[3] > 0 && last != 3 { return; }
        if p == 8 { if got[8] > 0 { return; } col = css_value(es, t, 'c'); }
        if p == 0 && got[0] > 0 { return; }
        if p == 4 && got[4] > 0 { if got[5] > 0 { return; } p = 5; }
        got[p] += 1;
        if (p == 1 && got[1] > 4) || (p == 3 && got[3] > 2) || (p >= 4 && got[p] > 1) { return; }
        es.vt[i].part = p;
        last = p;
    }
    if !any { return; }
    var from = m;
    while from < end {
        if es.vt[from].t == VT_CHAR || es.vt[from].part != 1 { from += 1; continue; }
        var to = from;
        while to < end && es.vt[to].t != VT_CHAR && es.vt[to].part == 1 { to += 1; }
        if !css_position_ok(es, from, to - from) { return; }
        from = to;
    }
    var parts: i64 = 7;
    if mask { parts = 8; }
    for f in parts {
        let u0 = es.units.len;
        var i = m;
        var plain = true;
        while i < end {
            if i > m { units_ascii(es, ", "); }
            var found = false;
            var boxed: i64 = -1;
            while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ',') {
                let t = es.vt[i];
                if t.part == f { if found { es.units.push(' '); } css_tok_text(es, t); found = true; }
                if t.part == 4 { boxed = i; }
                i += 1;
            }
            if found { if !(f == 0 && es.units.len - u0 == 4) { plain = false; } }
            else if f == 0 { units_ascii(es, "none"); }
            else if f == 1 { units_ascii(es, "0% 0%"); }
            else if f == 2 { units_ascii(es, "auto"); }
            else if f == 3 { units_ascii(es, "repeat"); }
            else if f == 4 { if mask { units_ascii(es, "border-box"); } else { units_ascii(es, "padding-box"); } }
            else if f == 5 { if boxed >= 0 { css_tok_text(es, es.vt[boxed]); } else { units_ascii(es, "border-box"); } }
            else if f == 6 { if mask { units_ascii(es, "add"); } else { units_ascii(es, "scroll"); } }
            else { units_ascii(es, "match-source"); }
            i += 1;
        }
        let s = str_from_tail(es, u0);
        var prop: i64 = 0;
        if mask { prop = MASK_PARTS[f]; } else { prop = BG_PARTS[f]; }
        if f == 0 && plain && es.strs[s].len == 4 { css_push(es, prop, cv_kw(W_NONE), imp); }
        else { css_push(es, prop, CVal { k: CV_STR, s: s as i32 }, imp); }
    }
    if !mask { css_push(es, X_BACKGROUND_COLOR, col, imp); }
}
// border-image: source || slice [/ width [/ outset]] || repeat.
fn css_border_image(es: Es&, m: i64, n: i64, imp: bool) {
    var slash: i64 = 0;
    for i in m..m + n {
        let t = es.vt[i];
        var p: i64 = -1;
        if t.t == VT_CHAR { if t.s != '/' { return; } slash += 1; continue; }
        if css_is_image(es, t) || (t.t == VT_IDENT && t.s == W_NONE) { p = 0; }
        else if t.t == VT_IDENT && (str_eq_ascii(es, t.s, "stretch") || str_eq_ascii(es, t.s, "repeat") || str_eq_ascii(es, t.s, "round") || str_eq_ascii(es, t.s, "space")) { p = 4; }
        else if t.t == VT_NUM || t.t == VT_DIM || t.t == VT_FUNC || t.t == VT_IDENT { p = 1 + min(slash, 2); }
        if p < 0 { return; }
        es.vt[i].part = p;
    }
    for f in 5 {
        let u0 = es.units.len;
        for i in m..m + n { let t = es.vt[i]; if t.part == f { if es.units.len > u0 { es.units.push(' '); } css_tok_text(es, t); } }
        if es.units.len == u0 { if f == 0 { units_ascii(es, "none"); } else if f == 1 { units_ascii(es, "100%"); } else if f == 2 { units_ascii(es, "1"); } else if f == 3 { units_ascii(es, "0"); } else { units_ascii(es, "stretch"); } }
        let s = str_from_tail(es, u0);
        if f == 0 && es.strs[s].len == 4 { css_push(es, X_BORDER_IMAGE_SOURCE, cv_kw(W_NONE), imp); }
        else { css_push(es, X_BORDER_IMAGE_SOURCE + f, CVal { k: CV_STR, s: s as i32 }, imp); }
    }
}
fn css_shorthand(es: Es&, code: i64, m: i64, n: i64, lo: i64, hi: i64, imp: bool) {
    let t0 = es.vt[m];
    if n == 1 && css_wide(es, t0) { css_wide_all(es, code, cv_kw(t0.s), imp); return; }
    if code == SH_FONT_SYNTHESIS {
        var choices: i64[4] = [W_NONE, W_NONE, W_NONE, W_NONE];
        if n != 1 || t0.t != VT_IDENT || t0.s != W_NONE {
            for i in n {
                let v = es.vt[m + i];
                if v.t != VT_IDENT { return; }
                var k: i64 = -1;
                var value: i64 = W_AUTO;
                if str_eq_ascii(es, v.s, "weight") { k = 0; }
                else if str_eq_ascii(es, v.s, "style") { k = 1; }
                else if str_eq_ascii(es, v.s, "oblique-only") { k = 1; value = v.s; }
                else if str_eq_ascii(es, v.s, "small-caps") { k = 2; }
                else if str_eq_ascii(es, v.s, "position") { k = 3; }
                if k < 0 || choices[k] != W_NONE { return; }
                choices[k] = value;
            }
        }
        for i in 4 { css_push(es, X_FONT_SYNTHESIS_WEIGHT + i, cv_kw(choices[i]), imp); }
        return;
    }
    if code == SH_LINE_CLAMP || code == SH_WEBKIT_CLAMP {
        let off = n == 1 && t0.t == VT_IDENT && t0.s == W_NONE;
        let legacy = code == SH_WEBKIT_CLAMP;
        if legacy && !off && (n != 1 || t0.t != VT_NUM) { return; }
        var count = cv_kw(W_AUTO);
        var dots = cv_kw(if off { atom(es, "no-ellipsis") } else { W_ELLIPSIS });
        var cont = if off { W_NORMAL } else if legacy { atom(es, "-webkit-legacy") } else { W_COLLAPSE };
        var marker = false;
        var auto = false;
        if !off {
            for j in m..m + n {
                let t = es.vt[j];
                if t.t == VT_NUM && t.a >= 1.0 && floor(t.a) == t.a && count.k != CV_NUM {
                    count = CVal { k: CV_NUM, a: t.a };
                } else if t.t == VT_IDENT && t.s == W_AUTO && !auto { auto = true; }
                else if !marker && (t.t == VT_STR || t.t == VT_IDENT && (t.s == W_ELLIPSIS || str_eq_ascii(es, t.s, "no-ellipsis"))) {
                    dots = if t.t == VT_STR { CVal { k: CV_STR, s: css_text(es, t.lo, t.hi) as i32 } } else { cv_kw(t.s) };
                    marker = true;
                } else if t.t == VT_IDENT && j > m && j + 1 == m + n && str_eq_ascii(es, t.s, "-webkit-legacy") { cont = t.s as i64; }
                else { return; }
            }
        }
        if auto && count.k == CV_NUM { count.b = 1.0; }
        css_push(es, X_MAX_LINES, count, imp);
        css_push(es, X_BLOCK_ELLIPSIS, dots, imp);
        css_push(es, X_CONTINUE, cv_kw(cont), imp);
        return;
    }
    if code == SH_TEXT_WRAP {
        var mode: i64 = -1;
        var style: i64 = -1;
        for i in m..(m + n) {
            let t = es.vt[i];
            if t.t != VT_IDENT || css_wide(es, t) { return; }
            if mode < 0 && css_space_word(es, t) == 1 { mode = t.s; }
            else if style < 0 && css_takes(es, X_WRAP_STYLE, cv_kw(t.s)) { style = t.s; }
            else { return; }
        }
        css_push(es, X_WRAP, cv_kw(if mode < 0 { atom(es, "wrap") } else { mode }), imp);
        css_push(es, X_WRAP_STYLE, cv_kw(if style < 0 { W_AUTO } else { style }), imp);
        return;
    }
    if code == SH_WRAP || code == SH_COLLAPSE {
        let k = css_space_word(es, t0);
        if k == 1 && code == SH_WRAP && n == 1 { css_push(es, X_WRAP, cv_kw(t0.s), imp); }
        if k == 2 && code == SH_COLLAPSE && n == 1 { css_push(es, X_COLLAPSE, cv_kw(t0.s), imp); }
        return;
    }
    if code == SH_COLUMNS {
        var slash: i64 = -1;
        for i in m..(m + n) {
            if es.vt[i].t == VT_CHAR && es.vt[i].s == '/' {
                if slash >= 0 { return; }
                slash = i;
            }
        }
        let end_left = if slash >= 0 { slash } else { m + n };
        let ln = end_left - m;
        if ln < 1 || ln > 2 { return; }
        var cnt = cv_kw(W_AUTO);
        var w_str = W_AUTO;
        var h_str = W_AUTO;
        var has_cnt = false;
        var has_w = false;
        var autos: i64 = 0;
        for i in m..end_left {
            let t = es.vt[i];
            if t.t == VT_IDENT && t.s == W_AUTO { autos += 1; continue; }
            if t.t == VT_NUM && t.a >= 1.0 && t.a == floor(t.a) && !has_cnt {
                cnt = CVal { k: CV_NUM, a: t.a }; has_cnt = true; continue;
            }
            if t.t == VT_FUNC && css_is_math(es, t.s) {
                let d = cq_dimension(es, t);
                if d == CQ_NUMBER && !has_cnt { cnt = css_value(es, t, 'n'); has_cnt = true; continue; }
                if d == CQ_LENGTH && !has_w { w_str = css_tok_str(es, t); has_w = true; continue; }
                return;
            }
            if ((t.t == VT_DIM && css_len_unit(t.s) && t.a >= 0.0) || (t.t == VT_NUM && t.a == 0.0)) && !has_w {
                w_str = css_tok_str(es, t); has_w = true; continue;
            }
            return;
        }
        if (if has_cnt { 1 } else { 0 }) + (if has_w { 1 } else { 0 }) + autos != ln { return; }
        if slash >= 0 {
            let rn = (m + n) - (slash + 1);
            if rn != 1 { return; }
            let ht = es.vt[slash + 1];
            if ht.t == VT_IDENT && ht.s == W_AUTO { h_str = W_AUTO; }
            else if ht.t == VT_FUNC && css_is_math(es, ht.s) && cq_dimension(es, ht) == CQ_LENGTH { h_str = css_tok_str(es, ht); }
            else if (ht.t == VT_DIM && css_len_unit(ht.s) && ht.a >= 0.0) || (ht.t == VT_NUM && ht.a == 0.0) { h_str = css_tok_str(es, ht); }
            else { return; }
        }
        css_push(es, X_COLUMN_COUNT, cnt, imp);
        es.decls.push(CssDecl { prop: -4, name: atom(es, "column-width") as i32, v: CVal { k: CV_STR, s: w_str as i32 }, imp: imp });
        es.decls.push(CssDecl { prop: -4, name: atom(es, "column-height") as i32, v: CVal { k: CV_STR, s: h_str as i32 }, imp: imp });
        es.decls.push(CssDecl { prop: -4, name: atom(es, "column-wrap") as i32, v: CVal { k: CV_STR, s: W_AUTO as i32 }, imp: imp });
        return;
    }
    if code == SH_TRANSITION { css_motion_parts(es, false, m, n, imp); return; }
    if code == SH_ANIMATION { css_motion_parts(es, true, m, n, imp); return; }
    if code == SH_SCROLL_MARGIN { css_four(es, X_SCROLL_MARGIN_TOP, X_SCROLL_MARGIN_RIGHT, X_SCROLL_MARGIN_BOTTOM, X_SCROLL_MARGIN_LEFT, 'l', m, n, imp); return; }
    if code == SH_SCROLL_BLOCK { css_two(es, X_SCROLL_MARGIN_TOP, X_SCROLL_MARGIN_BOTTOM, 'l', m, n, imp); return; }
    if code == SH_SCROLL_INLINE { css_two(es, X_SCROLL_MARGIN_LEFT, X_SCROLL_MARGIN_RIGHT, 'l', m, n, imp); return; }
    if code == SH_MARGIN { css_four(es, X_MARGIN_TOP, X_MARGIN_RIGHT, X_MARGIN_BOTTOM, X_MARGIN_LEFT, 'l', m, n, imp); return; }
    if code == SH_PADDING { css_four(es, X_PADDING_TOP, X_PADDING_RIGHT, X_PADDING_BOTTOM, X_PADDING_LEFT, 'l', m, n, imp); return; }
    if code == SH_INSET { css_four(es, X_TOP, X_RIGHT, X_BOTTOM, X_LEFT, 'l', m, n, imp); return; }
    if code == SH_BWIDTH { css_four(es, X_BORDER_TOP_WIDTH, X_BORDER_RIGHT_WIDTH, X_BORDER_BOTTOM_WIDTH, X_BORDER_LEFT_WIDTH, 'w', m, n, imp); return; }
    if code == SH_BSTYLE { css_four(es, X_BORDER_TOP_STYLE, X_BORDER_RIGHT_STYLE, X_BORDER_BOTTOM_STYLE, X_BORDER_LEFT_STYLE, 'k', m, n, imp); return; }
    if code == SH_BCOLOR { css_four(es, X_BORDER_TOP_COLOR, X_BORDER_RIGHT_COLOR, X_BORDER_BOTTOM_COLOR, X_BORDER_LEFT_COLOR, 'c', m, n, imp); return; }
    if code == SH_RADIUS {
        var k: i64 = 0;
        while k < n && !(es.vt[m + k].t == VT_CHAR && es.vt[m + k].s == '/') { k += 1; }
        if k < n {
            let hn = k; let vn = n - k - 1;
            if hn < 1 || vn < 1 || hn > 4 || vn > 4 { return; }
            for i in m..m + n { if i != m + k { let v = css_value(es, es.vt[i], 'l'); if v.k == CV_NONE || v.k == CV_KW || (v.k == CV_DIM && v.a < 0.0) { return; } } }
            for i in 4 { css_radii(es, X_BORDER_TOP_LEFT_RADIUS + i, m + css_side(i, hn), m + k + 1 + css_side(i, vn), imp); }
            return;
        }
        css_four(es, X_BORDER_TOP_LEFT_RADIUS, X_BORDER_TOP_RIGHT_RADIUS, X_BORDER_BOTTOM_RIGHT_RADIUS, X_BORDER_BOTTOM_LEFT_RADIUS, 'l', m, k, imp);
        return;
    }
    if code == SH_MASK { css_layers(es, true, m, n, imp); return; }
    if code == SH_BIMAGE { css_border_image(es, m, n, imp); return; }
    if code >= SH_CORNERS && code < SH_CORNERS + 4 {
        if n > 2 { return; }
        for i in 2 {
            let s = css_tok_str(es, es.vt[m + min(i, n - 1)]);
            css_push(es, corner_of(code, i), CVal { k: CV_STR, s: s as i32 }, imp);
        }
        return;
    }
    if code == SH_CORNER {
        if n > 4 { return; }
        for i in 4 {
            let u0 = es.units.len;
            css_tok_text(es, es.vt[m + css_side(i, n)]);
            let s = str_from_tail(es, u0);
            css_push(es, X_CORNER_TOP_LEFT_SHAPE + i, CVal { k: CV_STR, s: s as i32 }, imp);
        }
        return;
    }
    if code == SH_MINLINE { css_two(es, X_MARGIN_LEFT, X_MARGIN_RIGHT, 'l', m, n, imp); return; }
    if code == SH_MBLOCK { css_two(es, X_MARGIN_TOP, X_MARGIN_BOTTOM, 'l', m, n, imp); return; }
    if code == SH_PINLINE { css_two(es, X_PADDING_LEFT, X_PADDING_RIGHT, 'l', m, n, imp); return; }
    if code == SH_PBLOCK { css_two(es, X_PADDING_TOP, X_PADDING_BOTTOM, 'l', m, n, imp); return; }
    if code >= SH_PAIRS && code < SH_PAIRS + 6 {
        let k = (code - SH_PAIRS) / 2;
        var ty: u8 = 'w';
        if k == 1 { ty = 'k'; } else if k == 2 { ty = 'c'; }
        let g = FLOW_GROUPS[3 + k];
        if (code - SH_PAIRS) % 2 == 0 { css_two(es, g, g + 2, ty, m, n, imp); } else { css_two(es, g + 3, g + 1, ty, m, n, imp); }
        return;
    }
    if code == SH_IINLINE { css_two(es, X_LEFT, X_RIGHT, 'l', m, n, imp); return; }
    if code == SH_IBLOCK { css_two(es, X_TOP, X_BOTTOM, 'l', m, n, imp); return; }
    if code == SH_GAP { if gap_ok(es, es.vt[m]) && (n == 1 || gap_ok(es, es.vt[m + 1])) { css_two(es, X_ROW_GAP, X_COLUMN_GAP, 'l', m, n, imp); } return; }
    if code == SH_OVERFLOW { css_two(es, X_OVERFLOW_X, X_OVERFLOW_Y, 'k', m, n, imp); return; }
    if code == SH_PITEMS { css_place(es, X_ALIGN_ITEMS, X_JUSTIFY_ITEMS, m, n, imp); return; }
    if code == SH_PCONTENT { css_place(es, X_ALIGN_CONTENT, X_JUSTIFY_CONTENT, m, n, imp); return; }
    if code == SH_PSELF { css_place(es, X_ALIGN_SELF, X_JUSTIFY_SELF, m, n, imp); return; }
    if code == SH_BORDER || code == SH_BINLINE || code == SH_BBLOCK {
        for i in 4 {
            if code == SH_BINLINE && i % 2 == 0 { continue; }
            if code == SH_BBLOCK && i % 2 == 1 { continue; }
            css_line(es, X_BORDER_TOP_WIDTH + i, X_BORDER_TOP_STYLE + i, X_BORDER_TOP_COLOR + i, m, n, imp);
        }
        return;
    }
    if code >= SH_BTOP && code <= SH_BLEFT { let i = code - SH_BTOP; css_line(es, X_BORDER_TOP_WIDTH + i, X_BORDER_TOP_STYLE + i, X_BORDER_TOP_COLOR + i, m, n, imp); return; }
    if code == SH_OUTLINE { css_line(es, X_OUTLINE_WIDTH, X_OUTLINE_STYLE, X_OUTLINE_COLOR, m, n, imp); return; }
    if code == SH_BACKGROUND { css_layers(es, false, m, n, imp); return; }
    if code == SH_FONT { css_font(es, m, n, hi, imp); return; }
    if code == SH_FLEX {
        if n == 1 && t0.t == VT_IDENT {
            var g = 0.0; var s = 0.0;
            if t0.s == W_AUTO { g = 1.0; s = 1.0; }
            css_push(es, X_FLEX_GROW, CVal { k: CV_NUM, a: g }, imp);
            css_push(es, X_FLEX_SHRINK, CVal { k: CV_NUM, a: s }, imp);
            css_push(es, X_FLEX_BASIS, cv_kw(W_AUTO), imp);
            return;
        }
        var g = 1.0; var s = 1.0; var nums: i64 = 0;
        var basis = CVal { k: CV_DIM, a: 0.0, s: U_PCT as i32 };
        var based = false;
        var gv = CVal {};
        var sv2 = CVal {};
        var last: i64 = -2;
        if n > 3 { return; }
        for i in m..(m + n) {
            let t = es.vt[i];
            if t.t == VT_FUNC && nums < 2 && (nums == 0 || last == i - 1) {
                let q = css_value(es, t, 'n');
                if q.k == CV_NUM || q.k == CV_CALC && !css_calc_units(es, q.s) { if nums == 0 { gv = q; } else { sv2 = q; } nums += 1; last = i; continue; }
            }
            if t.t == VT_NUM && nums < 2 && (nums == 0 || last == i - 1) { if nums == 0 { g = t.a; } else { s = t.a; } nums += 1; last = i; if t.a < 0.0 { return; } }
            else {
                if based { return; }
                based = true;
                basis = css_value(es, t, 'l');
                if t.t == VT_NUM { if t.a != 0.0 || nums < 2 { return; } basis = CVal { k: CV_DIM, a: 0.0, s: U_PX as i32 }; }
                if !css_takes(es, X_FLEX_BASIS, basis) || basis.k == CV_DIM && basis.a < 0.0 { return; }
            }
        }
        if gv.k == CV_NONE { gv = CVal { k: CV_NUM, a: g }; }
        if sv2.k == CV_NONE { sv2 = CVal { k: CV_NUM, a: s }; }
        css_push(es, X_FLEX_GROW, gv, imp);
        css_push(es, X_FLEX_SHRINK, sv2, imp);
        css_push(es, X_FLEX_BASIS, basis, imp);
        return;
    }
    if code == SH_FLOW {
        for i in m..(m + n) {
            let t = es.vt[i];
            var pair: i64 = -1;
            if i + 1 < m + n { pair = flex_balance(t, es.vt[i + 1]); }
            if pair < 0 && i > m { if flex_balance(es.vt[i - 1], t) >= 0 { continue; } }
            if pair >= 0 { css_push(es, X_FLEX_WRAP, cv_kw(pair), imp); continue; }
            if t.s == W_ROW || t.s == W_COLUMN || t.s == W_ROW_REVERSE || t.s == W_COLUMN_REVERSE { css_push(es, X_FLEX_DIRECTION, cv_kw(t.s), imp); }
            else { css_push(es, X_FLEX_WRAP, cv_kw(t.s), imp); }
        }
        return;
    }
    if code == SH_LIST {
        var side = cv_kw(W_OUTSIDE);
        var pic = cv_kw(W_NONE);
        var kind = cv_kw(atom(es, "disc"));
        for i in m..(m + n) {
            let t = es.vt[i];
            if t.t == VT_STR || t.t == VT_FUNC && str_eq_ascii(es, t.s, "symbols") { kind = CVal { k: CV_STR, s: css_text(es, t.lo, t.hi) as i32 }; }
            else if t.t == VT_FUNC && css_is_image(es, t) { pic = CVal { k: CV_STR, s: css_func_text(es, t) as i32 }; }
            if t.t != VT_IDENT { continue; }
            if t.s == W_INSIDE || t.s == W_OUTSIDE { side = cv_kw(t.s); }
            else { let a = cnt_style_name(es, t); kind = cv_kw(a); }
        }
        css_push(es, X_LIST_STYLE_POSITION, side, imp);
        css_push(es, X_LIST_STYLE_TYPE, kind, imp);
        css_push(es, X_LIST_STYLE_IMAGE, pic, imp);
        return;
    }
    if code == SH_DECO {
        var line: i64 = 0;
        var style = cv_kw(W_SOLID);
        var thick = cv_kw(W_AUTO);
        var color = cv_kw(W_CURRENTCOLOR);
        for i in m..(m + n) {
            let t = es.vt[i];
            let l = css_deco_line(es, t);
            if l >= 0 { line |= l; }
            else if t.t == VT_IDENT && (t.s == W_SOLID || t.s == W_DOUBLE || t.s == W_DOTTED || t.s == W_DASHED || str_eq_ascii(es, t.s, "wavy")) { style = cv_kw(t.s); }
            else if t.t == VT_IDENT && (t.s == W_AUTO || str_eq_ascii(es, t.s, "from-font")) { thick = cv_kw(t.s); }
            else if t.t == VT_DIM || t.t == VT_NUM || t.t == VT_FUNC && css_is_math(es, t.s) { thick = css_value(es, t, 'l'); if thick.k == CV_NONE { return; } }
            else { color = css_value(es, t, 'c'); if color.k == CV_NONE { return; } }
        }
        css_push(es, X_TEXT_DECORATION_LINE, css_deco(line), imp);
        css_push(es, X_TEXT_DECORATION_STYLE, style, imp);
        css_push(es, X_TEXT_DECORATION_THICKNESS, thick, imp);
        css_push(es, X_TEXT_DECORATION_COLOR, color, imp);
        return;
    }
    if code == SH_GCOL || code == SH_GROW || code == SH_GAREA {
        // a / b [/ c / d]
        var part: i64 = 0;
        var st = lo;
        var i = lo;
        var got: i64 = 0;
        // an omitted line repeats a name, and is auto otherwise
        var rest = cv_kw(W_AUTO);
        var over = rest; // of the columns
        loop {
            if i >= hi || es.units[i] as i64 == '/' {
                var a = st;
                var b = i;
                while a < b && is_css_space(es.units[a] as i64) { a += 1; }
                while b > a && is_css_space(es.units[b - 1] as i64) { b -= 1; }
                let v = CVal { k: CV_STR, s: css_text(es, a, b) as i32 };
                var p: i64 = -1;
                if code == SH_GCOL { if part == 0 { p = X_GRID_COLUMN_START; } else if part == 1 { p = X_GRID_COLUMN_END; } }
                else if code == SH_GROW { if part == 0 { p = X_GRID_ROW_START; } else if part == 1 { p = X_GRID_ROW_END; } }
                else if part == 0 { p = X_GRID_ROW_START; }
                else if part == 1 { p = X_GRID_COLUMN_START; }
                else if part == 2 { p = X_GRID_ROW_END; }
                else if part == 3 { p = X_GRID_COLUMN_END; }
                css_push(es, p, v, imp);
                if part < 2 && line_name(es, v.s) { if part == 0 { rest = v; over = v; } else { over = v; } }
                else if part == 1 { over = cv_kw(W_AUTO); }
                got = part;
                part += 1;
                st = i + 1;
            }
            if i >= hi { break; }
            i += 1;
        }
        if code == SH_GCOL && got == 0 { css_push(es, X_GRID_COLUMN_END, rest, imp); }
        if code == SH_GROW && got == 0 { css_push(es, X_GRID_ROW_END, rest, imp); }
        if code == SH_GAREA {
            if got < 1 { css_push(es, X_GRID_COLUMN_START, rest, imp); }
            if got < 2 { css_push(es, X_GRID_ROW_END, rest, imp); }
            if got < 3 { css_push(es, X_GRID_COLUMN_END, over, imp); }
        }
        return;
    }
    if code == 51 {
        // container: name [/ kind_]
        var cut = hi;
        for i in lo..hi { if es.units[i] as i64 == '/' { cut = i; break; } }
        var kind_ = cv_kw(W_NORMAL);
        if cut < hi {
            if m + n - 1 < m || es.vt[m + n - 1].t != VT_IDENT { return; }
            kind_ = cv_kw(es.vt[m + n - 1].s);
        }
        if cut < hi {
            var at = m + n;
            while at > m && es.vt[at - 1].t == VT_IDENT { at -= 1; }
            if m + n - at > 1 { kind_ = container_kinds(es, at, m + n); if kind_.k == 0 { return; } }
        }
        let name = css_text(es, lo, cut);
        css_push(es, X_CONTAINER_NAME, CVal { k: CV_STR, s: str_trim(es, name, true, true) as i32 }, imp);
        css_push(es, X_CONTAINER_TYPE, kind_, imp);
        return;
    }
    if code == SH_GTEMPLATE || code == SH_GRID { css_grid(es, code == SH_GRID, m, n, lo, hi, imp); }
}
// Is text that is a grid line nothing but a name?
fn line_name(es: const Es&, s: i64) -> bool {
    let a = es.strs[s].start;
    let b = a + es.strs[s].len;
    if a >= b { return false; }
    for i in a..b { if is_css_space(es.units[i] as i64) || es.units[i] as i64 == '(' { return false; } }
    let c = es.units[a] as i64;
    if c >= '0' && c <= '9' || c == '+' { return false; }
    if (c == '-' || c == '.') && a + 1 < b { let d = es.units[a + 1] as i64; if d >= '0' && d <= '9' || d == '.' { return false; } }
    return !str_eq_ascii(es, s, "auto") && !str_eq_ascii(es, s, "span");
}
// grid and grid-template.
fn css_grid(es: Es&, all: bool, m: i64, n: i64, lo: i64, hi: i64, imp: bool) {
    // the slash, outside of functions
    var cut: i64 = -1;
    for i in m..m + n { let t = es.vt[i]; if t.t == VT_CHAR && t.s == '/' { cut = i; } }
    let none = cv_kw(W_NONE);
    var rows = none;
    var cols = none;
    var areas = none;
    var flow = cv_kw(W_ROW);
    var arows = cv_kw(W_AUTO);
    var acols = cv_kw(W_AUTO);
    var end = m + n;
    var rend = hi;
    if cut >= 0 { end = cut; rend = es.vt[cut].lo; }
    var strs = false;
    for i in m..end { if es.vt[i].t == VT_STR { strs = true; } }
    let a = css_flow(es, m, end);
    var b: i64 = -1;
    if cut >= 0 { b = css_flow(es, cut + 1, m + n); }
    if all && a >= 0 {
        // auto-flow [dense] rows / columns
        if a / 2 % 2 == 1 { flow = CVal { k: CV_STR, s: css_ascii(es, "row dense") as i32 }; }
        arows = css_tracks(es, a / 4, end, rend);
        if cut >= 0 { cols = css_tracks(es, cut + 1, m + n, hi); }
    } else if strs {
        // rows of areas, with their sizes and lines
        let u0 = es.units.len;
        for i in m..end { let t = es.vt[i]; if t.t == VT_STR { if es.units.len > u0 { es.units.push(32); } for k in t.lo..t.hi { es.units.push(es.units[k]); } } }
        areas = CVal { k: CV_STR, s: str_from_tail(es, u0) as i32 };
        let v0 = es.units.len;
        var open = false;      // an area row without a size yet
        var inside = false;
        for i in m..end {
            let t = es.vt[i];
            if t.t == VT_STR { if open { units_ascii(es, " auto "); } open = true; continue; }
            if t.t == VT_CHAR && t.s == '[' { if open && !css_sized_next(es, i, end) { units_ascii(es, " auto "); open = false; } inside = true; }
            else if t.t == VT_CHAR && t.s == ']' { inside = false; }
            else if !inside { open = false; }
            es.units.push(32);
            css_tok_text(es, t);
        }
        if open { units_ascii(es, " auto"); }
        rows = CVal { k: CV_STR, s: str_from_tail(es, v0) as i32 };
        if cut >= 0 { cols = css_tracks(es, cut + 1, m + n, hi); }
    } else if cut >= 0 {
        rows = css_tracks(es, m, end, rend);
        if all && b >= 0 {
            // rows / auto-flow [dense] columns
            if b / 2 % 2 == 1 { flow = CVal { k: CV_STR, s: css_ascii(es, "column dense") as i32 }; } else { flow = cv_kw(W_COLUMN); }
            acols = css_tracks(es, b / 4, m + n, hi);
        } else { cols = css_tracks(es, cut + 1, m + n, hi); }
    } else if !(n == 1 && es.vt[m].t == VT_IDENT && es.vt[m].s == W_NONE) { return; }
    let _l = lo;
    css_push(es, X_GRID_TEMPLATE_ROWS, rows, imp);
    css_push(es, X_GRID_TEMPLATE_COLUMNS, cols, imp);
    css_push(es, X_GRID_TEMPLATE_AREAS, areas, imp);
    if all {
        css_push(es, X_GRID_AUTO_FLOW, flow, imp);
        css_push(es, X_GRID_AUTO_ROWS, arows, imp);
        css_push(es, X_GRID_AUTO_COLUMNS, acols, imp);
    }
}
fn css_ascii(es: Es&, t: const u8[:]) -> i64 { let u0 = es.units.len; units_ascii(es, t); return str_from_tail(es, u0); }
fn css_tok_text(es: Es&, t: VTok) {
    if t.t == VT_FUNC { units_add(es, t.s); es.units.push('('); }
    for k in t.lo..t.hi { es.units.push(es.units[k]); }
    if t.t == VT_FUNC { es.units.push(')'); }
}
// Is there a track size after the names at i, before the next row of areas?
fn css_tok_str(es: Es&, t: VTok) -> i64 { let u0 = es.units.len; css_tok_text(es, t); return str_from_tail(es, u0); }
// The corners of a side: the first is the upper, or the left.
fn corner_of(code: i64, i: i64) -> i64 {
    let tl = X_CORNER_TOP_LEFT_SHAPE;
    let k = code - SH_CORNERS;
    if k == 0 { return tl + i; }
    if k == 1 { return tl + 1 + i; }
    if k == 2 { return tl + 3 - i; }
    return tl + i * 3;
}
fn css_sized_next(es: const Es&, i0: i64, end: i64) -> bool {
    var i = i0;
    while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ']') { i += 1; }
    return i + 1 < end && es.vt[i + 1].t != VT_STR && es.vt[i + 1].t != VT_CHAR;
}
// Tokens i..j, up to `hi` in the text, as a track list.
fn css_tracks(es: Es&, i: i64, j: i64, hi: i64) -> CVal {
    if i >= j { return cv_kw(W_AUTO); }
    let t = es.vt[i];
    if j == i + 1 && t.t == VT_IDENT { return cv_kw(t.s); }
    let u0 = es.units.len;
    let _h = hi;
    for k in i..j { if k > i { es.units.push(32); } css_tok_text(es, es.vt[k]); }
    return CVal { k: CV_STR, s: str_from_tail(es, u0) as i32 };
}
// `auto-flow [dense]` at the start of tokens i..j: 4 times the token after it
// plus 2 for dense; -1 when there is none.
fn css_flow(es: const Es&, i0: i64, j: i64) -> i64 {
    var i = i0;
    var flow = false;
    var dense: i64 = 0;
    while i < j && es.vt[i].t == VT_IDENT {
        if str_eq_ascii(es, es.vt[i].s, "auto-flow") { flow = true; }
        else if es.vt[i].s == W_DENSE { dense = 2; }
        else { break; }
        i += 1;
    }
    if !flow { return -1; }
    return i * 4 + dense;
}
fn str_starts_rgb(es: const Es&, s: i64) -> bool {
    return str_eq_ascii(es, s, "rgb") || str_eq_ascii(es, s, "rgba") || str_eq_ascii(es, s, "hsl") || str_eq_ascii(es, s, "hsla") || str_eq_ascii(es, s, "oklch") || str_eq_ascii(es, s, "oklab");
}
fn css_generic(es: const Es&, w: i64) -> bool { return str_eq_ascii(es, w, "serif") || str_eq_ascii(es, w, "sans-serif") || str_eq_ascii(es, w, "monospace") || str_eq_ascii(es, w, "cursive") || str_eq_ascii(es, w, "fantasy") || str_eq_ascii(es, w, "system-ui") || str_eq_ascii(es, w, "math") || str_eq_ascii(es, w, "ui-serif") || str_eq_ascii(es, w, "ui-sans-serif") || str_eq_ascii(es, w, "ui-monospace") || str_eq_ascii(es, w, "ui-rounded"); }
fn css_font_size(es: const Es&, w: i64) -> bool { return w == W_XX_SMALL || w == W_X_SMALL || w == W_SMALL || w == W_MEDIUM || w == W_LARGE || w == W_X_LARGE || w == W_XX_LARGE || w == W_SMALLER || w == W_LARGER || str_eq_ascii(es, w, "xxx-large"); }
// The font style that slants by an angle.
fn css_oblique(es: Es&, t: VTok) -> CVal {
    if t.t == VT_DIM { let a = css_degrees(t); if a < -90.001 || a > 90.001 { return CVal {}; } }
    let u0 = es.units.len;
    units_ascii(es, "oblique ");
    css_tok_text(es, t);
    return CVal { k: CV_STR, s: str_from_tail(es, u0) as i32 };
}
fn css_font(es: Es&, m: i64, n: i64, hi: i64, imp: bool) {
    var i = m;
    let end = m + n;
    var style = cv_kw(W_NORMAL);
    var weight = CVal { k: CV_NUM, a: 400.0 };
    loop {
        if i >= end { return; }
        let t = es.vt[i];
        if t.t == VT_FUNC && i + 1 < end {
            // a weight, when the size is yet to come
            let q = es.vt[i + 1];
            if q.t == VT_DIM || q.t == VT_FUNC || q.t == VT_IDENT && (q.s == W_ITALIC || q.s == W_OBLIQUE || css_font_size(es, q.s)) {
                weight = css_value(es, t, es.css_types[X_FONT_WEIGHT]);
                i += 1;
                continue;
            }
        }
        if t.t == VT_DIM || t.t == VT_FUNC || t.t == VT_NUM && t.a == 0.0 && i + 1 < end { break; }
        if t.t == VT_IDENT && css_font_size(es, t.s) { break; }
        if t.t == VT_IDENT {
            if t.s == W_ITALIC || t.s == W_OBLIQUE {
                style = cv_kw(t.s);
                if t.s == W_OBLIQUE && i + 2 < end && es.vt[i + 1].t == VT_DIM && css_angle(es.vt[i + 1].s) {
                    style = css_oblique(es, es.vt[i + 1]);
                    if style.k == 0 { return; }
                    i += 1;
                }
            }
            else if t.s == W_BOLD { weight = CVal { k: CV_NUM, a: 700.0 }; }
            else if t.s == W_BOLDER || t.s == W_LIGHTER { weight = cv_kw(t.s); }
        } else if t.t == VT_NUM { if t.a < 1.0 || t.a > 1000.0 { return; } weight = CVal { k: CV_NUM, a: t.a }; }
        i += 1;
    }
    let size = css_value(es, es.vt[i], 'l');
    if size.k == CV_NONE { return; }
    i += 1;
    var lh = cv_kw(W_NORMAL);
    if i + 1 < end && es.vt[i].t == VT_CHAR && es.vt[i].s == '/' { lh = css_value(es, es.vt[i + 1], 'h'); i += 2; }
    if i >= end { return; }
    let fam = css_text(es, es.vt[i].lo, hi);
    css_push(es, X_FONT_STYLE, style, imp);
    css_push(es, X_FONT_WEIGHT, weight, imp);
    css_push(es, X_FONT_SIZE, size, imp);
    css_push(es, X_LINE_HEIGHT, lh, imp);
    css_push(es, X_FONT_FAMILY, CVal { k: CV_STR, s: fam as i32 }, imp);
}

// ------------------------------------------------------------ style sheets
// Position after the block or statement starting at p: skips strings,
// comments and nested brackets. Stops at a top-level `stop` or at hi.
// Stop-character lookup table for css_scan: marks \, ", ', /, (, ), [, ], {, }, ;, ,, :, !, |.
const CSS_SCAN_STOP: u8[128] = [
    0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0,
    0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0,
    0,1,1,0,0,0,0,1, 1,1,0,0,1,0,0,1,
    0,0,0,0,0,0,0,0, 0,0,1,1,0,0,0,0,
    0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0,
    0,0,0,0,0,0,0,0, 0,0,0,1,1,1,0,0,
    0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0,
    0,0,0,0,0,0,0,0, 0,0,0,1,1,1,0,0,
];
fn css_scan(es: const Es&, p: i64, hi: i64, s1: i64, s2: i64, s3: i64) -> i64 {
    var i = p;
    var depth: i64 = 0;
    let fast = (s1 < 0 || (s1 < 128 && CSS_SCAN_STOP[s1] != 0)) &&
               (s2 < 0 || (s2 < 128 && CSS_SCAN_STOP[s2] != 0)) &&
               (s3 < 0 || (s3 < 128 && CSS_SCAN_STOP[s3] != 0));
    if fast {
        while i < hi {
            let c = es.units[i] as i64;
            if c >= 128 || CSS_SCAN_STOP[c] == 0 { i += 1; continue; }
            if c == '\\' { i += 2; continue; }
            if c == '"' || c == '\'' {
                i += 1;
                while i < hi && es.units[i] as i64 != c { if es.units[i] as i64 == '\\' { i += 1; } i += 1; }
                i += 1;
                continue;
            }
            if c == '/' {
                if i + 1 < hi && es.units[i + 1] as i64 == '*' {
                    i += 2;
                    while i + 1 < hi && !(es.units[i] as i64 == '*' && es.units[i + 1] as i64 == '/') { i += 1; }
                    i += 2;
                    continue;
                }
                if depth == 0 && (c == s1 || c == s2 || c == s3) { return i; }
                i += 1;
                continue;
            }
            if depth == 0 && (c == s1 || c == s2 || c == s3) { return i; }
            if c == '(' || c == '[' || c == '{' { depth += 1; }
            else if (c == ')' || c == ']' || c == '}') && depth > 0 { depth -= 1; }
            i += 1;
        }
        return hi;
    }
    while i < hi {
        let c = es.units[i] as i64;
        if c == '\\' { i += 2; continue; }
        if c == '"' || c == '\'' {
            i += 1;
            while i < hi && es.units[i] as i64 != c { if es.units[i] as i64 == '\\' { i += 1; } i += 1; }
            i += 1;
            continue;
        }
        if c == '/' && i + 1 < hi && es.units[i + 1] as i64 == '*' {
            i += 2;
            while i + 1 < hi && !(es.units[i] as i64 == '*' && es.units[i + 1] as i64 == '/') { i += 1; }
            i += 2;
            continue;
        }
        if depth == 0 && (c == s1 || c == s2 || c == s3) { return i; }
        if c == '(' || c == '[' || c == '{' { depth += 1; }
        else if (c == ')' || c == ']' || c == '}') && depth > 0 { depth -= 1; }
        i += 1;
    }
    return hi;
}
// A document and its same-origin frames share the declaration arena.
// String IDs are nonnegative i32s. Reserve the next bit for the parser
// mode and keep the high word free for the owner of an anonymous layer.
fn css_text_key(es: Es&, text: i64) -> i64 {
    if !es.doc_quirks { return text; }
    es.have_quirks_css = true;
    return text | (1 << 31);
}
// Parse the sheet text once; returns a sheet index.
fn css_sheet(es: Es&, text: i64, owner: i64) -> i64 {
    // Identical sheets normally share rules. Each anonymous layer must
    // instead occupy the position of its owning sheet in document order.
    let key = css_text_key(es, text);
    let local = ((owner + 1) << 32) | key;
    let base_opt = es.sheet_base.get(owner);
    let has_base = !!base_opt;
    let base_id = if base_opt { base_opt } else { -1 };
    if has_base {
        let own = es.sheet_by_str.get(local);
        if own { return own; }
    } else {
        let hit = es.sheet_by_str.get(key);
        if hit {
            if hit >= 0 { return hit; }
            let own = es.sheet_by_str.get(local);
            if own { return own; }
        }
    }
    let layer_start = es.layers.len;
    let scope_start = es.scopes.len;
    let st = es.strs[text];
    if es.ua_quirks >= 0 { es.sheet_units += st.len; }
    let first = es.rules.len;
    let uses = es.layer_uses.len;
    let named = es.named_rules.len;
    let fonts = es.css_fonts.len;
    es.sel_ns.clear();
    es.sel_ns_any = -1;
    es.sel_ns_open = true;
    let regs0 = es.css_regs.len;
    let funcs0 = es.css_funcs.len;
    let fparams0 = es.css_fparams.len;
    let vt_rules0 = es.vt_rules_read;
    let prev_base = es.cur_sheet_base;
    let prev_owner = es.cur_sheet_owner;
    let prev_start = es.cur_sheet_start;
    let prev_text = es.cur_sheet_text;
    es.cur_sheet_start = st.start;
    es.cur_sheet_base = base_id;
    es.cur_sheet_owner = owner;
    es.cur_sheet_text = text;
    css_rules(es, st.start, st.start + st.len, -1, -1, -1);
    es.cur_sheet_start = prev_start;
    es.cur_sheet_base = prev_base;
    es.cur_sheet_owner = prev_owner;
    es.cur_sheet_text = prev_text;
    es.sel_ns.clear();
    es.sel_ns_any = -1;
    // Web font loading uses UTF-16 positions relative to this sheet.
    for i in fonts..es.css_fonts.len { es.css_fonts[i].offset -= st.start; }
    es.sheets.push(CssSheet { fonts: fonts, nfonts: es.css_fonts.len - fonts, first: first, n: es.rules.len - first, uses: uses, nuses: es.layer_uses.len - uses, named: named, nnamed: es.named_rules.len - named, regs: regs0, nregs: es.css_regs.len - regs0, funcs: funcs0, nfuncs: es.css_funcs.len - funcs0, fparams: fparams0, nfparams: es.css_fparams.len - fparams0, vt_rule: es.vt_rules_read != vt_rules0 });
    let id = es.sheets.len - 1;
    if has_base {
        es.sheet_by_str.insert(local, id);
        return id;
    }
    for i in layer_start..es.layers.len {
        if es.layers[i].name < 0 {
            es.sheet_by_str.insert(key, -1);
            es.sheet_by_str.insert(local, id);
            return id;
        }
    }
    for i in scope_start..es.scopes.len {
        if es.scopes[i].start < 0 {
            es.sheet_by_str.insert(key, -1);
            es.sheet_by_str.insert(local, id);
            return id;
        }
    }
    es.sheet_by_str.insert(key, id);
    return id;
}
fn css_skip(es: const Es&, p: i64, hi: i64) -> i64 {
    var sp = SelP { pos: p, end: hi };
    sp_ws(es, sp);
    return sp.pos;
}
// media: string of the enclosing conditions, or -1; parent: selector text for nesting.
recursive fn css_rules(es: Es&, lo: i64, hi: i64, media: i64, layer: i64, parent: i64) {
    var p = lo;
    loop {
        p = css_skip(es, p, hi);
        if p >= hi { break; }
        let c = es.units[p] as i64;
        if c == ';' || c == '}' { p += 1; continue; }
        // HTML comment markers
        if c == '<' && p + 3 < hi && es.units[p + 1] as i64 == '!' { p += 4; continue; }
        if c == '-' && p + 2 < hi && es.units[p + 1] as i64 == '-' && es.units[p + 2] as i64 == '>' { p += 3; continue; }
        if c == '@' { p = css_at_rule(es, p, hi, media, layer, parent); continue; }
        let b = css_scan(es, p, hi, '{', ';', -1);
        if b >= hi { break; }
        if es.units[b] as i64 == ';' { p = b + 1; continue; }
        let e = css_scan(es, b + 1, hi, '}', -1, -1);
        let sel = traced_atom(es, es.units[p..b]);
        es.sel_ns_open = false;
        css_style_rule(es, sel, b + 1, e, media, layer, parent);
        p = e + 1;
    }
}
// `[prefix] url(...)` or a string.
fn css_namespace(es: Es&, lo: i64, hi: i64) {
    var sp = SelP { pos: lo, end: hi };
    sp_ws(es, sp);
    var prefix: i64 = -1;
    let save = sp.pos;
    if sp_unit(es, sp, 0) != '"' && sp_unit(es, sp, 0) != '\'' {
        prefix = sp_ident(es, sp, false);
        if sp_unit(es, sp, 0) == '(' { prefix = -1; sp.pos = save; }
    }
    sp_ws(es, sp);
    let m = es.vt.len;
    css_tokens(es, sp.pos, hi);
    var uri: i64 = -1;
    if sp_unit(es, sp, 0) == '"' || sp_unit(es, sp, 0) == '\'' { uri = sp_string(es, sp); }
    else {
        let f = sp_ident(es, sp, true);
        if f >= 0 && str_eq_ascii(es, f, "url") && sp_unit(es, sp, 0) == '(' {
            sp.pos += 1;
            sp_ws(es, sp);
            if sp_unit(es, sp, 0) == '"' || sp_unit(es, sp, 0) == '\'' { uri = sp_string(es, sp); }
            else {
                let e = css_scan(es, sp.pos, hi, ')', -1, -1);
                uri = css_text(es, sp.pos, e);
            }
        }
    }
    es.vt.resize(m);
    if uri < 0 { return; }
    var ns: i64 = 99;
    if str_eq_ascii(es, uri, "http://www.w3.org/1999/xhtml") { ns = 0; }
    else if str_eq_ascii(es, uri, "http://www.w3.org/2000/svg") { ns = 1; }
    else if str_eq_ascii(es, uri, "http://www.w3.org/1998/Math/MathML") { ns = 2; }
    else if es.strs[uri].len == 0 { ns = 3; }
    else { ns = ns_index(es, uri); }
    if prefix < 0 { es.sel_ns_any = ns; }
    else { es.sel_ns.push(prefix); es.sel_ns.push(ns); }
}
recursive fn css_at_rule(es: Es&, p0: i64, hi: i64, media: i64, layer: i64, parent: i64) -> i64 {
    var sp = SelP { pos: p0 + 1, end: hi };
    let name = sp_ident(es, sp, true);
    let b = css_scan(es, sp.pos, hi, '{', ';', -1);
    if name < 0 { return b + 1; }
    let is_layer = str_eq_ascii(es, name, "layer");
    if b >= hi || es.units[b] as i64 == ';' {
        if is_layer { css_layer_names(es, sp.pos, b, media, layer); }
        else if es.sel_ns_open && str_eq_ascii(es, name, "namespace") { css_namespace(es, sp.pos, b); }
        return b + 1;
    }
    let e = css_scan(es, b + 1, hi, '}', -1, -1);
    es.sel_ns_open = false;
    if str_eq_ascii(es, name, "media") {
        let q0 = css_skip(es, sp.pos, b);
        var q = css_text(es, q0, b);
        if media >= 0 {
            // both conditions must hold: kept as "a && b"
            let u0 = es.units.len;
            units_add(es, media);
            es.units.push('&');
            units_add(es, q);
            q = str_from_tail(es, u0);
        }
        let m = intern(es, q);
        css_block_or_rules(es, b + 1, e, m, layer, parent);
    } else if str_eq_ascii(es, name, "supports") {
        let q = css_skip(es, sp.pos, b);
        let ok = css_supports(es, q, b);
        if ok { css_block_or_rules(es, b + 1, e, media, layer, parent); }
    } else if is_layer {
        var l = layer;
        let q = css_skip(es, sp.pos, b);
        var qe = b;
        while qe > q && is_css_space(es.units[qe - 1] as i64) { qe -= 1; }
        l = css_layer(es, q, qe, layer);
        es.layer_uses.push(CssLayerUse { layer: l, media: media });
        css_block_or_rules(es, b + 1, e, media, l, parent);
    } else if str_eq_ascii(es, name, "keyframes") || str_eq_ascii(es, name, "-webkit-keyframes") {
        var lo = css_skip(es, sp.pos, b);
        var hi2 = b;
        while hi2 > lo && is_css_space(es.units[hi2 - 1] as i64) { hi2 -= 1; }
        if hi2 - lo > 1 && (es.units[lo] as i64 == '"' || es.units[lo] as i64 == '\'') { lo += 1; hi2 -= 1; }
        let key = atom_units(es, es.units[lo..hi2]);
        let body = css_text(es, b + 1, e);
        es.named_rules.push(CssNamedRule { name: key, body: body, media: media, layer: layer });
        es.css_motion = true;
    } else if str_eq_ascii(es, name, "property") && parent < 0 {
        var nsp = SelP { pos: css_skip(es, sp.pos, b), end: b };
        let key = sp_ident(es, nsp, false);
        if key >= 0 { css_property(es, intern(es, key), b + 1, e, media, layer); }
    } else if str_eq_ascii(es, name, "function") && parent < 0 {
        css_function(es, sp.pos, b, b + 1, e, media, layer);
    } else if str_eq_ascii(es, name, "page") && parent < 0 {
        // Match the selector against the eventual sheet, after flow
        // has propagated named pages and established left/right parity.
        let lo = css_skip(es, sp.pos, b);
        let selector = if lo == b { -1 } else { css_text(es, lo, b) };
        let body = css_text(es, b + 1, e);
        es.named_rules.push(CssNamedRule { name: selector, body: body, media: media, layer: layer, page: true });
    } else if str_eq_ascii(es, name, "font-face") {
        es.css_fonts.push(CssFontRule { offset: p0, layer: layer, media: media });
    } else if str_eq_ascii(es, name, "font-feature-values") || str_eq_ascii(es, name, "font-palette-values") {
        var lo = css_skip(es, sp.pos, b);
        var hi2 = b;
        while hi2 > lo && is_css_space(es.units[hi2 - 1] as i64) { hi2 -= 1; }
        let key = atom_units(es, es.units[lo..hi2]);
        let body = css_text(es, b + 1, e);
        es.named_rules.push(CssNamedRule { name: key, body: body, media: media, layer: layer, font: if str_eq_ascii(es, name, "font-palette-values") { 2 } else { 1 } });
    } else if str_eq_ascii(es, name, "counter-style") {
        var lo = css_skip(es, sp.pos, b);
        var hi2 = b;
        while hi2 > lo && is_css_space(es.units[hi2 - 1] as i64) { hi2 -= 1; }
        let key = atom_units(es, es.units[lo..hi2]);
        let body = css_text(es, b + 1, e);
        es.named_rules.push(CssNamedRule { name: key, body: body, media: media, layer: layer, counter: true });
    } else if str_eq_ascii(es, name, "position-try") {
        var lo = css_skip(es, sp.pos, b);
        var hi2 = b;
        while hi2 > lo && is_css_space(es.units[hi2 - 1] as i64) { hi2 -= 1; }
        if hi2 - lo > 2 && es.units[lo] as i64 == '-' && es.units[lo + 1] as i64 == '-' {
            let key = atom_units(es, es.units[lo..hi2]);
            let body = css_text(es, b + 1, e);
            es.named_rules.push(CssNamedRule { name: key, body: body, media: media, layer: layer, try_rule: true });
        }
    } else if str_eq_ascii(es, name, "view-transition") { es.vt_rules_read += 1;
    } else if str_eq_ascii(es, name, "container") || str_eq_ascii(es, name, "scope") || str_eq_ascii(es, name, "starting-style") {
        if str_eq_ascii(es, name, "starting-style") && css_skip(es, sp.pos, b) == b {
            // Name-defining rules inside the block are active normally.
            // Only style rules participate in the extra starting cascade.
            let mark = es.rules.len;
            css_block_or_rules(es, b + 1, e, media, layer, parent);
            for i in mark..es.rules.len { es.starting_rules.insert(i, 1); }
        } else if str_eq_ascii(es, name, "container") {
            let was = es.css_cont;
            let q = css_skip(es, sp.pos, b);
            let text = css_text(es, q, b);
            es.conts.push(CssCont { text: text, up: was });
            es.css_cont = es.conts.len - 1;
            css_block_or_rules(es, b + 1, e, media, layer, parent);
            es.css_cont = was;
        } else if str_eq_ascii(es, name, "scope") {
            var qsp = SelP { pos: css_skip(es, sp.pos, b), end: b };
            var start_sel: i64 = -1;
            var end_sel: i64 = -1;
            var valid = true;
            if qsp.pos < b && sp_unit(es, qsp, 0) == '(' {
                let inner = qsp.pos + 1;
                let close = css_scan(es, inner, b, ')', -1, -1);
                if close >= b { valid = false; }
                else {
                    let st_txt = css_text(es, inner, close);
                    start_sel = sel_compile(es, st_txt);
                    if start_sel < 0 { valid = false; }
                    qsp.pos = css_skip(es, close + 1, b);
                }
            }
            if valid && qsp.pos < b {
                let kw = sp_ident(es, qsp, true);
                sp_ws(es, qsp);
                if kw < 0 || !str_eq_ascii(es, kw, "to") || sp_unit(es, qsp, 0) != '(' { valid = false; }
                else {
                    let inner = qsp.pos + 1;
                    let close = css_scan(es, inner, b, ')', -1, -1);
                    if close >= b { valid = false; }
                    else {
                        let en_txt = css_text(es, inner, close);
                        end_sel = sel_compile(es, en_txt);
                        if end_sel < 0 { valid = false; }
                        qsp.pos = css_skip(es, close + 1, b);
                        if qsp.pos < b { valid = false; }
                    }
                }
            }
            if valid {
                let was = es.css_scope;
                es.scopes.push(CssScope { start: start_sel as i32, end: end_sel as i32, up: was as i32, owner: es.cur_sheet_owner as i32 });
                es.css_scope = es.scopes.len - 1;
                css_block_or_rules(es, b + 1, e, media, layer, parent);
                es.css_scope = was;
            }
        }
    }
    return e + 1;
}
// The body of an @property rule.
fn css_property(es: Es&, name: i64, lo: i64, hi: i64, media: i64, layer: i64) {
    let nm = es.strs[name];
    if nm.len < 3 || es.units[nm.start] as i64 != '-' || es.units[nm.start + 1] as i64 != '-' { return; }
    var syntax: i64 = -1;
    var inherits: i64 = -1;
    var initial: i64 = -1;
    var p = lo;
    while p < hi {
        let e = css_scan(es, p, hi, ';', -1, -1);
        var sp = SelP { pos: p, end: e };
        sp_ws(es, sp);
        let k = sp_ident(es, sp, true);
        sp_ws(es, sp);
        if k >= 0 && sp_unit(es, sp, 0) == ':' {
            sp.pos += 1;
            sp_ws(es, sp);
            if str_eq_ascii(es, k, "syntax") { let q = sp_unit(es, sp, 0); if q == '"' || q == '\'' { syntax = sp_string(es, sp); } }
            else if str_eq_ascii(es, k, "inherits") { let v = sp_ident(es, sp, true); if v >= 0 { if str_eq_ascii(es, v, "true") { inherits = 1; } else if str_eq_ascii(es, v, "false") { inherits = 0; } } }
            else if str_eq_ascii(es, k, "initial-value") { let t = css_text(es, sp.pos, e); initial = str_trim(es, t, true, true); }
        }
        p = e + 1;
    }
    if syntax < 0 || inherits < 0 || initial < 0 && !str_eq_ascii(es, syntax, "*") { return; }
    if initial >= 0 && css_has_random_any(es, initial) { return; }
    es.css_regs.push(CssReg { name: name, syntax: syntax, inherits: inherits == 1, initial: initial, media: media, layer: layer });
}
recursive fn css_block_or_rules(es: Es&, lo: i64, hi: i64, media: i64, layer: i64, parent: i64) {
    if parent >= 0 { css_style_rule(es, parent, lo, hi, media, layer, -1); }
    else { css_rules(es, lo, hi, media, layer, -1); }
}
// The layer "a.b" in es.units[lo..hi] names inside layer `up`; a new one when
// there is no name.
fn css_layer(es: Es&, lo: i64, hi: i64, up0: i64) -> i64 {
    var up = up0;
    if hi <= lo { es.layers.push(CssLayer { up: up, name: -1 }); return es.layers.len - 1; }
    var i = lo;
    while i < hi {
        var e = i;
        while e < hi && es.units[e] as i64 != '.' { e += 1; }
        let a = atom_units(es, es.units[i..e]);
        var hit: i64 = -1;
        for x, k in es.layers { if x.up == up && x.name == a { hit = k; } }
        if hit < 0 { es.layers.push(CssLayer { up: up, name: a }); hit = es.layers.len - 1; }
        up = hit;
        i = e + 1;
    }
    return up;
}
fn css_layer_names(es: Es&, lo: i64, hi: i64, media: i64, up: i64) {
    var i = lo;
    loop {
        i = css_skip(es, i, hi);
        if i >= hi { break; }
        var e = i;
        while e < hi && es.units[e] as i64 != ',' { e += 1; }
        var q = e;
        while q > i && is_css_space(es.units[q - 1] as i64) { q -= 1; }
        if q > i { let l = css_layer(es, i, q, up); es.layer_uses.push(CssLayerUse { layer: l, media: media }); }
        i = e + 1;
    }
}
// Give the layers of the collected sheets their order: those inside a layer
// come before what is in the layer itself. `at` is the last place given out.
recursive fn css_layer_order(es: Es&, up: i64, at0: i64) -> i64 {
    var at = at0;
    var last: i64 = -1;
    loop {
        var best: i64 = -1;
        for x, k in es.layers {
            if x.up != up || x.seq <= last { continue; }
            if best < 0 || x.seq < es.layers[best].seq { best = k; }
        }
        if best < 0 { break; }
        last = es.layers[best].seq;
        at = css_layer_order(es, best, at);
        if at < 3999 { at += 1; }
        es.layers[best].at = at;
    }
    return at;
}
fn css_layer_at(es: const Es&, l: i64) -> i64 { if l < 0 { return 4000; } return es.layers[l].at; }
fn css_ci_prefix(es: const Es&, pos: i64, hi: i64, pat: const u8[:]) -> bool {
    if pos + pat.len > hi { return false; }
    for i in pat.len {
        var c = es.units[pos + i] as i64;
        if c >= 'A' && c <= 'Z' { c += 32; }
        if c != pat[i] as i64 { return false; }
    }
    return true;
}
// Scan a style rule body to see if declarations can be deferred until first match.
// Any nested rule/at-rule, comment, escape, vendor-prefixed property, or sheet-wide
// side-effect property (animation/transition/all/content-visibility/contain-intrinsic/position-try)
// falls back to eager parsing.
fn css_body_can_defer(es: const Es&, lo: i64, hi: i64) -> bool, bool {
    var has_colon = false;
    var at_prop = true;
    var k = lo;
    while k < hi {
        let u = es.units[k] as i64;
        if u == '{' || u == '@' || u == '\\' { return false, true; }
        if u == '/' && k + 1 < hi && es.units[k + 1] as i64 == '*' { return false, true; }
        if u == ':' { has_colon = true; at_prop = false; }
        else if u == ';' || u == '}' { at_prop = true; }
        else if at_prop && !is_css_space(u) {
            var lc = u;
            if lc >= 'A' && lc <= 'Z' { lc += 32; }
            if lc == 'a' {
                if css_ci_prefix(es, k, hi, "anim") { return false, true; }
                if css_ci_prefix(es, k, hi, "all") && (k + 3 == hi || es.units[k + 3] as i64 == ':' || is_css_space(es.units[k + 3] as i64)) { return false, true; }
            } else if lc == 't' {
                if css_ci_prefix(es, k, hi, "tran") { return false, true; }
            } else if lc == 'c' {
                if css_ci_prefix(es, k, hi, "content-v") || css_ci_prefix(es, k, hi, "contain-i") { return false, true; }
            } else if lc == 'p' {
                if css_ci_prefix(es, k, hi, "position-t") { return false, true; }
            } else if lc == '-' && (k + 1 >= hi || es.units[k + 1] as i64 != '-') {
                return false, true;
            }
            at_prop = false;
        }
        k += 1;
    }
    return true, has_colon;
}
fn css_rule_ready(es: Es&, ri: i64) {
    let d0 = es.rules[ri].d0 as i64;
    if d0 >= 0 { return; }
    let bi = -1 - d0;
    let b = es.lazy_decls[bi];
    if b.d0 >= 0 {
        es.rules[ri].d0 = b.d0;
        es.rules[ri].dn = b.dn;
        return;
    }
    let st = es.strs[b.text];
    let prev_base = es.cur_sheet_base;
    let prev_owner = es.cur_sheet_owner;
    let prev_start = es.cur_sheet_start;
    let prev_quirks = es.doc_quirks;
    es.cur_sheet_start = st.start;
    es.cur_sheet_base = b.base as i64;
    es.cur_sheet_owner = -1;
    es.doc_quirks = b.quirks;
    let nd0 = es.decls.len;
    let _ = css_decl_list_ex(es, st.start + (b.lo as i64), st.start + (b.hi as i64));
    let ndn = es.decls.len - nd0;
    es.cur_sheet_start = prev_start;
    es.cur_sheet_base = prev_base;
    es.cur_sheet_owner = prev_owner;
    es.doc_quirks = prev_quirks;
    es.lazy_decls[bi].d0 = nd0 as i32;
    es.lazy_decls[bi].dn = ndn as i32;
    es.rules[ri].d0 = nd0 as i32;
    es.rules[ri].dn = ndn as i32;
}
// A style rule: declarations first, then nested rules.
recursive fn css_style_rule(es: Es&, sel0: i64, lo: i64, hi: i64, media: i64, layer: i64, parent: i64) {
    var sel = sel0;
    if parent >= 0 { sel = css_nest(es, sel0, parent); }
    var l: i64 = -2;
    if es.ua_quirks >= 0 && es.cur_sheet_text >= 0 &&
        !(es.sheet_sources.count > 0 && es.cur_sheet_owner >= 0 && es.sheet_sources.contains(es.cur_sheet_owner << 32)) {
        let can_defer, has_colon = css_body_can_defer(es, lo, hi);
        if can_defer {
            if !has_colon { return; }
            l = sel_compile(es, sel);
            if l < 0 { return; }
            var has_pe = false;
            for i in es.sel[l] {
                if es.sel[es.sel[l + 1 + i] + 1] >= 0 { has_pe = true; break; }
            }
            if !has_pe {
                let bi = es.lazy_decls.len;
                es.lazy_decls.push(CssLazyBody {
                    text: es.cur_sheet_text as i32,
                    base: es.cur_sheet_base as i32,
                    lo: (lo - es.cur_sheet_start) as i32,
                    hi: (hi - es.cur_sheet_start) as i32,
                    d0: -1,
                    dn: 0,
                    quirks: es.doc_quirks,
                });
                let ld0 = (-1 - bi) as i32;
                for i in es.sel[l] {
                    let c = es.sel[l + 1 + i];
                    es.rules.push(CssRule { sel: c, spec: es.sel[c], pe: es.sel[c + 1], d0: ld0, dn: 0, media: media as i32, layer: layer as i32, cont: es.css_cont as i32, scope: es.css_scope as i32 });
                }
                return;
            }
        }
    }
    let d0 = es.decls.len;
    let has_nested = css_decl_list_ex(es, lo, hi);
    let dn = es.decls.len - d0;
    if l == -2 { l = sel_compile(es, sel); }
    if l >= 0 && dn > 0 {
        for i in es.sel[l] {
            let c = es.sel[l + 1 + i];
            es.rules.push(CssRule { sel: c, spec: es.sel[c], pe: es.sel[c + 1], d0: d0 as i32, dn: dn as i32, media: media as i32, layer: layer as i32, cont: es.css_cont as i32, scope: es.css_scope as i32 });
        }
    }
    if !has_nested { return; }
    // nested rules
    var p = lo;
    loop {
        p = css_skip(es, p, hi);
        if p >= hi { break; }
        let c = es.units[p] as i64;
        if c == ';' { p += 1; continue; }
        if c == '@' { p = css_at_rule(es, p, hi, media, layer, sel); continue; }
        let b = css_scan(es, p, hi, '{', ';', -1);
        if b >= hi { break; }
        if es.units[b] as i64 == ';' { p = b + 1; continue; }
        let e = css_scan(es, b + 1, hi, '}', -1, -1);
        let s = traced_atom(es, es.units[p..b]);
        css_style_rule(es, s, b + 1, e, media, layer, sel);
        p = e + 1;
    }
}
// "&:hover" or "a b" nested in `parent`.
fn css_nest(es: Es&, sel: i64, parent: i64) -> i64 {
    let st = es.strs[sel];
    let u0 = es.units.len;
    var has = false;
    for i in st.len { if es.units[st.start + i] as i64 == '&' { has = true; } }
    if !has { units_ascii(es, ":is("); units_add(es, parent); units_ascii(es, ") "); units_add(es, sel); return str_from_tail(es, u0); }
    for i in st.len {
        let c = es.units[st.start + i];
        if c as i64 == '&' { units_ascii(es, ":is("); units_add(es, parent); units_ascii(es, ")"); } else { es.units.push(c); }
    }
    return str_from_tail(es, u0);
}
// `name: value;` pairs in es.units[lo..hi]; nested blocks are skipped.
fn css_decl_list(es: Es&, lo: i64, hi: i64) { let _ = css_decl_list_ex(es, lo, hi); }
fn css_decl_list_ex(es: Es&, lo: i64, hi: i64) -> bool {
    var p = lo;
    var has_nested = false;
    loop {
        p = css_skip(es, p, hi);
        if p >= hi { break; }
        let c = es.units[p] as i64;
        if c == ';' || c == '}' { p += 1; continue; }
        if c == '@' { has_nested = true; }
        let e = css_scan(es, p, hi, ';', '{', -1);
        if e < hi && es.units[e] as i64 == '{' {
            has_nested = true;
            // a custom property may hold a block; anything else is a nested rule
            var q = SelP { pos: p, end: e };
            let cn = css_prop_name(es, q);
            sp_ws(es, q);
            var braced = cn >= 0 && sp_unit(es, q, 0) == ':';
            if braced && !(es.units[p] as i64 == '-' && es.units[p + 1] as i64 == '-') {
                // or the value of another may be one, with var() in it
                let k = css_skip(es, q.pos + 1, hi);
                braced = k == e && var_next(es, e, css_scan(es, e + 1, hi, '}', -1, -1)) >= 0;
            }
            if braced {
                let z = css_scan(es, p, hi, ';', -1, -1);
                css_decl(es, cn, q.pos + 1, css_no_comment(es, q.pos + 1, z), false);
                p = z + 1;
                continue;
            }
            p = css_scan(es, e + 1, hi, '}', -1, -1) + 1;
            continue;
        }
        var sp = SelP { pos: p, end: e };
        let name = css_prop_name(es, sp);
        sp_ws(es, sp);
        if name >= 0 && sp_unit(es, sp, 0) == ':' {
            let vlo = sp.pos + 1;
            var vhi = e;
            var imp = false;
            // strip "!important"
            var k = vhi - 1;
            while k > vlo && is_css_space(es.units[k] as i64) { k -= 1; }
            if k - 8 >= vlo && ascii_lower(es.units[k] as i64) == 't' && ascii_lower(es.units[k - 8] as i64) == 'i' && ascii_lower(es.units[k - 7] as i64) == 'm' {
                var q = k - 9;
                while q > vlo && is_css_space(es.units[q] as i64) { q -= 1; }
                if es.units[q] as i64 == '!' { imp = true; vhi = q; }
            }
            let first = es.decls.len;
            css_decl(es, name, vlo, css_no_comment(es, vlo, vhi), imp);
            if es.cur_sheet_base >= 0 || es.sheet_sources.count > 0 {
                css_image_sources(es, first, vlo, -1);
            }
        }
        p = e + 1;
    }
    return has_nested;
}
// Trailing comments end a value early; leading ones are skipped by the tokenizer.
fn css_no_comment(es: const Es&, lo: i64, hi: i64) -> i64 {
    var e = hi;
    while e > lo && is_css_space(es.units[e - 1] as i64) { e -= 1; }
    if e - lo > 3 && es.units[e - 1] as i64 == '/' && es.units[e - 2] as i64 == '*' {
        var k = e - 3;
        while k > lo && !(es.units[k] as i64 == '/' && es.units[k + 1] as i64 == '*') { k -= 1; }
        if k > lo { return k; }
    }
    return hi;
}
fn css_prop_name(es: Es&, sp: SelP&) -> i64 {
    let st = sp.pos;
    let custom = sp_unit(es, sp, 0) == '-' && sp_unit(es, sp, 1) == '-';
    let a = sp_ident(es, sp, !custom);
    if a < 0 { sp.pos = st; }
    return a;
}
// Declarations of a style attribute (or any text): range packed as d0 * 65536 + n.
fn css_inline(es: Es&, text: i64) -> i64 {
    let key = css_text_key(es, text);
    let hit = es.inline_by_str.get(key);
    if hit { return hit; }
    let st = es.strs[text];
    let d0 = es.decls.len;
    css_decl_list(es, st.start, st.start + st.len);
    let r = d0 * 65536 + min(65535, es.decls.len - d0);
    es.inline_by_str.insert(key, r);
    es.inline_count += 1;
    // A few data URLs can cost more than hundreds of short declarations.
    es.inline_units += st.len;
    return r;
}

// ------------------------------------------------------------ media queries
fn css_media(es: Es&, text: i64) -> bool {
    if text < 0 { return true; }
    let st = es.strs[text];
    // "a & b": both
    var p = st.start;
    let hi = st.start + st.len;
    loop {
        var e = p;
        while e < hi && es.units[e] as i64 != '&' { e += 1; }
        if !css_media_list(es, p, e) { return false; }
        if e >= hi { return true; }
        p = e + 1;
    }
    return true;
}
fn css_media_list(es: Es&, lo: i64, hi: i64) -> bool {
    var p = lo;
    var any = false;
    var n: i64 = 0;
    loop {
        let e = css_scan(es, p, hi, ',', -1, -1);
        if css_skip(es, p, e) < e { n += 1; if css_media_query(es, p, e) { any = true; } }
        if e >= hi { break; }
        p = e + 1;
    }
    return any || n == 0;
}
// What a media condition says: 0 no, 1 yes, 2 unknown.
fn css_media_query(es: Es&, lo: i64, hi: i64) -> bool {
    var sp = SelP { pos: lo, end: hi };
    sp_ws(es, sp);
    let c = sp_unit(es, sp, 0);
    if c != '(' {
        let save = sp.pos;
        var w = sp_ident(es, sp, true);
        if w < 0 { return false; }
        sp_ws(es, sp);
        var neg = false;
        if sp_unit(es, sp, 0) == '(' { sp.pos = save; return css_media_cond(es, sp) == 1; }
        if str_eq_ascii(es, w, "not") || str_eq_ascii(es, w, "only") {
            neg = str_eq_ascii(es, w, "not");
            w = sp_ident(es, sp, true);
            if w < 0 { return false; }
        }
        var ok: i64 = 0;
        if str_eq_ascii(es, w, "all") { ok = 1; }
        else if str_eq_ascii(es, w, "and") || str_eq_ascii(es, w, "or") || str_eq_ascii(es, w, "not") || str_eq_ascii(es, w, "only") || str_eq_ascii(es, w, "layer") { return false; }
        else if es.print { ok = css_yes(str_eq_ascii(es, w, "print")); }
        else if es.media_type >= 0 { ok = css_yes(w == es.media_type); }
        else if str_eq_ascii(es, w, "screen") { ok = 1; }
        sp_ws(es, sp);
        if sp_unit(es, sp, 0) >= 0 {
            let x = sp_ident(es, sp, true);
            if x < 0 || !str_eq_ascii(es, x, "and") { return false; }
            sp_ws(es, sp);
            let y = css_media_cond(es, sp);
            if y < 0 { return false; }
            if ok == 1 { ok = y; }
        }
        if ok == 2 { return false; }
        return (ok == 1) != neg;
    }
    return css_media_cond(es, sp) == 1;
}
// -1 when it is malformed.
// Parentheses and boolean operators share a grammar in media, style
// and inline if() conditions. A style query can run while its variables
// are still being resolved, including across nested if() expressions.
struct CssCond {
    inline_if: bool = false, style: bool = false, anchored: bool = false, known: bool = true,
    st: i64 = -1, vars: i64 = -1
}
recursive fn css_media_cond(es: Es&, sp: SelP&) -> i64 {
    return css_condition(es, sp, CssCond {});
}
recursive fn css_condition(es: Es&, sp: SelP&, ctx: CssCond) -> i64 {
    sp_ws(es, sp);
    let save = sp.pos;
    let w = sp_ident(es, sp, true);
    if w >= 0 && str_eq_ascii(es, w, "not") && sp_unit(es, sp, 0) != '(' {
        let x = css_cond_part(es, sp, ctx);
        sp_ws(es, sp);
        if x < 0 || sp_unit(es, sp, 0) >= 0 { return -1; }
        if x == 2 { return 2; }
        return 1 - x;
    }
    sp.pos = save;
    var r = css_cond_part(es, sp, ctx);
    if r < 0 { return -1; }
    var join: i64 = -1;
    loop {
        sp_ws(es, sp);
        if sp_unit(es, sp, 0) < 0 { return r; }
        let j = sp_ident(es, sp, true);
        if j < 0 || (join >= 0 && j != join) { return -1; }
        join = j;
        let x = css_cond_part(es, sp, ctx);
        if x < 0 { return -1; }
        // Read the entire condition so that later dependencies still
        // participate in cycle detection even after an unknown term.
        if (ctx.style || ctx.anchored) && (r == 2 || x == 2) {
            if !str_eq_ascii(es, j, "and") && !str_eq_ascii(es, j, "or") { return -1; }
            r = 2;
        }
        else if str_eq_ascii(es, j, "and") { if r == 0 || x == 0 { r = 0; } else if r == 2 || x == 2 { r = 2; } }
        else if str_eq_ascii(es, j, "or") { if r == 1 || x == 1 { r = 1; } else if r == 2 || x == 2 { r = 2; } }
        else { return -1; }
    }
    return -1;
}
recursive fn css_cond_part(es: Es&, sp: SelP&, ctx: CssCond) -> i64 {
    sp_ws(es, sp);
    var func = false;
    var fname: i64 = -1;
    if sp_unit(es, sp, 0) != '(' { fname = sp_ident(es, sp, true); func = fname >= 0; }
    if sp_unit(es, sp, 0) != '(' { return -1; }
    let close = css_scan(es, sp.pos + 1, sp.end, ')', -1, -1);
    var inner = SelP { pos: sp.pos + 1, end: close };
    sp.pos = min(close + 1, sp.end);
    if func {
        if ctx.style || ctx.anchored { return 2; }
        if ctx.inline_if {
            if str_eq_ascii(es, fname, "style") { return cq_style(es, inner.pos, close, ctx); }
            if str_eq_ascii(es, fname, "supports") { return css_yes(css_supports_part(es, inner.pos, close)); }
            if str_eq_ascii(es, fname, "media") {
                sp_ws(es, inner);
                let start = inner.pos;
                let id = sp_ident(es, inner, true);
                if id >= 0 && !str_eq_ascii(es, id, "not") { return css_media_feature(es, start, close); }
                inner.pos = start;
                return css_media_cond(es, inner);
            }
        }
        else if es.mq_node >= 0 && str_eq_ascii(es, fname, "style") {
            let st = es.nodes[es.mq_node].style;
            return cq_style(es, inner.pos, close, CssCond { st: st, vars: es.styles[st].vars });
        }
        else if es.mq_node >= 0 && str_eq_ascii(es, fname, "anchored") {
            let st = es.nodes[es.mq_node].style;
            return cq_anchored(es, inner.pos, close, st);
        }
        return 2;
    }
    if ctx.style { return cq_style(es, inner.pos, close, ctx); }
    if ctx.anchored { return cq_anchored_part(es, inner.pos, close, ctx); }
    if ctx.inline_if { return css_condition(es, inner, ctx); }
    sp_ws(es, inner);
    let start = inner.pos;
    if sp_unit(es, inner, 0) != '(' {
        let w = sp_ident(es, inner, true);
        let after = sp_unit(es, inner, 0);
        sp_ws(es, inner);
        let group = after == '(' || w >= 0 && str_eq_ascii(es, w, "not") && sp_unit(es, inner, 0) == '(';
        if !group { return css_media_feature(es, start, close); }
    }
    inner.pos = start;
    let r = css_condition(es, inner, ctx);
    if r < 0 { return 2; }
    return r;
}
fn css_media_len(es: Es&, t: VTok) -> f64 {
    if t.t == VT_NUM { return t.a; }
    if t.t != VT_DIM { return 0.0; }
    if es.mq_node >= 0 {
        let st = es.nodes[es.mq_node].style;
        es.cx_st = st;
        es.cx_lh = st;
        es.cx_node = es.mq_node;
        return css_abs_px(es, t.a, t.s, fs_for(es, st));
    }
    if t.s == U_EM || t.s == U_REM { return t.a * 16.0; }
    es.cx_st = -1;
    es.cx_lh = -1;
    es.cx_node = -1;
    es.cx_zoom = 1.0;
    return css_abs_px(es, t.a, t.s, 16.0);
}
const FK_LEN: i64 = 1;
const FK_RATIO: i64 = 2;
const FK_INT: i64 = 3;
const FK_RES: i64 = 4;
const FK_DPR: i64 = 5;

fn css_is_int_tok(es: const Es&, t: VTok) -> bool {
    if t.t != VT_NUM { return false; }
    for i in t.lo..t.hi {
        let c = es.units[i] as i64;
        if c == '.' || c == 'e' || c == 'E' { return false; }
    }
    return true;
}
fn css_res_unit(u: i64) -> bool { return u == U_DPI || u == U_DPCM || u == U_DPPX; }
fn css_len_unit(u: i64) -> bool {
    return u >= 0 && u != U_PCT && u != U_FR && u != U_DEG && u != U_S && u != U_MS && u != U_RAD && u != U_TURN && u != U_GRAD && !css_res_unit(u);
}
// The number n tokens from m make for a media feature of kind `fk`.
fn css_media_num(es: Es&, m: i64, n: i64, fk: i64) -> f64, bool {
    let t = es.vt[m];
    if fk == FK_INT {
        if n == 1 && css_is_int_tok(es, t) { return t.a, true; }
        return 0.0, false;
    }
    if fk == FK_RATIO {
        if n == 1 && t.t == VT_NUM && t.a >= 0.0 { return t.a, true; }
        if n == 3 && t.t == VT_NUM && es.vt[m + 1].t == VT_CHAR && es.vt[m + 1].s == '/' && es.vt[m + 2].t == VT_NUM {
            let a = t.a; let b = es.vt[m + 2].a;
            if a < 0.0 || b < 0.0 { return 0.0, false; }
            if b == 0.0 { return if a == 0.0 { 0.0 } else { 1.0e300 }, true; }
            return a / b, true;
        }
        return 0.0, false;
    }
    if fk == FK_RES {
        if n == 1 && t.t == VT_DIM && css_res_unit(t.s) && t.a >= 0.0 { return css_media_len(es, t), true; }
        if n == 1 && t.t == VT_FUNC && css_is_math(es, t.s) {
            if str_eq_ascii(es, t.s, "random") || css_span_has_random(es, t.lo, t.hi) { return 0.0, false; }
            for i in t.lo..t.hi { if es.units[i] as i64 == '%' { return 0.0, false; } }
            let v = css_value(es, t, 'l');
            if v.k == CV_CALC {
                es.cx_node = -1; es.cx_st = -1; es.cx_lh = -1; es.cx_zoom = 1.0;
                let x = css_calc(es, v.s, 16.0, 0.0);
                if x >= 0.0 { return x, true; }
            }
        }
        return 0.0, false;
    }
    if fk == FK_DPR {
        if n == 1 && t.t == VT_NUM && t.a >= 0.0 { return t.a, true; }
        if n == 1 && t.t == VT_DIM && css_res_unit(t.s) && t.a >= 0.0 { return css_media_len(es, t), true; }
        return 0.0, false;
    }
    // FK_LEN
    if n == 1 && ((t.t == VT_NUM && t.a == 0.0) || (t.t == VT_DIM && css_len_unit(t.s))) { let x = css_media_len(es, t); return x, true; }
    if n == 1 && t.t == VT_FUNC {
        if str_eq_ascii(es, t.s, "random") || css_span_has_random(es, t.lo, t.hi) { return 0.0, false; }
        for i in t.lo..t.hi { if es.units[i] as i64 == '%' { return 0.0, false; } }
        if es.mq_node < 0 && (str_eq_ascii(es, t.s, "sibling-index") || str_eq_ascii(es, t.s, "sibling-count") || units_have(es, t.lo, t.hi, "sibling-index(") || units_have(es, t.lo, t.hi, "sibling-count(")) { return 0.0, false; }
        let v = css_value(es, t, 'l');
        if v.k == CV_CALC || v.k == CV_DIM {
            // Container queries measure relative to their container. A
            // viewport query has no element or inherited font context.
            es.cx_node = es.mq_node;
            var st: i64 = -1;
            var fs = 16.0;
            if es.mq_node >= 0 { st = es.nodes[es.mq_node].style; fs = fs_for(es, st); }
            es.cx_st = st;
            es.cx_lh = st;
            es.cx_zoom = 1.0;
            if v.k == CV_CALC { let x = css_calc(es, v.s, fs, 0.0); return x, true; }
            let x = css_abs_px(es, v.a, v.s, fs);
            return x, true;
        }
        if v.k == CV_NUM || v.k == CV_LEN { return v.a, true; }
        return 0.0, false;
    }
    return 0.0, false;
}
// A CSS page size can itself depend on a media query. Keep print
// queries tied to the requested printable area while the containing
// block and viewport units follow the selected CSS sheet.
fn paper_view(p: const PrintSettings&) -> f64, f64 {
    return max(1.0, (p.width - p.left - p.right) / p.scale), max(1.0, (p.height - p.top - p.bottom) / p.scale);
}
fn media_view(es: const Es&) -> f64, f64 {
    if es.paginating { return paper_view(es.page_settings); }
    return es.vw, es.vh;
}
// What the window has of a feature that is a range, and its value kind (0 if not a range).
fn css_media_has(es: const Es&, name: const u16[:]) -> f64, i64 {
    if es.mq_node >= 0 {
        let x, ok = cq_has(es, name);
        if !ok { return 0.0, 0; }
        if css_is(name, "aspect-ratio") { return x, FK_RATIO; }
        return x, FK_LEN;
    }
    let sw = if es.shown > 0 { es.realms[0].vw } else { es.vw };
    let sh = if es.shown > 0 { es.realms[0].vh } else { es.vh };
    let w, h = media_view(es);
    if css_is(name, "width") { return w, FK_LEN; }
    if css_is(name, "height") { return h, FK_LEN; }
    if css_is(name, "device-width") { return sw, FK_LEN; }
    if css_is(name, "device-height") { return sh, FK_LEN; }
    if css_is(name, "aspect-ratio") { return if h == 0.0 { 0.0 } else { w / h }, FK_RATIO; }
    if css_is(name, "device-aspect-ratio") { return if sh == 0.0 { 0.0 } else { sw / sh }, FK_RATIO; }
    if css_is(name, "resolution") { return es.dpr, FK_RES; }
    if css_is(name, "device-pixel-ratio") { return es.dpr, FK_DPR; }
    if css_is(name, "color") { return 8.0, FK_INT; }
    if css_is(name, "color-index") || css_is(name, "monochrome") { return 0.0, FK_INT; }
    return 0.0, 0;
}
fn css_is(a: const u16[:], b: const u8[:]) -> bool {
    if a.len != b.len { return false; }
    for x, i in a { if x as i64 != b[i] as i64 { return false; } }
    return true;
}
fn css_yes(b: bool) -> i64 { if b { return 1; } return 0; }
fn css_media_feature(es: Es&, lo: i64, hi: i64) -> i64 {
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    let r = css_media_tokens(es, mark, es.vt.len - mark);
    es.vt.resize(mark);
    return r;
}
fn css_media_tokens(es: Es&, m: i64, n: i64) -> i64 {
    if n == 0 { return 2; }
    let t = es.vt[m];
    if t.t == VT_IDENT && (n == 1 || es.vt[m + 1].t == VT_CHAR && es.vt[m + 1].s == ':') {
        let s = es.strs[t.s];
        var name = es.units[s.start..s.start + s.len];
        if name.len > 8 && css_is(name[0..8], "-webkit-") { name = name[8..]; }
        var how: i64 = 0;
        if name.len > 4 && css_is(name[0..4], "min-") { how = 1; name = name[4..]; }
        else if name.len > 4 && css_is(name[0..4], "max-") { how = 2; name = name[4..]; }
        let has, fk = css_media_has(es, name);
        if fk != 0 {
            if n == 1 { if how != 0 { return 2; } return css_yes(has != 0.0); }
            let x, ok = css_media_num(es, m + 2, n - 2, fk);
            if !ok { return 2; }
            if how == 1 { return css_yes(has >= x); }
            if how == 2 { return css_yes(has <= x); }
            return css_yes(has == x);
        }
        if how != 0 || (n != 1 && n != 3) { return 2; }
        if es.mq_node >= 0 {
            if !str_eq_ascii(es, t.s, "orientation") || n != 3 { return 2; }
            let ratio = es.strs[atom(es, "aspect-ratio")];
            let r, ok = cq_has(es, es.units[ratio.start..ratio.start + ratio.len]);
            if !ok { return 2; }
            if str_eq_ascii(es, es.vt[m + 2].s, "landscape") { return css_yes(r > 1.0); }
            if str_eq_ascii(es, es.vt[m + 2].s, "portrait") { return css_yes(r <= 1.0); }
            return 2;
        }
        var v: i64 = -1;
        if n == 3 {
            if str_eq_ascii(es, t.s, "grid") {
                if !css_is_int_tok(es, es.vt[m + 2]) { return 2; }
                let g = es.vt[m + 2].a;
                if g == 0.0 { return 1; }
                if g == 1.0 { return 0; }
                return 2;
            }
            if es.vt[m + 2].t != VT_IDENT { return 2; }
            v = es.vt[m + 2].s;
        }
        if str_eq_ascii(es, t.s, "prefers-color-scheme") {
            if v < 0 { return 1; }
            if str_eq_ascii(es, v, "dark") { return css_yes(es.dark); }
            if str_eq_ascii(es, v, "light") { return css_yes(!es.dark); }
            return 2;
        }
        if str_eq_ascii(es, t.s, "prefers-reduced-motion") {
            if v < 0 { return css_yes(es.reduced); }
            if str_eq_ascii(es, v, "reduce") { return css_yes(es.reduced); }
            if str_eq_ascii(es, v, "no-preference") { return css_yes(!es.reduced); }
            return 2;
        }
        if str_eq_ascii(es, t.s, "prefers-contrast") {
            if v < 0 { return css_yes(es.contrast != 0); }
            if str_eq_ascii(es, v, "no-preference") { return css_yes(es.contrast == 0); }
            if str_eq_ascii(es, v, "more") { return css_yes(es.contrast == 1); }
            if str_eq_ascii(es, v, "less") { return css_yes(es.contrast == 2); }
            if str_eq_ascii(es, v, "custom") { return css_yes(es.contrast == 3); }
            return 2;
        }
        if str_eq_ascii(es, t.s, "forced-colors") {
            if v < 0 { return css_yes(es.forced_colors); }
            if str_eq_ascii(es, v, "active") { return css_yes(es.forced_colors); }
            if str_eq_ascii(es, v, "none") { return css_yes(!es.forced_colors); }
            return 2;
        }
        if str_eq_ascii(es, t.s, "prefers-reduced-transparency") {
            if v < 0 { return css_yes(es.reduced_transparency); }
            if str_eq_ascii(es, v, "reduce") { return css_yes(es.reduced_transparency); }
            if str_eq_ascii(es, v, "no-preference") { return css_yes(!es.reduced_transparency); }
            return 2;
        }
        if str_eq_ascii(es, t.s, "inverted-colors") {
            if v < 0 { return css_yes(es.inverted_colors); }
            if str_eq_ascii(es, v, "inverted") { return css_yes(es.inverted_colors); }
            if str_eq_ascii(es, v, "none") { return css_yes(!es.inverted_colors); }
            return 2;
        }
        if str_eq_ascii(es, t.s, "prefers-reduced-data") {
            if v < 0 { return 0; }
            if str_eq_ascii(es, v, "no-preference") { return 1; }
            if str_eq_ascii(es, v, "reduce") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "orientation") {
            if v < 0 { return 1; }
            let w, h = media_view(es);
            if str_eq_ascii(es, v, "landscape") { return css_yes(w > h); }
            if str_eq_ascii(es, v, "portrait") { return css_yes(w <= h); }
            return 2;
        }
        if str_eq_ascii(es, t.s, "hover") || str_eq_ascii(es, t.s, "any-hover") {
            if v < 0 { return css_yes(!es.mobile); }
            if str_eq_ascii(es, v, "hover") { return css_yes(!es.mobile); }
            if str_eq_ascii(es, v, "none") { return css_yes(es.mobile); }
            return 2;
        }
        if str_eq_ascii(es, t.s, "pointer") || str_eq_ascii(es, t.s, "any-pointer") {
            if v < 0 { return 1; }
            if str_eq_ascii(es, v, "fine") { return css_yes(!es.mobile); }
            if str_eq_ascii(es, v, "coarse") { return css_yes(es.mobile); }
            if str_eq_ascii(es, v, "none") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "scripting") {
            if v < 0 { return css_yes(es.hp_scripting); }
            if str_eq_ascii(es, v, "enabled") { return css_yes(es.hp_scripting); }
            if str_eq_ascii(es, v, "none") { return css_yes(!es.hp_scripting); }
            if str_eq_ascii(es, v, "initial-only") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "update") {
            if v < 0 || str_eq_ascii(es, v, "fast") { return 1; }
            if str_eq_ascii(es, v, "slow") || str_eq_ascii(es, v, "none") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "overflow-block") {
            if v < 0 || str_eq_ascii(es, v, "scroll") { return 1; }
            if str_eq_ascii(es, v, "none") || str_eq_ascii(es, v, "paged") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "overflow-inline") {
            if v < 0 || str_eq_ascii(es, v, "scroll") { return 1; }
            if str_eq_ascii(es, v, "none") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "display-mode") {
            if v < 0 || str_eq_ascii(es, v, "browser") { return 1; }
            if str_eq_ascii(es, v, "fullscreen") || str_eq_ascii(es, v, "standalone") || str_eq_ascii(es, v, "minimal-ui") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "color-gamut") {
            if v < 0 || str_eq_ascii(es, v, "srgb") { return 1; }
            if str_eq_ascii(es, v, "p3") || str_eq_ascii(es, v, "rec2020") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "dynamic-range") || str_eq_ascii(es, t.s, "video-dynamic-range") {
            if v < 0 || str_eq_ascii(es, v, "standard") { return 1; }
            if str_eq_ascii(es, v, "high") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "scan") {
            if v < 0 || str_eq_ascii(es, v, "progressive") || str_eq_ascii(es, v, "interlace") { return 0; }
            return 2;
        }
        if str_eq_ascii(es, t.s, "grid") { return 0; }
        return 2;
    }
    // [x <=] width [<= y]
    var at: i64 = -1;
    var has = 0.0;
    var rfk: i64 = 0;
    for i in n {
        let q = es.vt[m + i];
        if q.t != VT_IDENT { continue; }
        let s = es.strs[q.s];
        let h, fk = css_media_has(es, es.units[s.start..s.start + s.len]);
        if fk == 0 || at >= 0 { return 2; }
        at = i;
        has = h;
        rfk = fk;
    }
    if at < 0 { return 2; }
    var res: i64 = 1;
    var sides: i64 = 0;
    var raw_op0: i64 = 0;
    var raw_op1: i64 = 0;
    for side in 2 {
        // the operator and the number on this side of the name
        var lo = m; var hi = m + at;
        if side == 1 { lo = m + at + 1; hi = m + n; }
        if lo >= hi { continue; }
        sides += 1;
        var k = lo;
        if side == 0 {
            k = hi - 1;
            if k > lo && es.vt[k].t == VT_CHAR && es.vt[k].s == '=' && es.vt[k - 1].t == VT_CHAR && es.vt[k - 1].hi == es.vt[k].lo { k -= 1; }
        }
        let op = es.vt[k];
        if op.t != VT_CHAR { return 2; }
        var o = op.s;
        if o != '<' && o != '>' && o != '=' { return 2; }
        let eq = k + 1 < hi && es.vt[k + 1].t == VT_CHAR && es.vt[k + 1].s == '=' && op.hi == es.vt[k + 1].lo && o != '=';
        if side == 0 {
            if k + (if eq { 2 } else { 1 }) != hi { return 2; }
            raw_op0 = o;
            if o == '<' { o = '>'; } else if o == '>' { o = '<'; }
            hi = k;
        } else {
            raw_op1 = o;
            lo = k + 1;
            if eq { lo += 1; }
        }
        if hi <= lo { return 2; }
        let x, ok = css_media_num(es, lo, hi - lo, rfk);
        if !ok { return 2; }
        var yes = has == x;
        if o == '<' { yes = has < x || (eq && has == x); }
        else if o == '>' { yes = has > x || (eq && has == x); }
        if !yes { res = 0; }
    }
    if sides == 0 { return 2; }
    if sides == 2 && (raw_op0 != raw_op1 || (raw_op0 != '<' && raw_op0 != '>')) { return 2; }
    return res;
}

// ------------------------------------------------------------ lengths
// A style's line height, for the lh unit, and the width of its 0 for ch.
fn unit_lh(es: Es&, st: i64, fs: f64) -> f64 {
    es.font_unit_used = true;
    if st < 0 { face_load(es, 4); return face_asc(es, 4, fs) + face_desc(es, 4, fs) + face_gap(es, 4, fs); }
    return line_height(es, st);
}
fn unit_tall(es: Es&, st: i64, fs: f64, caps: bool) -> f64 {
    es.font_unit_used = true;
    if st < 0 { if caps { return fs * 0.7; } return fs * 0.519; }
    let f = style_face(es, st);
    // An empty box can still need a web font for ex or cap. The face
    // chain takes its primary metrics from the face covering space.
    if es.faces[f].chain >= 0 { let _space = face_for(es, f, 32); }
    if caps { return es.faces[f].cap * fs / es.faces[f].upem; }
    return es.faces[f].xh * fs / es.faces[f].upem;
}
fn unit_ch_of(es: Es&, st: i64, fs: f64) -> f64 {
    es.font_unit_used = true;
    if st < 0 { return fs * 0.5561523; }
    let face = style_face(es, st);
    // ch follows the advance of the zero in the inline direction.
    if run_orientation(es, st) > 0 {
        let shown = face_for(es, face, '0');
        let id, _standing = vertical_glyph(es, shown, face_gid(es, shown, '0'), '0', 1);
        return upright_advance(es, shown, id, fs);
    }
    return metric_advance(es, face, '0', fs);
}
fn unit_ch(es: Es&, fs: f64) -> f64 { return unit_ch_of(es, es.cx_st, fs); }
fn css_abs_px(es: Es&, v0: f64, u: i64, fs: f64) -> f64 {
    var v = v0;
    if es.cx_zoom != 1.0 && !(u == U_EM || u == U_CH || u == U_EX || u == U_LH || u == U_CAP || u == U_IC || (u >= U_CQW && u <= U_CQMAX)) {
        v *= es.cx_zoom;
        if es.root_st >= 0 && (u == U_REM || u == U_RLH || u == U_RCH || u == U_REX || u == U_RCAP || u == U_RIC) { v = v / st_zoom(es, es.root_st); }
    }
    match u {
        U_PX => { return v; },
        U_EM => { return v * fs; },
        U_REM => { return v * es.root_fs; },
        U_VW, U_VH, U_VI, U_VB, U_VMIN, U_VMAX => {
            var w = es.vw;
            var h = es.vh;
            let root = es.root_st;
            if root >= 0 && es.cx_st >= 0 {
                let x, y = viewport_tracks(es, root);
                w = max(0.0, w - x);
                h = max(0.0, h - y);
            }
            if u == U_VMIN { return v * min(w, h) / 100.0; }
            if u == U_VMAX { return v * max(w, h) / 100.0; }
            let vertical = root >= 0 && s_kw(es, root, X_WRITING_MODE) != W_HORIZONTAL_TB;
            if u == U_VH || u == U_VI && vertical || u == U_VB && !vertical { return v * h / 100.0; }
            return v * w / 100.0;
        },
        U_CH => { return v * unit_ch_of(es, es.cx_st, fs); },
        U_EX => { return v * unit_tall(es, es.cx_st, fs, false); },
        U_PT => { return v * 4.0 / 3.0; },
        U_PC => { return v * 16.0; },
        U_IN => { return v * 96.0; },
        U_CM => { return v * (96.0 / 2.54); },
        U_MM => { return v * (96.0 / 25.4); },
        U_Q => { return v * (96.0 / 101.6); },
        U_LH => { return v * unit_lh(es, es.cx_lh, if es.cx_lh < 0 { 16.0 } else { fs }); },
        U_RLH => {
            let init = es.cx_lh < 0 && (es.cx_st < 0 || es.cx_st == es.root_st);
            return v * unit_lh(es, if init { -1 } else { es.root_st }, if init { 16.0 } else { es.root_fs });
        },
        U_CAP => { return v * unit_tall(es, es.cx_st, fs, true); },
        U_IC => { es.font_unit_used = true; return v * fs; },
        U_RCH => { return v * unit_ch_of(es, es.root_st, es.root_fs); },
        U_REX => { return v * unit_tall(es, es.root_st, es.root_fs, false); },
        U_RCAP => { return v * unit_tall(es, es.root_st, es.root_fs, true); },
        U_RIC => { es.font_unit_used = true; return v * es.root_fs; },
        U_CQW => { return v * cq_unit(es, false); },
        U_CQH => { return v * cq_unit(es, true); },
        U_CQMIN => { let w = cq_unit(es, false); let h = cq_unit(es, true); return v * min(w, h); },
        U_CQMAX => { let w = cq_unit(es, false); let h = cq_unit(es, true); return v * max(w, h); },
        U_DPI => { return v / 96.0; },
        U_DPCM => { return v * 2.54 / 96.0; },
        U_DPPX => { return v; },
        _ => { return v; },
    }
}
// Evaluate the math function text `s`. Percentages resolve against base.
fn css_calc(es: Es&, s: i64, fs: f64, base: f64) -> f64 { return css_finite(css_calc_raw(es, s, fs, base)); }
fn css_finite(x: f64) -> f64 {
    if x != x { return 0.0; }
    // to the precision of a float
    return ((max(-33554400.0, min(33554400.0, x))) as f32) as f64;
}
fn css_finite_num(x: f64) -> f64 {
    if x != x { return 0.0; }
    return max(-3.4028234663852886e38, min(3.4028234663852886e38, x));
}
fn css_calc_raw(es: Es&, s: i64, fs: f64, base: f64) -> f64 {
    let st = es.strs[s];
    let mark = es.vt.len;
    css_tokens(es, st.start, st.start + st.len);
    var r = 0.0;
    if es.vt.len > mark { r = css_calc_tok(es, es.vt[mark], fs, base); }
    es.vt.resize(mark);
    return r;
}
fn css_degrees(t: VTok) -> f64 {
    if t.s == U_TURN { return t.a * 360.0; }
    if t.s == U_GRAD { return t.a * 0.9; }
    if t.s == U_RAD { return t.a * 57.29577951308232; }
    return t.a;
}
fn css_mix_limit(es: const Es&, start: i64, stop: i64) -> i64 {
    if stop > start + 1 {
        let last = es.vt[stop - 1];
        let prev = es.vt[stop - 2];
        if (last.t == VT_FUNC || (last.t == VT_DIM && last.s == U_PCT)) &&
           (prev.t != VT_CHAR || prev.s == ')') { return stop - 1; }
    }
    return stop;
}
// A weight is separate from the sum and uses 100 as its percentage
// basis. Keep unweighted terms separate until the total is known.
recursive fn css_mix_eval(es: Es&, t: VTok, fs: f64, base: f64) -> f64 {
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    var start = mark;
    var weighted = 0.0;
    var total = 0.0;
    var missing = 0.0;
    var count = 0.0;
    while start < end {
        var stop = start;
        while stop < end && !(es.vt[stop].t == VT_CHAR && es.vt[stop].s == ',') { stop += 1; }
        let limit = css_mix_limit(es, start, stop);
        let v, _i = css_calc_sum(es, start, limit, fs, base);
        if limit == stop { missing += v; count += 1.0; }
        else {
            var w = css_calc_tok(es, es.vt[limit], fs, 100.0);
            if !(w > 0.0) { w = 0.0; }
            if w > 100.0 { w = 100.0; }
            if w > 0.0 { weighted += v * w; total += w; }
        }
        start = stop + 1;
    }
    es.vt.resize(mark);
    if total >= 100.0 { return weighted / total; }
    if count > 0.0 { weighted += missing * (100.0 - total) / count; }
    return weighted / 100.0;
}
// Constants like infinity and NaN are also identifiers. Only these four
// keywords introduce an optional rounding strategy before the first sum.
fn css_round_strategy(es: const Es&, t: VTok) -> i64 {
    if t.t != VT_IDENT { return -1; }
    if str_eq_ascii(es, t.s, "nearest") { return 0; }
    if str_eq_ascii(es, t.s, "up") { return 1; }
    if str_eq_ascii(es, t.s, "down") { return 2; }
    if str_eq_ascii(es, t.s, "to-zero") { return 3; }
    return -1;
}
recursive fn css_calc_tok(es: Es&, t: VTok, fs: f64, base: f64) -> f64 {
    if t.t == VT_NUM { return t.a; }
    if t.t == VT_DIM {
        if t.s == U_PCT { return t.a * base / 100.0; }
        // The canonical resolution in an image-set calculation is dppx.
        if t.s < 0 {
            let k = cq_resolution(es, t);
            if k > 0.0 { return t.a * k; }
        }
        // angles are in degrees; times are in seconds
        if css_angle(t.s) { es.calc_turn = true; return css_degrees(t); }
        if t.s == U_S { return t.a; }
        if t.s == U_MS { return t.a / 1000.0; }
        return css_abs_px(es, t.a, t.s, fs);
    }
    if t.t == VT_IDENT {
        if chan_has(es, t.s) { return chan_at(es, t.s); }
        if str_eq_ascii(es, t.s, "size") { return es.cx_size; }
        if str_eq_ascii(es, t.s, "e") { return 2.718281828459045; }
        if str_eq_ascii(es, t.s, "pi") { return 3.141592653589793; }
        if str_eq_ascii(es, t.s, "infinity") { return 1.0 / (t.a * 0.0); }
        if str_eq_ascii(es, t.s, "nan") { return (t.a * 0.0) / (t.a * 0.0); }
        if str_eq_ascii(es, t.s, "-infinity") { return 0.0 - 1.0 / (t.a * 0.0); }
        return 0.0;
    }
    if t.t != VT_FUNC { return 0.0; }
    let f = css_math_at(es, t.s);
    if f == 22 || f == 23 { es.node_dependent = true; return css_sibling(es, f == 22); }
    if f == 25 { return css_random_eval_tok(es, t, fs, base); }
    if f == 26 { return css_mix_eval(es, t, fs, base); }
    let turn = es.calc_turn;
    es.calc_turn = false;
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    // comma-separated sums
    var n: i64 = 0;
    var r = 0.0;
    var lo = 0.0;
    var by = 1.0;
    var how: i64 = 0; // of round(): nearest, up, down, to zero
    var i = mark;
    var third = 0.0;
    var open = false; // progress() unclamped
    if f == 24 && i < end && es.vt[i].t == VT_IDENT && str_eq_ascii(es, es.vt[i].s, "no-clamp") { open = true; i += 1; }
    var basis = base;
    if f == 24 {
        // A ratio between percentages is independent of the containing
        // block. Scaling all three by a zero width would erase the range.
        // Keep the layout basis for mixed lengths and nested functions.
        for j in i..end {
            let arg = es.vt[j];
            if arg.t == VT_NUM || arg.t == VT_CHAR { continue; }
            if arg.t != VT_DIM || arg.s != U_PCT { basis = base; break; }
            basis = 100.0;
        }
    }
    if f == 5 && i < end {
        let strategy = css_round_strategy(es, es.vt[i]);
        if strategy >= 0 { how = strategy; i += 2; }
    }
    while i < end {
        // an end left open
        if f == 4 && es.vt[i].t == VT_IDENT && str_eq_ascii(es, es.vt[i].s, "none") { if n == 0 { lo = -1.0e300; r = lo; } n += 1; i += 2; continue; }
        let v, k = css_calc_sum(es, i, end, fs, basis);
        if n == 0 { r = v; lo = v; if f == 17 { r = v * v; } }
        else if f == 4 { if n == 1 { r = v; } else { r = css_least_of(r, v); } }
        else if f == 2 { r = css_least_of(r, v); }
        else if f == 3 { r = -css_least_of(-r, -v); }
        else if f == 17 { r += v * v; }
        else if n == 2 { third = v; }
        else { by = v; }
        n += 1;
        i = k + 1;
    }
    es.vt.resize(mark);
    if f == 4 { r = -css_least_of(-lo, -r); }
    let angle = es.calc_turn;
    es.calc_turn = turn || (f < 8 && angle) || (f >= 11 && f <= 14);
    let deg = 180.0 / 3.141592653589793;
    var rad = r;
    if angle { rad = r / deg; }
    match f {
        5 => {
            if by == 0.0 || r - r != 0.0 && by - by != 0.0 { return (by * 0.0) / (by * 0.0); }
            if r - r != 0.0 { return r; }
            if by - by != 0.0 {
                if by != by { return by; }
                if how == 1 && r > 0.0 { return abs_f(by); }
                if how == 2 && r < 0.0 { return -abs_f(by); }
                return r * 0.0;
            }
            let s = abs_f(by);
            let q = r / s;
            if how == 1 { return ceil_f(q) * s; }
            if how == 2 { return floor(q) * s; }
            if how == 3 { if q < 0.0 { return ceil_f(q) * s; } return floor(q) * s; }
            let nearest = floor(q + 0.5) * s;
            // The sign is observable inside a larger calculation, e.g.
            // 1 / sign(round(-1em, 40px)) before the final range clamp.
            if nearest == 0.0 { return r * 0.0; }
            return nearest;
        },
        6 => {
            // mod() takes the divisor's sign, even for an exact multiple.
            // With an infinite divisor opposite signs yield NaN.
            let rem = fmod(r, by);
            if by - by != 0.0 {
                if (r < 0.0 || is_neg_zero(r)) != (by < 0.0) { return 0.0 / 0.0; }
                return rem;
            }
            if rem == 0.0 { return by * 0.0; }
            if (rem < 0.0) != (by < 0.0) { return rem + by; }
            return rem;
        },
        7 => { return fmod(r, by); },
        8 => { return m_sin(rad); },
        9 => { return m_cos(rad); },
        10 => { return m_tan(rad); },
        11 => { return m_asin(r) * deg; },
        12 => { return m_acos(r) * deg; },
        13 => { return m_atan(r) * deg; },
        14 => { return m_atan2(r, by) * deg; },
        15 => { if r != r { return r; } return m_pow(r, by); },
        16 => { return sqrt(r); },
        17 => { return sqrt(r); },
        18 => { if n > 1 { if by <= 0.0 || by == 1.0 || r != r || by != by { return 0.0 / 0.0; } if r == 1.0 { return 0.0; } return m_log(r) / m_log(by); } return m_log(r); },
        19 => { return m_exp(r); },
        20 => { if r == 0.0 { return 0.0; } return abs_f(r); },
        24 => {
            if by == third {
                if !open || r == by { return 0.0; }
                return (r - by) / 0.0;
            }
            let q = (r - by) / (third - by);
            if open { return q; }
            return max(0.0, min(1.0, q));
        },
        21 => { if r > 0.0 { return 1.0; } if r < 0.0 { return -1.0; } return r; },
        _ => {},
    }
    return r;
}
// The least of two, or NaN when either is.
fn css_least_of(a: f64, b: f64) -> f64 { if a != a { return a; } if b != b { return b; } return min(a, b); }
// sibling-index() or sibling-count() of the element at hand.
fn css_sibling(es: const Es&, index: bool) -> f64 {
    if es.cur_host >= 0 { return 1.0; }
    let n = es.cx_node;
    if n < 0 { return 1.0; }
    let p = es.nodes[n].parent;
    if p < 0 { return 1.0; }
    var at: i64 = 0;
    var k: i64 = 0;
    var c = es.nodes[p].first;
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT { k += 1; if c == n { at = k; } }
        c = es.nodes[c].next;
    }
    if index { return at as f64; }
    return k as f64;
}
recursive fn css_calc_sum(es: Es&, i0: i64, end: i64, fs: f64, base: f64) -> f64, i64 {
    var i = i0;
    var sum = 0.0;
    var sign = 1.0;
    loop {
        let v, k = css_calc_product(es, i, end, fs, base);
        if i == i0 { sum = v; } else { sum += sign * v; }
        i = k;
        if i >= end { break; }
        let t = es.vt[i];
        if t.t == VT_CHAR && t.s == ',' { break; }
        if t.t == VT_CHAR && (t.s == '+' || t.s == '-') { sign = 1.0; if t.s == '-' { sign = -1.0; } i += 1; continue; }
        if t.t == VT_NUM || t.t == VT_DIM { sign = 1.0; continue; }
        break;
    }
    return sum, i;
}
recursive fn css_calc_product(es: Es&, i0: i64, end: i64, fs: f64, base: f64) -> f64, i64 {
    var i = i0;
    var r = 0.0;
    if i >= end { return 0.0, i; }
    var v, k = css_calc_unit(es, i, end, fs, base);
    r = v;
    i = k;
    while i < end && es.vt[i].t == VT_CHAR && (es.vt[i].s == '*' || es.vt[i].s == '/') {
        let op = es.vt[i].s;
        let w, k2 = css_calc_unit(es, i + 1, end, fs, base);
        if op == '*' { r = r * w; } else { r = r / w; }
        i = k2;
    }
    return r, i;
}
recursive fn css_calc_unit(es: Es&, i: i64, end: i64, fs: f64, base: f64) -> f64, i64 {
    if i >= end { return 0.0, end; }
    let t = es.vt[i];
    if t.t == VT_CHAR && t.s == '(' {
        let v, k = css_calc_sum(es, i + 1, end, fs, base);
        var j = k;
        while j < end && !(es.vt[j].t == VT_CHAR && es.vt[j].s == ')') { j += 1; }
        return v, j + 1;
    }
    if t.t == VT_CHAR && t.s == '-' { let v, k = css_calc_unit(es, i + 1, end, fs, base); return -v, k; }
    return css_calc_tok(es, t, fs, base), i + 1;
}

// Evaluate from the innermost basis outwards. Only the calculation for
// this level can see its result as 'size'. Postpone rounding and clamping
// until the entire expression has been evaluated.
recursive fn css_size_eval(es: Es&, t: VTok, size: f64, fs: f64, base: f64) -> f64 {
    let m = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    var sep = m;
    while sep < end && !(es.vt[sep].t == VT_CHAR && es.vt[sep].s == ',') { sep += 1; }
    if sep <= m || sep + 1 >= end { es.vt.resize(m); return 0.0; }
    let first = es.vt[m];
    var value = size;
    if sep == m + 1 && first.t == VT_FUNC && str_eq_ascii(es, first.s, "calc-size") {
        value = css_size_eval(es, first, size, fs, base);
    } else if first.t != VT_IDENT || sep > m + 1 {
        let basis, _i = css_calc_sum(es, m, sep, fs, base);
        value = basis;
    }
    let was = es.cx_size;
    es.cx_size = value;
    let result, _j = css_calc_sum(es, sep + 1, end, fs, base);
    es.cx_size = was;
    es.vt.resize(m);
    return result;
}
fn css_size_used(es: Es&, st: i64, v: CVal, size: f64, base: f64) -> f64 {
    es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
    let fs = fs_for(es, st);
    let s = es.strs[v.s];
    let m = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    let result = css_size_eval(es, es.vt[m], size, fs, max(base, 0.0));
    es.vt.resize(m);
    return floor(max(0.0, css_finite(result)) * 64.0) / 64.0;
}

// ------------------------------------------------------------ computed style
fn sv(es: const Es&, st: i64, p: i64) -> CVal { return es.cvals[es.styles[st].values + p]; }
fn s_kw(es: const Es&, st: i64, p: i64) -> i64 { let v = es.cvals[es.styles[st].values + p]; if v.k == CV_KW { return v.s; } return -1; }
fn s_px(es: const Es&, st: i64, p: i64) -> f64 { return es.cvals[es.styles[st].values + p].a; }
fn s_auto(es: const Es&, st: i64, p: i64) -> bool { let v = es.cvals[es.styles[st].values + p]; return v.k != CV_LEN && v.k != CV_CALC && v.k != CV_SIZE; }
// Length with percentages of `base`; keywords are 0.
fn s_len_raw(es: Es&, st: i64, p: i64, base: f64) -> f64 {
    let v = es.cvals[es.styles[st].values + p];
    var r = 0.0;
    if v.k == CV_LEN { r = v.a + v.b * base / 100.0; }
    else if v.k == CV_CALC { es.cx_st = st; es.cx_lh = st; es.cx_zoom = st_zoom(es, st); es.cx_node = es.styles[st].node; r = css_calc(es, v.s, v.a, base); }
    else { return 0.0; }
    return r;
}
fn s_len(es: Es&, st: i64, p: i64, base: f64) -> f64 {
    // A percentage of spacing is of the element's own font size.
    if p == X_LETTER_SPACING || p == X_WORD_SPACING { return s_len_raw(es, st, p, s_fs(es, st)); }
    let r = s_len_raw(es, st, p, base);
    // LayoutUnit truncates each margin, padding, size and inset toward
    // zero before box edges are added. Keep paint and font values precise.
    if p >= X_MARGIN_TOP && p <= X_LEFT {
        if r < 0.0 { return ceil(r * 64.0) / 64.0; }
        return floor(r * 64.0) / 64.0;
    }
    return r;
}
fn s_pct(es: const Es&, st: i64, p: i64) -> bool { let v = es.cvals[es.styles[st].values + p]; return (v.k == CV_LEN && (v.b != 0.0 || v.s == 1 || p == X_TEXT_INDENT && v.s > 1 && (v.s & 1) != 0)) || (v.k == CV_CALC && v.b != 0.0) || (v.k == CV_SIZE && v.b == SIZE_PERCENT as f64); }
// The font size of a style whose lengths are about to be told.
fn fs_for(es: Es&, st: i64) -> f64 { es.cx_zoom = st_zoom(es, st); return es.cvals[es.styles[st].values + X_FONT_SIZE].a; }
fn s_fs(es: const Es&, st: i64) -> f64 { return es.cvals[es.styles[st].values + X_FONT_SIZE].a; }
fn s_num(es: const Es&, st: i64, p: i64, d: f64) -> f64 { let v = es.cvals[es.styles[st].values + p]; if v.k == CV_NUM { return v.a; } return d; }
fn s_color(es: Es&, st: i64, p: i64) -> i64 {
    let v = es.cvals[es.styles[st].values + p];
    if v.k == CV_COLOR { return cv_rgba(v); }
    if v.k == CV_STR { let cur = s_color_own(es, st); return col_text(es, v.s, cur, st); }
    if v.k == CV_KW && v.s == W_CURRENTCOLOR && p != X_COLOR { return s_color_own(es, st); }
    return 0;
}
fn s_color_own(es: Es&, st: i64) -> i64 { let v = es.cvals[es.styles[st].values + X_COLOR]; if v.k == CV_COLOR { return cv_rgba(v); } if v.k == CV_STR { return col_text(es, v.s, 255, st); } return 255; }

// Style parent in the flat tree: shadow children hang off the host.
fn style_parent(es: const Es&, n: i64) -> i64 {
    let p = es.nodes[n].parent;
    if p < 0 { return -1; }
    if es.nodes[p].kind == NK_FRAGMENT { return nd_host(es, p); }
    if es.nodes[p].kind == NK_ELEMENT { return p; }
    return -1;
}

// On a full cascade the old rule and selector indices have no readers.
// Keep the browser sheet, then rebuild author rules from the actual
// document, including its shadow roots and adopted sheets. Other realms
// take this same full path the next time their document is shown.
fn discard_author_sheets(es: Es&) {
    let keep = if es.ua_quirks >= 0 { es.ua_quirks } else { es.ua_sheet };
    let ua = es.sheets[keep];
    es.sheets.resize(keep + 1);
    es.sheet_by_str.clear();
    es.sheet_units = 0;
    es.rules.resize(ua.first + ua.n);
    es.lazy_decls.clear();
    es.starting_rules.clear();
    es.layer_uses.resize(ua.uses + ua.nuses);
    es.named_rules.resize(ua.named + ua.nnamed);
    es.css_regs.resize(ua.regs + ua.nregs);
    es.css_funcs.resize(ua.funcs + ua.nfuncs);
    es.css_fparams.resize(ua.fparams + ua.nfparams);
    es.css_fonts.resize(ua.fonts + ua.nfonts);
    es.layers.resize(es.ua_layers);
    es.conts.resize(es.ua_conts);
    es.scopes.resize(es.ua_scopes);
    es.sel.resize(es.ua_selectors);
    es.sel_cache.clear();
    es.sel_names.clear();
    // Declarations share storage with inline styles. The next collection
    // will keep spans still used by either kind of owner.
    es.inline_next = 0;
}

// Bring computed styles up to date with the DOM.
fn style_update(es: Es&) {
    if es.style_ver == es.dom_ver { return; }
    let prev_style_ver = es.style_ver;
    es.style_ver = es.dom_ver;
    // Image IDs stay stable for outstanding callbacks. Periodically
    // rediscover URLs in a full cascade, including pseudo elements and
    // SVG images. Partial walks alone cannot prove a resource is unused.
    var sweep_images = false;
    let decoded = es.css_decode_bytes.get(es.doc);
    if decoded {
        // A short tree is cheap to trace and may replace its entire set
        // of backgrounds each frame. Keep the larger batch on long pages.
        let budget = if es.nodes.len <= 128 { 1048576 } else { 4194304 };
        if decoded >= budget && !es.cq_again {
            sweep_images = true;
            es.sd_full = true;
            es.css_decode_bytes.remove(es.doc);
            es.css_img_seen.clear();
            for i in es.cssi.len {
                if es.cssi[i].doc == es.doc { es.cssi[i].used = false; }
            }
        }
    }
    if es.cq_again {
        // what moves is told from the style before this one was begun
        es.css_moves.resize(es.css_moves_at);
        es.css_base.clear();
        es.css_base.append(es.css_base_was[..]);
        for i in es.css_held.len { es.css_held[i] = i < es.css_held_was.len && es.css_held_was[i]; }
        es.css_base.resize(es.css_held.len * NX, CVal {});
    } else {
        es.css_moves_at = es.css_moves.len;
        if es.cq_used {
            es.css_base_was.clear();
            es.css_base_was.append(es.css_base[..]);
            es.css_held_was.clear();
            for x in es.css_held { es.css_held_was.push(x); }
        }
        // Start with the last measured sizes. If layout finds a change,
        // cq_again will run the full cascade with the new measurements.
        // A partial restyle appends an entire NX-value row per target.
        // On animated pages bound the extra computed-value space for small
        // documents well below 2 MiB before reusing buffers on a full pass.
        let small_motion = es.css_motion && es.nodes.len <= 256;
        let extra = if small_motion { 512 } else { 4000 };
        let extra_rows = if small_motion { 192 } else { 4000 };
        let cval_mult = if small_motion { 2 } else { 4 };
        if !es.sd_full && es.ua_sheet >= 0 && es.root_st >= 0 &&
            es.styles.len < es.sd_styles * 3 + extra &&
            es.cvals.len < es.sd_cvals * cval_mult + extra_rows * NX {
            style_partial(es, prev_style_ver == es.layout_ver);
            if es.any_parts { groups_changed(es); }
            return;
        }
    }
    es.has_vt_rule = false;
    es.layout_struct_dirty = true;
    es.act.clear();
    es.rule_stale = true;
    es.css_seq = 0;
    for i in es.layers.len { es.layers[i].seq = -1; }
    // Keep anonymous symbols() entries, but drop counter styles from the previous sheets.
    for i in es.named_use {
        let f = es.named_rules[i];
        if f.counter { es.cstyles.remove(f.name); }
    }
    es.named_use.clear();
    es.named_roots.clear();
    // A CSS-connected face is unavailable until its sheet and media match.
    for w, i in es.web_fonts {
        if w.live && w.owner >= 0 && w.realm == es.shown { es.web_fonts[i].layer = -2; }
    }
    es.reg_use.clear();
    es.func_use.clear();
    es.func_roots.clear();
    if es.ua_sheet < 0 { css_init(es); }
    let recycle = !es.cq_again && (es.sheets.len > es.sheet_limit ||
        es.sheet_units > es.sheet_unit_limit || es.sel.len > es.selector_limit);
    if recycle { discard_author_sheets(es); }
    css_activate(es, es.ua_sheet, 0, -1);
    if es.has_math { css_activate(es, es.ua_math, 0, -1); }
    if es.doc_quirks && es.ua_quirks >= 0 { css_activate(es, es.ua_quirks, 0, -1); }
    css_collect(es, es.doc);
    if es.adopted >= 0 { let sh = css_sheet(es, es.adopted, es.doc); css_activate(es, sh, 1, es.doc); }
    if recycle {
        // Leave headroom for large documents with many live sheets.
        es.sheet_limit = es.sheets.len + max(256, es.sheets.len);
        es.selector_limit = es.sel.len + max(65536, es.sel.len);
        es.sheet_unit_limit = es.sheet_units + max(524288, es.sheet_units);
    }
    if es.layers.len > 0 { css_layer_order(es, -1, 0); }
    for w, i in es.web_fonts {
        if !w.live || w.owner < 0 || w.realm != es.shown { continue; }
        let priority = if w.layer == -2 { -1 } else { css_layer_at(es, w.layer) };
        if priority != w.priority { es.web_fonts[i].priority = priority; es.face_of.clear(); font_cache_gen += 1; }
    }
    css_named_rules(es);
    // A partial pass appends to cvals, so its previous styles are still
    // there on the first container retry. Later retries reuse this copy.
    if es.css_motion {
        if !es.cq_again { remember_values(es); }
        if !es.cq_again || es.sd_inc { freeze_values(es); }
    } else {
        es.css_prev.clear();
    }
    es.flow_ver = -1;
    es.sd_inc = false;
    es.sd_full = false;
    for n in es.sd_nodes { es.nodes[n].sdirty = 0; }
    es.sd_nodes.resize(0);
    if es.css_motion {
        if es.css_told {
            es.css_told = false;
            es.told_vars.clear();
            es.told_vars.append(es.cvars[..]);
            es.told_styles.clear();
            es.told_styles.append(es.styles[..]);
            es.told_pseudo.clear();
            for i in es.nodes.len {
                let st = es.nodes[i].style;
                es.nodes[i].style_told = st;
                if st >= 0 && es.styles[st].extra >= 0 {
                    for part in 1..MOTION_PARTS {
                        let ps = motion_style(es, i, part);
                        if ps >= 0 { es.told_pseudo.insert(motion_key(i, part), ps); }
                    }
                }
            }
        }
        es.told_same_arena = false;
        es.told_changed.clear();
    } else {
        es.css_told = true;
        es.told_same_arena = false;
        es.told_changed.clear();
        es.told_vars.clear();
        es.told_styles.clear();
        es.told_pseudo.clear();
    }
    es.shared_at.clear();
    es.shared_styles.clear();
    es.shared_rules.clear();
    es.sh_cache_gen += 1;
    es.styles.clear();
    es.style_ext.clear();
    es.motion_values.clear();
    es.motion_base.clear();
    style_row_gen += 1;
    font_cache_gen += 1;
    es.feats_used = false;
    es.feat_of.clear();
    es.font_axes.clear();
    es.caps_st.clear();
    es.group_caption_styles.clear();
    es.cvals.clear();
    es.cvars.clear();
    es.root_vars = -1;
    es.root_var_at.clear();
    es.style_pes.clear();
    es.hi_measured = -1;
    es.hi_cached.clear();
    es.hi_styles.clear();
    css_registered(es);
    for i in es.nodes.len { es.nodes[i].style = -1; }
    es.css_moving.clear();
    es.css_easing.clear();
    es.css_discrete = false;
    es.root_fs = 16.0;
    es.root_st = -1;
    es.font_unit_used = false;
    es.inh_used0 = 0; es.inh_used1 = 0; es.inh_used2 = 0; es.inh_used3 = 0;
    if es.rule_stale { css_index(es); }
    cls_cache_gen += 1;
    cur_style_root = es.doc;
    let sh_base = !sweep_images && !tag_rf_over && !cls_rf_over &&
        !es.doc_quirks && es.hover < 0 && es.pressed < 0 && es.forced_pseudo.count == 0 &&
        es.tops.len == 0 && !es.pseudo_motion && !es.cq_used && es.funcs.count == 0 &&
        es.ua_sheet >= 0 && es.act.len > 0 && !es.any_parts;
    el_sh_active = sh_base;
    el_sh_mode = if sh_base { 2 } else { 0 };
    psig_next = 2;
    style_tree_sig(es, es.doc, 0);
    el_sh_active = false;
    if es.vts.len > 0 { style_transitions(es, true); }
    el_sh_mode = 0;
    es.sh_track_impure = false;
    cur_style_root = -1;
    if sweep_images {
        for i in es.cssi.len {
            let c = es.cssi[i];
            if c.doc == es.doc && !c.used && c.img >= 0 {
                // Only completed raster loads can be recycled. Pending
                // imageGot callbacks still own their original indices.
                css_release_image(es, i);
            }
        }
    }
    es.sd_styles = es.styles.len;
    es.sd_cvals = es.cvals.len;
    if !es.cq_used { es.css_prev.clear(); }
    es.vt.clear();
    es.rule_cand.clear();
    es.mlist.clear();
    es.mkeys.clear();
    es.mroots.clear();
    es.mhosts.clear();
    es.ilist.clear();
    es.ikeys.clear();
    es.hints.clear();
    es.cx_st = -1;
    es.cx_lh = -1;
    es.cx_zoom = 1.0;
    es.realms[es.shown].styled_ver = max(es.render_all, es.realms[es.shown].render_ver);
    if es.any_parts { groups_changed(es); }
}
// Styles that may depend on the sizes of containers.
fn style_now(es: Es&) { if es.cq_used { layout_update(es); } style_update(es); if es.cq_used { layout_update(es); } }
// The custom properties that are registered, and their initial values.
fn css_registered(es: Es&) {
    es.regs.clear();
    es.reg_at.clear();
    for j in es.reg_use.len + es.reg_js.len {
        var r = CssReg { name: 0, syntax: 0, inherits: false, initial: -1 };
        var js = j >= es.reg_use.len;
        if js { r = es.reg_js[j - es.reg_use.len]; } else { r = es.css_regs[es.reg_use[j]]; }
        let at = dict_or(es.reg_at, r.name, -1);
        if at >= 0 {
            let l0 = css_layer_at(es, es.regs[at].layer);
            let l1 = css_layer_at(es, r.layer);
            if js || l1 >= l0 { es.regs[at] = r; }
            continue;
        }
        es.reg_at.insert(r.name, es.regs.len);
        es.regs.push(r);
    }
    for i in es.regs.len {
        let r = es.regs[i];
        if r.initial < 0 { continue; }
        if css_has_random_any(es, r.initial) {
            if !str_eq_ascii(es, r.syntax, "*") { es.reg_at.remove(r.name); }
            continue;
        }
        let v = reg_value(es, -1, r.initial, r.syntax);
        if v < 0 {
            if !str_eq_ascii(es, r.syntax, "*") { es.reg_at.remove(r.name); }
            continue;
        }
        es.cvars.push(CssVar { name: r.name as i32, val: v as i32, next: -1, lev: 0, how: 3 });
        es.regs[i].slot = es.cvars.len - 1;
    }
}
fn str_lower_ascii(es: Es&, s: i64) -> i64 {
    let x = es.strs[s];
    let u0 = es.units.len;
    for k in x.start..(x.start + x.len) { es.units.push(ascii_lower(es.units[k] as i64) as! u16); }
    return str_from_tail(es, u0);
}
// Parse a single <syntax-component> starting at sp.pos; returns canonical string or -1.
fn css_func_parse_comp(es: Es&, sp: SelP&, end: i64) -> i64 {
    sp_ws(es, sp);
    if sp.pos >= end { return -1; }
    let u0 = es.units.len;
    var is_tlist = false;
    if es.units[sp.pos] as i64 == '<' {
        let p0 = sp.pos + 1;
        var p = p0;
        while p < end && es.units[p] as i64 != '>' && !is_css_space(es.units[p] as i64) { p += 1; }
        if p == p0 || p >= end || es.units[p] as i64 != '>' { return -1; }
        if !syntax_known(es, p0, p) { return -1; }
        if css_is(es.units[p0..p], "transform-list") { is_tlist = true; }
        es.units.push('<' as u16);
        for k in p0..p { es.units.push(ascii_lower(es.units[k] as i64) as! u16); }
        es.units.push('>' as u16);
        sp.pos = p + 1;
    } else {
        let w = sp_ident(es, sp, false);
        if w < 0 { return -1; }
        let wl = intern(es, str_lower_ascii(es, w));
        if wl == W_INITIAL || wl == W_INHERIT || wl == W_UNSET || css_reverts(wl) || str_eq_ascii(es, wl, "default") { return -1; }
        units_add(es, w);
    }
    if sp.pos < end && (es.units[sp.pos] as i64 == '+' || es.units[sp.pos] as i64 == '#') {
        if is_tlist { es.units.resize(u0); return -1; }
        es.units.push(es.units[sp.pos]);
        sp.pos += 1;
    }
    return str_from_tail(es, u0);
}
// Parse <css-type> = <syntax-component> | type( <syntax> ).
fn css_func_parse_type(es: Es&, sp: SelP&, end: i64) -> i64 {
    sp_ws(es, sp);
    if sp.pos >= end { return -1; }
    let save = sp.pos;
    let w = sp_ident(es, sp, true);
    if w >= 0 && str_eq_ascii(es, w, "type") && sp.pos < end && es.units[sp.pos] as i64 == '(' {
        let close = css_scan(es, sp.pos + 1, end, ')', -1, -1);
        if close >= end { return -1; }
        var isp = SelP { pos: sp.pos + 1, end: close };
        sp_ws(es, isp);
        if isp.pos >= close { return -1; }
        if es.units[isp.pos] as i64 == '*' {
            isp.pos += 1;
            sp_ws(es, isp);
            if isp.pos != close { return -1; }
            sp.pos = close + 1;
            return css_ascii(es, "*");
        }
        var parts: i64[>..] = [];
        loop {
            let c = css_func_parse_comp(es, isp, close);
            if c < 0 { return -1; }
            parts.push(c);
            sp_ws(es, isp);
            if isp.pos >= close { break; }
            if es.units[isp.pos] as i64 != '|' { return -1; }
            isp.pos += 1;
            sp_ws(es, isp);
            if isp.pos >= close { return -1; }
        }
        sp.pos = close + 1;
        if parts.len == 1 { return parts[0]; }
        let u0 = es.units.len;
        for part, idx in parts {
            if idx > 0 { units_ascii(es, " | "); }
            units_add(es, part);
        }
        return str_from_tail(es, u0);
    }
    sp.pos = save;
    return css_func_parse_comp(es, sp, end);
}
fn css_function(es: Es&, lo: i64, hi: i64, body_lo: i64, body_hi: i64, media: i64, layer: i64) {
    var sp = SelP { pos: lo, end: hi };
    sp_ws(es, sp);
    let name = sp_ident(es, sp, false);
    if name < 0 || !str_starts_ascii(es, name, "--") || es.strs[name].len <= 2 { return; }
    if sp.pos >= hi || es.units[sp.pos] as i64 != '(' { return; }
    let close = css_scan(es, sp.pos + 1, hi, ')', -1, -1);
    if close >= hi { return; }
    let p0 = es.css_fparams.len;
    var p = css_skip(es, sp.pos + 1, close);
    if p < close {
        loop {
            let comma = css_scan(es, p, close, ',', -1, -1);
            var psp = SelP { pos: p, end: comma };
            sp_ws(es, psp);
            let pname = sp_ident(es, psp, false);
            if pname < 0 || !str_starts_ascii(es, pname, "--") || es.strs[pname].len <= 2 { es.css_fparams.resize(p0); return; }
            sp_ws(es, psp);
            var psyn = css_ascii(es, "*");
            if psp.pos < comma && es.units[psp.pos] as i64 != ':' {
                psyn = css_func_parse_type(es, psp, comma);
                if psyn < 0 { es.css_fparams.resize(p0); return; }
                sp_ws(es, psp);
            }
            var pdef: i64 = -1;
            if psp.pos < comma {
                if es.units[psp.pos] as i64 != ':' { es.css_fparams.resize(p0); return; }
                let d0 = css_skip(es, psp.pos + 1, comma);
                var d1 = comma;
                while d1 > d0 && is_css_space(es.units[d1 - 1] as i64) { d1 -= 1; }
                if d0 >= d1 || !css_value_sound(es, d0, d1) || css_scan(es, d0, d1, ';', '!', -1) < d1 { es.css_fparams.resize(p0); return; }
                pdef = css_text(es, d0, d1);
            }
            es.css_fparams.push(CssFuncParam { name: intern(es, pname), syntax: psyn, def: pdef });
            if comma >= close { break; }
            p = comma + 1;
        }
    }
    sp.pos = close + 1;
    sp_ws(es, sp);
    var ret_syn = css_ascii(es, "*");
    if sp.pos < hi {
        let rw = sp_ident(es, sp, true);
        if rw < 0 || !str_eq_ascii(es, rw, "returns") { es.css_fparams.resize(p0); return; }
        ret_syn = css_func_parse_type(es, sp, hi);
        if ret_syn < 0 { es.css_fparams.resize(p0); return; }
        sp_ws(es, sp);
        if sp.pos < hi { es.css_fparams.resize(p0); return; }
    }
    let body = css_text(es, body_lo, body_hi);
    es.css_funcs.push(CssFunc { name: intern(es, name), p0: p0, pn: es.css_fparams.len - p0, ret_syntax: ret_syn, body: body, media: media, layer: layer });
}
fn css_transform_fn_name(es: const Es&, s: i64) -> bool {
    return str_eq_ascii(es, s, "translate") || str_eq_ascii(es, s, "translatex") || str_eq_ascii(es, s, "translatey") ||
        str_eq_ascii(es, s, "translatez") || str_eq_ascii(es, s, "translate3d") || str_eq_ascii(es, s, "scale") ||
        str_eq_ascii(es, s, "scalex") || str_eq_ascii(es, s, "scaley") || str_eq_ascii(es, s, "scalez") ||
        str_eq_ascii(es, s, "scale3d") || str_eq_ascii(es, s, "rotate") || str_eq_ascii(es, s, "rotatex") ||
        str_eq_ascii(es, s, "rotatey") || str_eq_ascii(es, s, "rotatez") || str_eq_ascii(es, s, "rotate3d") ||
        str_eq_ascii(es, s, "skew") || str_eq_ascii(es, s, "skewx") || str_eq_ascii(es, s, "skewy") ||
        str_eq_ascii(es, s, "matrix") || str_eq_ascii(es, s, "matrix3d") || str_eq_ascii(es, s, "perspective");
}
fn css_image_fn_name(es: const Es&, s: i64) -> bool {
    return str_eq_ascii(es, s, "url") || str_eq_ascii(es, s, "src") || str_eq_ascii(es, s, "linear-gradient") ||
        str_eq_ascii(es, s, "radial-gradient") || str_eq_ascii(es, s, "conic-gradient") ||
        str_eq_ascii(es, s, "repeating-linear-gradient") || str_eq_ascii(es, s, "repeating-radial-gradient") ||
        str_eq_ascii(es, s, "repeating-conic-gradient") || str_eq_ascii(es, s, "image-set") ||
        str_eq_ascii(es, s, "-webkit-image-set") || str_eq_ascii(es, s, "cross-fade") || str_eq_ascii(es, s, "image");
}
// The value that text computes to as a custom property of a syntax, or -1
// when it isn't of it. Style st is whose it is.
fn reg_value_single(es: Es&, st: i64, text: i64, kind: i64) -> i64 {
    let s = es.strs[text];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    let n = es.vt.len - mark;
    if kind == 15 {
        if n == 0 { es.vt.resize(mark); return -1; }
        var ok = true;
        for j in n {
            let tj = es.vt[mark + j];
            if tj.t != VT_FUNC || !css_transform_fn_name(es, tj.s) { ok = false; break; }
        }
        es.vt.resize(mark);
        if !ok { return -1; }
        if css_has_random(es, text) { return css_random_fix_expr(es, st, text); }
        return text;
    }
    if n != 1 { es.vt.resize(mark); return -1; }
    let t = es.vt[mark];
    es.vt.resize(mark);
    if kind == 7 {
        let v = css_value(es, t, 'c');
        if v.k == CV_NONE { return -1; }
        if v.k != CV_COLOR {
            if css_has_random(es, text) {
                let prev_node = es.cx_node; let prev_st = es.cx_st; let prev_lh = es.cx_lh;
                if st >= 0 { es.cx_node = es.styles[st].node; es.cx_st = st; es.cx_lh = st; }
                let cur = if st >= 0 { s_color_own(es, st) } else { 0x000000FF };
                let rgba = col_text(es, text, cur, st);
                es.cx_node = prev_node; es.cx_st = prev_st; es.cx_lh = prev_lh;
                let u0 = es.units.len;
                css_units_color(es, rgba);
                return str_from_tail(es, u0);
            }
            return text;
        }
        let u0 = es.units.len;
        css_units_color(es, cv_rgba(v));
        return str_from_tail(es, u0);
    }
    if kind == 10 { return if t.t == VT_STR { text } else { -1 }; }
    if kind == 11 {
        if t.t != VT_IDENT || t.s == W_INHERIT || t.s == W_INITIAL || t.s == W_UNSET || css_reverts(t.s) || str_eq_ascii(es, t.s, "default") { return -1; }
        return text;
    }
    if kind == 12 { return if t.t == VT_FUNC && (str_eq_ascii(es, t.s, "url") || str_eq_ascii(es, t.s, "src")) { text } else { -1 }; }
    if kind == 13 {
        if !(t.t == VT_FUNC && css_image_fn_name(es, t.s)) { return -1; }
        return if css_has_random(es, text) { css_random_fix_expr(es, st, text) } else { text };
    }
    if kind == 14 {
        if !(t.t == VT_FUNC && css_transform_fn_name(es, t.s)) { return -1; }
        return if css_has_random(es, text) { css_random_fix_expr(es, st, text) } else { text };
    }
    var x = t.a;
    var pct = t.t == VT_DIM && t.s == U_PCT;
    let math = t.t == VT_FUNC && css_is_math(es, t.s);
    if math {
        let dim = cq_dimension(es, t);
        if kind == 1 && dim != CQ_LENGTH { return -1; }
        if kind == 2 && dim != CQ_LENGTH && dim != CQ_PERCENT && dim >= 0 { return -1; }
        if kind == 3 && dim != CQ_PERCENT { return -1; }
        if (kind == 4 || kind == 5) && dim != CQ_NUMBER { return -1; }
        if kind == 6 && dim != CQ_ANGLE { return -1; }
        if kind == 8 && dim != CQ_TIME { return -1; }
        if kind == 9 && dim != CQ_RES { return -1; }
        for i in t.lo..t.hi { if es.units[i] as i64 == '%' { pct = true; } }
    }
    if pct && kind != 2 && kind != 3 { return -1; }
    if kind == 1 || kind == 2 { es.sub_units |= css_length_deps(es, s.start, s.start + s.len); }
    if pct {
        if kind == 3 && math {
            var fs = 16.0;
            es.cx_st = st; es.cx_lh = st; es.cx_zoom = 1.0;
            if st >= 0 { es.cx_node = es.styles[st].node; fs = s_fs(es, st) / st_zoom(es, st); }
            let pv = css_finite_num(css_calc_raw(es, text, fs, 100.0));
            let u0 = es.units.len;
            units_num(es, pv);
            es.units.push('%' as u16);
            return str_from_tail(es, u0);
        }
        if kind == 2 && css_has_random(es, text) { return css_random_fix_expr(es, st, text); }
        return text;
    }
    var fs = 16.0;
    es.cx_st = st;
    es.cx_lh = st;
    es.cx_zoom = 1.0;
    if st >= 0 { es.cx_node = es.styles[st].node; fs = s_fs(es, st) / st_zoom(es, st); }
    if math {
        let raw_x = css_calc_raw(es, text, fs, 0.0);
        x = if kind == 1 || kind == 2 { css_finite(raw_x) } else { css_finite_num(raw_x) };
    }
    let u0 = es.units.len;
    if kind == 1 || kind == 2 {
        if t.t == VT_NUM && t.a != 0.0 || t.t == VT_IDENT || t.t == VT_DIM && (t.s < 0 || css_angle(t.s) || t.s == U_S || t.s == U_MS || t.s == U_FR || t.s == U_DPI || t.s == U_DPCM || t.s == U_DPPX) || t.t != VT_NUM && t.t != VT_DIM && !math { return -1; }
        if t.t == VT_DIM { x = css_abs_px(es, t.a, t.s, fs); }
        units_num(es, x);
        units_ascii(es, "px");
    }
    else if kind == 3 { return -1; }
    else if kind == 4 || kind == 5 {
        if t.t != VT_NUM && !math { return -1; }
        if kind == 5 { if t.t == VT_NUM && x != floor(x) { return -1; } x = floor(x + 0.5); }
        units_num(es, x);
    }
    else if kind == 6 {
        if t.t == VT_DIM { if !css_angle(t.s) { return -1; } x = css_degrees(t); }
        else if !math { return -1; }
        units_num(es, x);
        units_ascii(es, "deg");
    }
    else if kind == 8 {
        if t.t == VT_DIM {
            if t.s == U_S { x = t.a; } else if t.s == U_MS { x = t.a / 1000.0; } else { return -1; }
        } else if !math { return -1; }
        units_num(es, x);
        units_ascii(es, "s");
    }
    else if kind == 9 {
        if t.t == VT_DIM {
            let k = cq_resolution(es, t);
            if k <= 0.0 { return -1; }
            x = t.a * k;
        } else if !math { return -1; }
        units_num(es, x);
        units_ascii(es, "dppx");
    }
    return str_from_tail(es, u0);
}
fn css_type_branch(es: Es&, st: i64, text: i64, comp: i64) -> i64 {
    let y = es.strs[comp];
    if y.len == 0 { return -1; }
    var mult: i64 = 0;
    var base = comp;
    let last = es.units[y.start + y.len - 1] as i64;
    if y.len >= 2 && (last == '+' || last == '#') {
        mult = last;
        base = css_text(es, y.start, y.start + y.len - 1);
    }
    let bs = es.strs[base];
    let is_type = bs.len >= 3 && es.units[bs.start] as i64 == '<' && es.units[bs.start + bs.len - 1] as i64 == '>';
    let kind = if is_type { match_syntax(es, base) } else { 0 };
    if is_type && kind == 0 { return -1; }
    if mult != 0 {
        let sep_comma = mult == '#';
        let s = es.strs[text];
        let mark = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        let n = es.vt.len - mark;
        if n == 0 { es.vt.resize(mark); return -1; }
        var items: i64[>..] = [];
        var ok = true;
        for j in n {
            let t = es.vt[mark + j];
            if sep_comma && j % 2 == 1 {
                if t.t != VT_CHAR || t.s != ',' { ok = false; break; }
                continue;
            }
            if !is_type {
                if t.t != VT_IDENT || !str_eq(es, t.s, base) { ok = false; break; }
                items.push(css_text(es, t.lo, t.hi));
            } else {
                let tok_s = if t.t == VT_FUNC {
                    let u0 = es.units.len;
                    units_add(es, t.s);
                    es.units.push('(' as u16);
                    for k in t.lo..t.hi { es.units.push(es.units[k]); }
                    es.units.push(')' as u16);
                    str_from_tail(es, u0)
                } else { css_text(es, t.lo, t.hi) };
                let rv = reg_value_single(es, st, tok_s, kind);
                if rv < 0 { ok = false; break; }
                items.push(rv);
            }
        }
        es.vt.resize(mark);
        if !ok || items.len == 0 || (sep_comma && n % 2 == 0) { return -1; }
        let u0 = es.units.len;
        for item, idx in items {
            if idx > 0 { units_ascii(es, if sep_comma { ", " } else { " " }); }
            units_add(es, item);
        }
        return str_from_tail(es, u0);
    }
    if !is_type {
        let s = es.strs[text];
        var sp = SelP { pos: s.start, end: s.start + s.len };
        sp_ws(es, sp);
        let w = sp_ident(es, sp, false);
        sp_ws(es, sp);
        if w >= 0 && sp.pos == sp.end && str_eq(es, w, base) { return str_trim(es, text, true, true); }
        return -1;
    }
    return reg_value_single(es, st, str_trim(es, text, true, true), kind);
}
fn css_type_value(es: Es&, st: i64, text: i64, syntax: i64) -> i64 {
    if syntax < 0 || str_eq_ascii(es, syntax, "*") { return text; }
    let y = es.strs[syntax];
    var p = y.start;
    let hi = y.start + y.len;
    while p < hi {
        let bar = css_scan(es, p, hi, '|', -1, -1);
        let c0 = css_skip(es, p, bar);
        var c1 = bar;
        while c1 > c0 && is_css_space(es.units[c1 - 1] as i64) { c1 -= 1; }
        if c0 < c1 {
            let comp = css_text(es, c0, c1);
            let res = css_type_branch(es, st, text, comp);
            if res >= 0 { return res; }
        }
        p = bar + 1;
    }
    return -1;
}
fn reg_value(es: Es&, st: i64, text: i64, syntax: i64) -> i64 {
    let s = str_trim(es, syntax, true, true);
    if str_eq_ascii(es, s, "*") { return text; }
    return css_type_value(es, st, text, s);
}
fn match_syntax(es: const Es&, s: i64) -> i64 {
    if str_eq_ascii(es, s, "<length>") { return 1; }
    if str_eq_ascii(es, s, "<length-percentage>") { return 2; }
    if str_eq_ascii(es, s, "<percentage>") { return 3; }
    if str_eq_ascii(es, s, "<number>") { return 4; }
    if str_eq_ascii(es, s, "<integer>") { return 5; }
    if str_eq_ascii(es, s, "<angle>") { return 6; }
    if str_eq_ascii(es, s, "<color>") { return 7; }
    if str_eq_ascii(es, s, "<time>") { return 8; }
    if str_eq_ascii(es, s, "<resolution>") { return 9; }
    if str_eq_ascii(es, s, "<string>") { return 10; }
    if str_eq_ascii(es, s, "<custom-ident>") { return 11; }
    if str_eq_ascii(es, s, "<url>") { return 12; }
    if str_eq_ascii(es, s, "<image>") { return 13; }
    if str_eq_ascii(es, s, "<transform-function>") { return 14; }
    if str_eq_ascii(es, s, "<transform-list>") { return 15; }
    return 0;
}
// Resolve definitions after all active sheets have established layer order.
fn css_named_rules(es: Es&) {
    // Reconcile running animations on a sheet rebuild. The name and all
    // eight timing properties can be unchanged even if the rule went away.
    if es.anim_slot.count > 0 && (es.keyframes.count > 0 || es.named_use.len > 0) {
        es.anim_slot.clear();
        es.anim_base.clear();
    }
    es.keyframes.clear();
    es.try_rules.clear();
    es.funcs.clear();
    es.named_at.clear();
    es.font_values.clear();
    es.layer_colors.clear();
    for i in es.named_use.len {
        let f = es.named_rules[es.named_use[i]];
        if f.page { continue; }
        let l = css_layer_at(es, f.layer);
        if f.font == 1 { font_values_read(es, f.name, f.body, l); continue; }
        if f.font == 2 { font_palette_read(es, f.name, f.body, l); continue; }
        if f.try_rule {
            let troot = if i < es.named_roots.len { es.named_roots[i] } else { -1 };
            let tkey = (troot + 1) * 0x100000000 + f.name;
            let nkey = -0x10000000000 - tkey;
            if l < dict_or(es.named_at, nkey, 0) { continue; }
            es.named_at.insert(nkey, l);
            es.try_rules.insert(tkey, f.body);
            continue;
        }
        // Counter styles and keyframes have independent name spaces.
        let key = if f.counter { -1 - f.name } else { f.name };
        if l < dict_or(es.named_at, key, 0) { continue; }
        es.named_at.insert(key, l);
        if f.counter { es.cstyles.insert(f.name, f.body); }
        else { es.keyframes.insert(f.name, f.body); }
    }
    for i in es.func_use.len {
        let idx = es.func_use[i];
        let f = es.css_funcs[idx];
        let l = css_layer_at(es, f.layer);
        let froot = if i < es.func_roots.len { es.func_roots[i] } else { -1 };
        let fkey = (froot + 1) * 0x100000000 + f.name;
        let nkey = -0x20000000000 - fkey;
        if l < dict_or(es.named_at, nkey, 0) { continue; }
        es.named_at.insert(nkey, l);
        es.funcs.insert(fkey, idx);
    }
}
fn css_activate(es: Es&, sheet: i64, origin: i64, root: i64) {
    let sh = es.sheets[sheet];
    if sh.vt_rule { es.has_vt_rule = true; }
    for i in sh.nuses {
        let u = es.layer_uses[sh.uses + i];
        if es.layers[u.layer].seq >= 0 || !css_media(es, u.media) { continue; }
        // those it is inside come first
        loop {
            var l = u.layer;
            while es.layers[l].up >= 0 && es.layers[es.layers[l].up].seq < 0 { l = es.layers[l].up; }
            es.layers[l].seq = es.css_seq;
            es.css_seq += 1;
            if l == u.layer { break; }
        }
    }
    for i in sh.nregs {
        let m = es.css_regs[sh.regs + i].media;
        if css_media(es, m) { es.reg_use.push(sh.regs + i); }
    }
    for i in sh.nfuncs {
        let m = es.css_funcs[sh.funcs + i].media;
        if css_media(es, m) { es.func_use.push(sh.funcs + i); es.func_roots.push(root); }
    }
    for i in sh.nnamed {
        let m = es.named_rules[sh.named + i].media;
        if css_media(es, m) { es.named_use.push(sh.named + i); es.named_roots.push(root); }
    }
    for i in sh.n {
        if css_media(es, es.rules[sh.first + i].media) { es.act.push(ActRule { rule: (sh.first + i) as i32, origin: origin as i32, root: root as i32 }); }
    }
}
// A cached sheet can have several owners. Match each owner's loaded faces
// to the corresponding rules in source order, including repeated families.
fn css_font_layers(es: Es&, sh: CssSheet, owner: i64) {
    var at = sh.fonts;
    let end = at + sh.nfonts;
    for w, i in es.web_fonts {
        if !w.live || w.owner != owner || w.realm != es.shown { continue; }
        while at < end && es.css_fonts[at].offset < w.offset { at += 1; }
        if at == end { break; }
        let rule = es.css_fonts[at];
        if rule.offset == w.offset && css_media(es, rule.media) { es.web_fonts[i].layer = rule.layer; }
    }
}
// Activate the sheets below root, descending into shadow trees.
recursive fn css_collect(es: Es&, root: i64) {
    var n = node_next(es, root, root);
    while n >= 0 {
        if es.nodes[n].kind == NK_ELEMENT {
            let style = es.nodes[n].name == A_STYLE;
            let nv = nd_value(es, n);
            if style || es.nodes[n].name == A_LINK && nv >= 0 && !attr_has(es, n, A_DISABLED) {
                var text: i64 = nv;
                if text < 0 {
                    let c = es.nodes[n].first;
                    if c >= 0 && es.nodes[c].next < 0 { text = es.nodes[c].data; }
                    else if c >= 0 { let tc = text_content(es, n); text = intern(es, tc); }
                }
                let m = attr_get(es, n, A_MEDIA);
                if text >= 0 && css_media(es, m) {
                    let sh = css_sheet(es, text, n);
                    css_activate(es, sh, 1, root);
                    if es.sheets[sh].nfonts > 0 { css_font_layers(es, es.sheets[sh], n); }
                }
            }
            let nsh = nd_shadow(es, n);
            if nsh >= 0 { css_collect(es, nsh); }
        }
        n = node_next(es, n, root);
    }
    // As in the document, adopted sheets follow all tree-owned sheets.
    let extra = es.shadow_sheets.get(root);
    if extra { let sh = css_sheet(es, extra, root); css_activate(es, sh, 1, root); }
}
// Return true when two computed styles are guaranteed layout-identical (only paint/color/cursor/transition props differ).
inline fn is_paint_only_prop(p: i64) -> bool {
    return p == X_COLOR || p == X_BACKGROUND_COLOR ||
        (p >= X_BORDER_TOP_COLOR && p <= X_BORDER_LEFT_COLOR) ||
        p == X_CURSOR || p == X_BACKGROUND_IMAGE || p == X_BOX_SHADOW ||
        p == X_OUTLINE_COLOR || p == X_USER_SELECT || p == X_POINTER_EVENTS ||
        p == X_TEXT_DECORATION_LINE || p == X_TEXT_DECORATION_COLOR || p == X_TEXT_DECORATION_STYLE ||
        p == X_TEXT_SHADOW || (p >= X_TRANSITION_BEHAVIOR && p <= X_TRANSITION_PROPERTY) ||
        (p >= X_BACKGROUND_POSITION && p <= X_BACKGROUND_REPEAT) ||
        p == X_FILL || p == X_STROKE || p == X_ACCENT_COLOR || p == X_BACKGROUND_CLIP ||
        (p >= X_ANIMATION_DELAY && p <= X_TRANSITION_TIMING_FUNCTION) ||
        (p >= X_BACKGROUND_ORIGIN && p <= X_BACKGROUND_BLEND_MODE) ||
        (p >= X_FILL_OPACITY && p <= X_STOP_OPACITY);
}
var po_track: bool = false;
var po_ok: bool = false;
var po_need_place: bool = false;
var po_cur_flags: u8 = 0;
var po_len: i64 = 0;
var po_old: i32[512] = [0; 512];
var po_new: i32[512] = [0; 512];
var po_node: i32[512] = [0; 512];
var po_flags: u8[512] = [0; 512];

// True when `node` has a single non-inline box and no descendant whose containing
// block can change when toggling transform/parts between none and a value.
fn box_no_oob_desc(es: const Es&, node: i64) -> bool {
    if node < 0 || node >= es.nodes.len || es.nodes[node].kind != NK_ELEMENT { return false; }
    if nd_shadow(es, node) >= 0 { return false; }
    let b = es.nodes[node].box;
    if b < 0 || b >= es.boxes.len { return false; }
    let bx = es.boxes[b];
    if bx.node != node || bx.kind == BX_INLINE || bx.anon { return false; }
    if bx.out == 1 || bx.out == 2 { return false; }
    if bx.ext >= 0 && (es.b_ext[bx.ext].part >= 0 || es.b_ext[bx.ext].sl_n > 1) { return false; }
    let my_st = es.nodes[node].style;
    let already_abs_cb = my_st >= 0 && my_st < es.styles.len && s_kw(es, my_st, X_POSITION) != W_STATIC;
    var d: i64 = es.nodes[node].first;
    var seen: i64 = 0;
    while d >= 0 && d != node {
        seen += 1;
        if seen > 512 { return false; }
        if nd_shadow(es, d) >= 0 { return false; }
        if es.nodes[d].kind == NK_ELEMENT {
            let db = es.nodes[d].box;
            if db >= 0 && db < es.boxes.len {
                let dout = es.boxes[db].out;
                if dout == 4 || (!already_abs_cb && dout == 3) { return false; }
            }
            let dst = es.nodes[d].style;
            if dst >= 0 && dst < es.styles.len {
                let pos = s_kw(es, dst, X_POSITION);
                if pos == W_FIXED || (!already_abs_cb && pos == W_ABSOLUTE) { return false; }
            }
        }
        d = node_next(es, d, node);
    }
    return true;
}

recursive fn styles_paint_only_check(es: const Es&, node: i64, old: i64, nst: i64, depth: i64) -> bool {
    if old == nst { return true; }
    if old < 0 || nst < 0 { return false; }
    let a = es.styles[old];
    let b = es.styles[nst];
    if a.fabs != b.fabs || a.cols != b.cols || a.broken != b.broken || a.deep != b.deep { return false; }
    var xform_checked = false;
    var xform_ok = false;
    if a.parts != b.parts {
        if depth > 0 || node < 0 || (es.anchors.len > 0 || es.snaps.len > 0 || es.starts.len > 0) { return false; }
        xform_checked = true;
        xform_ok = box_no_oob_desc(es, node);
        if !xform_ok { return false; }
        po_need_place = true;
        po_cur_flags = po_cur_flags | 2;
    }
    if a.extra >= 0 || b.extra >= 0 {
        let ea = if a.extra >= 0 { es.style_ext[a.extra] } else { StyleExtra {} };
        let eb = if b.extra >= 0 { es.style_ext[b.extra] } else { StyleExtra {} };
        if ea.alignment != eb.alignment || ea.full != eb.full || ea.try_priority != eb.try_priority ||
           ea.zoom != eb.zoom || ea.first_line != eb.first_line || ea.marker != eb.marker ||
           ea.backdrop != eb.backdrop || ea.glyph != eb.glyph { return false; }
        if (ea.before < 0) != (eb.before < 0) || (ea.after < 0) != (eb.after < 0) { return false; }
        if ea.before >= 0 && ea.before != eb.before {
            if depth > 0 || !styles_paint_only_check(es, -1, ea.before, eb.before, 1) { return false; }
        }
        if ea.after >= 0 && ea.after != eb.after {
            if depth > 0 || !styles_paint_only_check(es, -1, ea.after, eb.after, 1) { return false; }
        }
    }
    var left = a.vars;
    var right = b.vars;
    let can_toggle = depth == 0 && node >= 0 && es.anchors.len == 0 && es.snaps.len == 0 && es.starts.len == 0;
    while left != right {
        while left >= 0 && es.cvars[left].name >= 0 {
            let nm = es.cvars[left].name;
            if str_eq_ascii(es, nm, "caret-color") || str_eq_ascii(es, nm, "animation") { left = es.cvars[left].next; continue; }
            if can_toggle && (str_eq_ascii(es, nm, "translate") || str_eq_ascii(es, nm, "rotate") || str_eq_ascii(es, nm, "scale")) {
                if !xform_checked { xform_checked = true; xform_ok = box_no_oob_desc(es, node); }
                if xform_ok { po_need_place = true; po_cur_flags = po_cur_flags | 2; left = es.cvars[left].next; continue; }
            }
            break;
        }
        while right >= 0 && es.cvars[right].name >= 0 {
            let nm = es.cvars[right].name;
            if str_eq_ascii(es, nm, "caret-color") || str_eq_ascii(es, nm, "animation") { right = es.cvars[right].next; continue; }
            if can_toggle && (str_eq_ascii(es, nm, "translate") || str_eq_ascii(es, nm, "rotate") || str_eq_ascii(es, nm, "scale")) {
                if !xform_checked { xform_checked = true; xform_ok = box_no_oob_desc(es, node); }
                if xform_ok { po_need_place = true; po_cur_flags = po_cur_flags | 2; right = es.cvars[right].next; continue; }
            }
            break;
        }
        if left == right { break; }
        if left < 0 || right < 0 { return false; }
        let x = es.cvars[left];
        let y = es.cvars[right];
        if x.name != y.name || x.how != y.how || x.lev != y.lev || x.taint != y.taint || x.unit_deps != y.unit_deps || x.image_taint != y.image_taint { return false; }
        if x.val != y.val && (x.val < 0 || y.val < 0 || !str_eq(es, x.val, y.val)) {
            if (str_eq_ascii(es, x.name, "translate") || str_eq_ascii(es, x.name, "rotate") || str_eq_ascii(es, x.name, "scale")) && es.anchors.len == 0 && es.snaps.len == 0 &&
               x.val >= 0 && y.val >= 0 && !str_eq_ascii(es, x.val, "none") && !str_eq_ascii(es, y.val, "none") {
                po_need_place = true;
                po_cur_flags = po_cur_flags | 2;
            } else {
                return false;
            }
        }
        left = x.next;
        right = y.next;
    }
    if a.values == b.values { return true; }
    for p in NX {
        if is_paint_only_prop(p) { continue; }
        let x = es.cvals[a.values + p];
        let y = es.cvals[b.values + p];
        if p == X_OPACITY {
            if x.k != y.k { return false; }
            if (x.a == 1.0) != (y.a == 1.0) { po_need_place = true; po_cur_flags = po_cur_flags | 1; }
            continue;
        }
        if p == X_TRANSFORM && es.anchors.len == 0 && es.snaps.len == 0 {
            if x.k == y.k && x.a == y.a && x.b == y.b && x.s == y.s { continue; }
            if x.k == CV_STR && y.k == CV_STR && x.s >= 0 && y.s >= 0 &&
               !str_eq_ascii(es, x.s, "none") && !str_eq_ascii(es, y.s, "none") {
                po_need_place = true;
                po_cur_flags = po_cur_flags | 2;
                continue;
            }
            if can_toggle && (x.k == CV_STR || (x.k == CV_KW && x.a == (W_NONE as f64))) &&
               (y.k == CV_STR || (y.k == CV_KW && y.a == (W_NONE as f64))) {
                if !xform_checked { xform_checked = true; xform_ok = box_no_oob_desc(es, node); }
                if xform_ok { po_need_place = true; po_cur_flags = po_cur_flags | 2; continue; }
            }
            return false;
        }
        if x.k != y.k || x.a != y.a || x.b != y.b || x.s != y.s { return false; }
    }
    return true;
}
fn styles_paint_only_equal(es: const Es&, node: i64, old: i64, nst: i64) -> bool {
    po_cur_flags = 0;
    return styles_paint_only_check(es, node, old, nst, 0);
}
recursive fn po_update_alpha_sub(es: Es&, b: i64, parent_al: f64) {
    var al = parent_al;
    if !es.boxes[b].anon && es.boxes[b].kind != BX_TEXT {
        let st = es.boxes[b].st;
        if (style_flags(es, st) & SF_EFFECTS) != 0 {
            al = parent_al * s_num(es, st, X_OPACITY, 1.0);
        }
    }
    bx_set_alpha(es, b, al);
    var c = es.boxes[b].first;
    while c >= 0 {
        po_update_alpha_sub(es, c, al);
        c = es.boxes[c].next;
    }
}
recursive fn po_check_shift_sub(es: Es&, b: i64, is_root: bool, has_cb: bool, in_tf: i64, cnt: i64&, min_x: f64&, min_y: f64&, max_x: f64&, max_y: f64&) -> bool {
    cnt += 1;
    if cnt > 4096 { return false; }
    let bx = es.boxes[b];
    if !is_root {
        if bx.out >= 4 { return false; }
        if bx.out == 3 && !has_cb { return false; }
        if (bx.out == 1 || bx.out == 2) && bx.parent >= 0 && bx.clip != es.boxes[bx.parent].iclip { return false; }
    }
    var child_tf = in_tf;
    let m3 = bx_m3(es, b);
    if m3 >= 0 {
        if is_root || in_tf >= 0 { return false; }
        let f3 = es.form3[m3];
        let tf = f3.tf;
        if tf < 0 || f3.up >= 0 || bx_tf(es, b) != tf || es.tforms[tf].parent >= 0 { return false; }
        let t = es.tforms[tf];
        if t.g != 0.0 || t.h != 0.0 || t.w != 1.0 { return false; }
        if !bx.anon && bx.kind != BX_TEXT && es.styles[bx.st].deep { return false; }
        let up = box_up(es, b);
        if up >= 0 && view_of(es, up) >= 0.0 { return false; }
        child_tf = tf;
    } else if bx_tf(es, b) != in_tf {
        return false;
    }
    if bx.ext >= 0 && es.b_ext[bx.ext].before_clip >= 0 { return false; }
    if !bx.anon && bx.kind != BX_TEXT {
        if s_kw(es, bx.st, X_POSITION) == W_STICKY { return false; }
        if bx_sl_n(es, b) > 1 { return false; }
    }
    if bx.iclip != bx.clip {
        let ic = bx.iclip as i64;
        if ic <= 0 || ic >= es.clips.len || es.clips[ic].in_ != (bx.clip as i64) { return false; }
    }
    if bx.w > 0.0 && bx.h > 0.0 {
        if child_tf >= 0 {
            let o = tf_bounds(es, child_tf, bx.ax, bx.ay, bx.w, bx.h);
            if o.x < min_x { min_x = o.x; }
            if o.y < min_y { min_y = o.y; }
            if o.x + o.w > max_x { max_x = o.x + o.w; }
            if o.y + o.h > max_y { max_y = o.y + o.h; }
        } else {
            if bx.ax < min_x { min_x = bx.ax; }
            if bx.ay < min_y { min_y = bx.ay; }
            if bx.ax + bx.w > max_x { max_x = bx.ax + bx.w; }
            if bx.ay + bx.h > max_y { max_y = bx.ay + bx.h; }
        }
    }
    let child_cb = has_cb || (!bx.anon && bx.kind != BX_TEXT && (positioned(es, b) || holds_fixed(es, b)));
    var c = bx.first;
    while c >= 0 {
        if !po_check_shift_sub(es, c, false, child_cb, child_tf, cnt, min_x, min_y, max_x, max_y) { return false; }
        c = es.boxes[c].next;
    }
    return true;
}
recursive fn po_apply_shift_sub(es: Es&, b: i64, dx: f64, dy: f64) {
    es.boxes[b].ax += dx;
    es.boxes[b].ay += dy;
    let m3 = bx_m3(es, b);
    if m3 >= 0 {
        let tf = es.form3[m3].tf;
        if tf >= 0 {
            let t = es.tforms[tf];
            let ne = t.e + dx - t.a * dx - t.c * dy;
            let nf = t.f + dy - t.b * dx - t.d * dy;
            es.tforms[tf].e = ne;
            es.tforms[tf].f = nf;
            es.form3[m3].m[12] = ne;
            es.form3[m3].m[13] = nf;
        }
    }
    let ic = es.boxes[b].iclip as i64;
    if ic != (es.boxes[b].clip as i64) && ic > 0 && ic < es.clips.len {
        let pin = es.clips[ic].in_;
        if pin >= 0 && pin < es.clips.len {
            if es.clips[ic].own.x > -1.0e8 && es.clips[ic].own.w < 1.0e8 { es.clips[ic].own.x += dx; }
            if es.clips[ic].own.y > -1.0e8 && es.clips[ic].own.h < 1.0e8 { es.clips[ic].own.y += dy; }
            let p = es.clips[pin];
            let ox0 = es.clips[ic].own.x;
            let oy0 = es.clips[ic].own.y;
            let ox1 = ox0 + es.clips[ic].own.w;
            let oy1 = oy0 + es.clips[ic].own.h;
            es.clips[ic].x0 = max(p.x0, ox0);
            es.clips[ic].y0 = max(p.y0, oy0);
            es.clips[ic].x1 = min(p.x1, ox1);
            es.clips[ic].y1 = min(p.y1, oy1);
        }
    }
    var c = es.boxes[b].first;
    while c >= 0 {
        po_apply_shift_sub(es, c, dx, dy);
        c = es.boxes[c].next;
    }
}
recursive fn po_sub_extent(es: const Es&, b: i64, cnt: i64&, max_x: f64&, max_y: f64&) -> bool {
    cnt += 1;
    if cnt > 4096 { return false; }
    let bx = es.boxes[b];
    if bx.out >= 3 { return false; }
    if bx.ax + bx.w > max_x { max_x = bx.ax + bx.w; }
    if bx.ay + bx.h > max_y { max_y = bx.ay + bx.h; }
    var c = bx.first;
    while c >= 0 {
        if !po_sub_extent(es, c, cnt, max_x, max_y) { return false; }
        c = es.boxes[c].next;
    }
    return true;
}
// Incremental placement for paint-only opacity/transform updates (avoids full-tree layout_place!).
fn po_place_incremental(es: Es&, np: i64) -> bool {
    if es.clips.len == 0 || es.placement_pending || es.paginating || (es.anchors.len > 0 || es.snaps.len > 0 || es.starts.len > 0) ||
       es.root_box < 0 || es.svg_has_foreign || np <= 0 || np > 32 { return false; }
    var changed: i64 = 0;
    for k in np { if po_flags[k] != 0 { changed += 1; } }
    if changed == 0 { return true; }
    if changed > 16 { return false; }
    // Ensure disjoint boxes when multiple nodes changed in one pass.
    var boxes: i32[16] = [-1; 16];
    var idxs: i32[16] = [-1; 16];
    var nc: i64 = 0;
    for k in np {
        if po_flags[k] == 0 { continue; }
        let nd = po_node[k] as i64;
        if nd < 0 || nd >= es.nodes.len { return false; }
        let b = es.nodes[nd].box as i64;
        if b < 0 || b >= es.boxes.len || es.boxes[b].node != nd || es.boxes[b].anon ||
           es.boxes[b].kind == BX_INLINE || es.boxes[b].out != 0 || es.boxes[b].parent < 0 { return false; }
        if es.boxes[b].st != po_new[k] { return false; }
        boxes[nc] = b as i32;
        idxs[nc] = k as i32;
        nc += 1;
    }
    if nc > 1 {
        for i in nc {
            var p = es.boxes[boxes[i]].parent as i64;
            while p >= 0 {
                for j in nc { if i != j && p == (boxes[j] as i64) { return false; } }
                p = es.boxes[p].parent as i64;
            }
        }
    }
    let view = es.icb;
    let doc_r = view.x + es.doc_w;
    let doc_b = view.y + es.doc_h;
    for i in nc {
        let b = boxes[i] as i64;
        let k = idxs[i] as i64;
        let fl = po_flags[k];
        let old_st = po_old[k] as i64;
        let new_st = po_new[k] as i64;
        if (fl & 2) == 0 {
            // Opacity-only change: update alpha on b's subtree without touching clips/transforms/coords.
            let pal = lb_alpha(es, es.boxes[es.boxes[b].parent]);
            po_update_alpha_sub(es, b, pal);
            continue;
        }
        // Transform/parts change on box b.
        if es.styles[old_st].deep || es.styles[new_st].deep { return false; }
        if s_kw(es, old_st, X_POSITION) == W_STICKY || s_kw(es, new_st, X_POSITION) == W_STICKY { return false; }
        if lb_ostx(es, es.boxes[b]) >= 0 || lb_osty(es, es.boxes[b]) >= 0 { return false; }
        let m3 = bx_m3(es, b);
        if m3 >= 0 {
            // Subcase A: turned -> turned (box already owns a TForm; subtree stays in untransformed coords!)
            let tf = es.form3[m3].tf;
            if tf < 0 || es.form3[m3].up >= 0 || es.tforms[tf].parent >= 0 || bx_tf(es, b) != tf { return false; }
            if !transformed(es, b) { return false; }
            transform_matrix(es, b);
            if only_moves(es, b) { return false; }
            var sub_r = es.boxes[b].ax + es.boxes[b].w;
            var sub_d = es.boxes[b].ay + es.boxes[b].h;
            if !clips_content(es, b) {
                var cnt: i64 = 0;
                if !po_sub_extent(es, b, cnt, sub_r, sub_d) { return false; }
            }
            settle_form(es, b);
            let o = tf_bounds(es, tf, es.boxes[b].ax, es.boxes[b].ay, sub_r - es.boxes[b].ax, sub_d - es.boxes[b].ay);
            if o.x < view.x || o.y < view.y || o.x + o.w > doc_r || o.y + o.h > doc_b { return false; }
            if (fl & 1) != 0 {
                let pal = lb_alpha(es, es.boxes[es.boxes[b].parent]);
                po_update_alpha_sub(es, b, pal);
            }
            continue;
        }
        // Subcase B: only_moves/none <-> only_moves/none (no TForm created or destroyed)
        if bx_tf(es, b) >= 0 { return false; }
        var cnt: i64 = 0;
        var min_x = 1.0e30; var min_y = 1.0e30; var max_x = -1.0e30; var max_y = -1.0e30;
        if !po_check_shift_sub(es, b, true, false, -1, cnt, min_x, min_y, max_x, max_y) { return false; }
        var new_tx = 0.0; var new_ty = 0.0;
        if transformed(es, b) {
            transform_matrix(es, b);
            if !only_moves(es, b) { return false; }
            new_tx = es.tm[4]; new_ty = es.tm[5];
        }
        es.boxes[b].st = old_st as i32;
        var old_tx = 0.0; var old_ty = 0.0;
        var old_ok = true;
        if transformed(es, b) {
            transform_matrix(es, b);
            if !only_moves(es, b) { old_ok = false; }
            else { old_tx = es.tm[4]; old_ty = es.tm[5]; }
        }
        es.boxes[b].st = new_st as i32;
        if !old_ok { return false; }
        let dx = new_tx - old_tx;
        let dy = new_ty - old_ty;
        if max_x >= min_x {
            if min_x + dx < view.x || min_y + dy < view.y || max_x + dx > doc_r || max_y + dy > doc_b { return false; }
        }
        if dx != 0.0 || dy != 0.0 {
            po_apply_shift_sub(es, b, dx, dy);
        }
        if (fl & 1) != 0 {
            let pal = lb_alpha(es, es.boxes[es.boxes[b].parent]);
            po_update_alpha_sub(es, b, pal);
        }
    }
    return true;
}
fn prop_explicitly_inherited(es: const Es&, p: i64) -> bool {
    if p < 64 { return (es.inh_used0 & ((1 as u64) << (p as u64))) != 0; }
    if p < 128 { return (es.inh_used1 & ((1 as u64) << ((p - 64) as u64))) != 0; }
    if p < 192 { return (es.inh_used2 & ((1 as u64) << ((p - 128) as u64))) != 0; }
    if p < 256 { return (es.inh_used3 & ((1 as u64) << ((p - 192) as u64))) != 0; }
    return true;
}
fn cvar_skippable_for_children(es: const Es&, nm: i64) -> bool {
    if nm < 0 { return false; }
    if es.regs.len > 0 {
        let reg = dict_or(es.reg_at, nm, -1);
        if reg >= 0 && !es.regs[reg].inherits { return true; }
    }
    return str_eq_ascii(es, nm, "translate") || str_eq_ascii(es, nm, "rotate") ||
           str_eq_ascii(es, nm, "scale") || str_eq_ascii(es, nm, "caret-color") ||
           str_eq_ascii(es, nm, "animation");
}
fn styles_anim_self_only(es: const Es&, old: i64, nst: i64) -> bool {
    if old == nst { return true; }
    if old < 0 || nst < 0 { return false; }
    if (es.anchors.len > 0 || es.snaps.len > 0 || es.starts.len > 0) || es.funcs.count > 0 { return false; }
    let a = es.styles[old];
    let b = es.styles[nst];
    if a.fabs != b.fabs || a.cols != b.cols || a.broken != b.broken || a.deep != b.deep || a.own_color != b.own_color { return false; }
    if a.extra >= 0 || b.extra >= 0 {
        let ea = if a.extra >= 0 { es.style_ext[a.extra] } else { StyleExtra {} };
        let eb = if b.extra >= 0 { es.style_ext[b.extra] } else { StyleExtra {} };
        if ea.zoom != eb.zoom || ea.first_line != eb.first_line || ea.destination != eb.destination ||
           ea.alignment != eb.alignment || ea.full != eb.full || ea.try_priority != eb.try_priority { return false; }
    }
    var left = a.vars;
    var right = b.vars;
    while left != right {
        while left >= 0 && cvar_skippable_for_children(es, es.cvars[left].name) { left = es.cvars[left].next; }
        while right >= 0 && cvar_skippable_for_children(es, es.cvars[right].name) { right = es.cvars[right].next; }
        if left == right { break; }
        if left < 0 || right < 0 { return false; }
        let x = es.cvars[left];
        let y = es.cvars[right];
        if x.name != y.name || x.how != y.how || x.lev != y.lev || x.taint != y.taint || x.unit_deps != y.unit_deps || x.image_taint != y.image_taint { return false; }
        if x.val != y.val && (x.val < 0 || y.val < 0 || !str_eq(es, x.val, y.val)) { return false; }
        left = x.next;
        right = y.next;
    }
    if a.values == b.values { return true; }
    let any_inh = (es.inh_used0 | es.inh_used1 | es.inh_used2 | es.inh_used3) != 0;
    for p in NX {
        if !es.css_inh[p] && p != X_DISPLAY && p != X_ZOOM && p != X_POSITION && p != X_FLOAT &&
           p != X_OVERFLOW_X && p != X_OVERFLOW_Y && p != X_CONTENT_VISIBILITY && p != X_CONTAIN &&
           p != X_CONTAINER_TYPE && p != X_CONTAINER_NAME &&
           p != X_TEXT_DECORATION_LINE && p != X_TEXT_DECORATION_COLOR && p != X_TEXT_DECORATION_STYLE &&
           (!any_inh || !prop_explicitly_inherited(es, p)) { continue; }
        let x = es.cvals[a.values + p];
        let y = es.cvals[b.values + p];
        if x.k != y.k || x.a != y.a || x.b != y.b || x.s != y.s { return false; }
    }
    return true;
}
var style_targeted: bool = false;

// Work out again the styles of only the elements changes have marked, and
// what's under them.
fn style_partial(es: Es&, layout_synced: bool) {
    if es.css_motion {
        if es.css_told {
            es.css_told = false;
            if es.told_same_arena && es.told_vars.len <= es.cvars.len && es.told_styles.len <= es.styles.len {
                if es.cvars.len > es.told_vars.len { es.told_vars.append(es.cvars[es.told_vars.len..]); }
                if es.styles.len > es.told_styles.len { es.told_styles.append(es.styles[es.told_styles.len..]); }
                let had_pseudo = es.told_pseudo.count > 0;
                for ni in es.told_changed {
                    let i = ni as i64;
                    if i < 0 || i >= es.nodes.len { continue; }
                    let st = es.nodes[i].style;
                    es.nodes[i].style_told = st;
                    if (st >= 0 && es.styles[st].extra >= 0) || had_pseudo {
                        for part in 1..MOTION_PARTS {
                            let key = motion_key(i, part);
                            let ps = if st >= 0 && es.styles[st].extra >= 0 { motion_style(es, i, part) } else { -1 };
                            if ps >= 0 { es.told_pseudo.insert(key, ps); }
                            else if had_pseudo { es.told_pseudo.remove(key); }
                        }
                    }
                }
                es.told_changed.clear();
            } else {
                es.told_vars.clear();
                es.told_vars.append(es.cvars[..]);
                es.told_styles.clear();
                es.told_styles.append(es.styles[..]);
                es.told_pseudo.clear();
                for i in es.nodes.len {
                    let st = es.nodes[i].style;
                    es.nodes[i].style_told = st;
                    if st >= 0 && es.styles[st].extra >= 0 {
                        for part in 1..MOTION_PARTS {
                            let ps = motion_style(es, i, part);
                            if ps >= 0 { es.told_pseudo.insert(motion_key(i, part), ps); }
                        }
                    }
                }
                es.told_same_arena = true;
                es.told_changed.clear();
            }
        }
    } else {
        es.css_told = true;
        es.told_same_arena = false;
        es.told_changed.clear();
    }
    let m0 = es.css_moving.len;
    let e0 = es.css_easing.len;
    es.sd_inc = true;
    po_track = layout_synced && !es.layout_struct_dirty && es.layout_ver >= 0 && es.root_box >= 0 &&
        !es.any_letter && es.tops.len == 0 && es.vts.len == 0 && es.vt_caps.count == 0 &&
        !es.realms[es.shown].layout_off && !es.paginating && !es.print;
    po_ok = po_track;
    po_need_place = false;
    po_len = 0;
    // A sole text edit can leave every computed style intact.
    let same = es.flow_ver == es.dom_ver && es.flow_edit > 0 && es.sd_nodes.len == 0;
    if !same {
        // Highlight selectors and inherited pseudo styles can change even
        // when ordinary computed values and the box tree are reusable.
        // Old style indices can survive an incremental cascade.
        es.hi_cached.clear();
        es.hi_styles.clear();
        if es.flow_edit < 0 || es.sd_nodes.len != 1 || es.sd_nodes[0] != es.flow_node { es.flow_ver = -1; }
        if es.flow_ver == es.dom_ver {
            cls_cache_gen += 1;
            cur_style_root = node_root(es, es.flow_node);
            style_branch(es, es.flow_node, true);
            cur_style_root = -1;
        } else {
            cls_cache_gen += 1;
            let n0 = es.sd_nodes.len;
            var targeted = n0 > 0 && n0 <= 64 && es.vts.len == 0;
            if targeted {
                for i in n0 {
                    let nd = es.sd_nodes[i];
                    var up = es.nodes[nd].parent;
                    var in_doc = false;
                    while up >= 0 {
                        if up == es.doc { in_doc = true; break; }
                        if es.nodes[up].kind == NK_ELEMENT && es.nodes[up].style < 0 { targeted = false; break; }
                        if es.nodes[up].sdirty == 4 || es.nodes[up].sdirty == 5 { targeted = false; break; }
                        if nd_shadow(es, up) >= 0 { targeted = false; break; }
                        up = es.nodes[up].parent;
                    }
                    if !targeted { break; }
                    if !in_doc { continue; }
                }
            }
            if targeted {
                cur_style_root = es.doc;
                style_targeted = true;
                for i in n0 {
                    let nd = es.sd_nodes[i];
                    let sd = es.nodes[nd].sdirty;
                    if sd != 1 && sd != 4 && sd != 5 { continue; }
                    var up = es.nodes[nd].parent;
                    var skip = false;
                    var in_doc = false;
                    while up >= 0 {
                        if up == es.doc { in_doc = true; break; }
                        if es.nodes[up].sdirty != 0 { skip = true; break; }
                        up = es.nodes[up].parent;
                    }
                    if in_doc && !skip { style_branch(es, nd, sd == 1); }
                }
                style_targeted = false;
                cur_style_root = -1;
            } else {
                cur_style_root = es.doc;
                style_walk(es, es.doc, false);
                cur_style_root = -1;
                if es.vts.len > 0 { style_transitions(es, false); }
            }
        }
    }
    if po_track && po_ok && !same && es.layout_ver >= 0 {
        if po_need_place && (es.frags.len > es.flow_frags * 2 + 256 || es.ltext.len > es.flow_text * 2 + 4096) {
            po_ok = false;
        }
    }
    if po_track && po_ok && !same && es.layout_ver >= 0 {
        let np = po_len;
        if np > 0 {
            var local_ok = np <= 8;
            if local_ok {
                for k in np {
                    let nd = po_node[k] as i64;
                    if nd < 0 || nd >= es.nodes.len { local_ok = false; break; }
                    let b = es.nodes[nd].box as i64;
                    let ost = po_old[k] as i64;
                    if b < 0 || b >= es.boxes.len || es.boxes[b].node != nd || es.boxes[b].anon ||
                       es.boxes[b].kind == BX_INLINE || es.boxes[b].st != po_old[k] ||
                       st_first_line(es, ost) >= 0 || s_kw(es, ost, X_DISPLAY) == W_CONTENTS {
                        local_ok = false; break;
                    }
                }
            }
            if local_ok {
                for k in np {
                    let nd = po_node[k] as i64;
                    po_remap_box_sub(es, es.nodes[nd].box as i64, nd, po_old[k], po_new[k]);
                }
            } else if np <= 8 {
                for b in es.boxes.len {
                    let bst = es.boxes[b].st;
                    for k in np { if bst == po_old[k] { es.boxes[b].st = po_new[k]; break; } }
                }
                for f in es.frags.len {
                    let fst = es.frags[f].st;
                    if fst >= 0 {
                        for k in np { if fst == po_old[k] { es.frags[f].st = po_new[k]; break; } }
                    }
                }
            } else {
                var remap: dictionary<i64, i64> = dictionary<i64, i64> {};
                for k in np { remap.insert(po_old[k] as i64, po_new[k] as i64); }
                for b in es.boxes.len {
                    let hit = remap.get(es.boxes[b].st as i64);
                    if hit { es.boxes[b].st = hit as! i32; }
                }
                for f in es.frags.len {
                    let fst = es.frags[f].st;
                    if fst >= 0 {
                        let hit = remap.get(fst as i64);
                        if hit { es.frags[f].st = hit as! i32; }
                    }
                }
            }
        }
        if po_need_place {
            if po_place_incremental(es, np) {
                es.layout_seq += 1;
            } else {
                es.clips.clear();
                es.tforms.clear();
                es.form3.clear();
                es.cur_tf = -1;
                es.layout_seq += 1;
                es.placement_pending = true;
            }
        }
        es.layout_ver = es.dom_ver;
        es.flow_ver = -1;
    }
    po_track = false;
    po_ok = false;
    po_need_place = false;
    po_len = 0;
    // what was moving and has been styled again says so again
    var w: i64 = 0;
    for i in es.css_moving.len { let x = es.css_moving[i]; let sd = es.nodes[motion_node(x)].sdirty; if i >= m0 || (sd != 2 && sd != 3) { es.css_moving[w] = x; w += 1; } }
    es.css_moving.resize(w);
    w = 0;
    for i in es.css_easing.len { let x = es.css_easing[i]; let sd = es.nodes[motion_node(x)].sdirty; if i >= e0 || (sd != 2 && sd != 3) { es.css_easing[w] = x; w += 1; } }
    es.css_easing.resize(w);
    for n in es.sd_nodes { es.nodes[n].sdirty = 0; }
    es.sd_nodes.resize(0);
    es.cx_st = -1;
    es.cx_lh = -1;
    es.cx_zoom = 1.0;
    es.realms[es.shown].styled_ver = max(es.render_all, es.realms[es.shown].render_ver);
}
recursive fn style_walk(es: Es&, n: i64, forced: bool) {
    var c = es.nodes[n].first;
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT { style_branch(es, c, forced); }
        c = es.nodes[c].next;
    }
}
recursive fn po_remap_box_sub(es: Es&, b: i64, nd: i64, old_st: i32, new_st: i32) {
    if es.boxes[b].st == old_st { es.boxes[b].st = new_st; }
    let fn_ = es.boxes[b].fn_ as i64;
    if fn_ > 0 {
        let f0 = es.boxes[b].f0 as i64;
        for f in f0..f0 + fn_ {
            if es.frags[f].st == old_st { es.frags[f].st = new_st; }
        }
    }
    var ch = es.boxes[b].first;
    while ch >= 0 {
        if es.boxes[ch].anon || es.boxes[ch].kind == BX_TEXT || es.boxes[ch].node == nd {
            po_remap_box_sub(es, ch, nd, old_st, new_st);
        }
        ch = es.boxes[ch].next;
    }
}
fn style_clone_for_motion(es: Es&, src: i64, n: i64) -> i64 {
    let dst = es.styles.len;
    var s = es.styles[src];
    let old_vals = s.values as i64;
    let new_vals = es.cvals.len;
    es.cvals.resize(new_vals + NX, CVal {});
    for p in NX { es.cvals[new_vals + p] = es.cvals[old_vals + p]; }
    s.node = n as i32;
    s.values = new_vals as i32;
    if s.extra >= 0 {
        let ex = es.style_ext[s.extra];
        s.extra = es.style_ext.len as i32;
        es.style_ext.push(ex);
    }
    es.styles.push(s);
    return dst;
}
fn motion_decl_visual_bit(es: const Es&, st: i64, d: CssDecl) -> i64 {
    if d.imp { return -1; }
    if d.prop == -4 {
        if d.name == W_TRANSLATE { return 4; }
        if d.name == W_SCALE { return 8; }
        if d.name == W_ROTATE { return 16; }
        return -1;
    }
    if d.prop < 0 { return -1; }
    if d.v.k == CV_KW && (d.v.s == W_REVERT || d.v.s == W_REVERT_LAYER || d.v.s == W_REVERT_RULE || d.v.s == W_UNSET || d.v.s == W_INHERIT) { return -1; }
    let p = decl_prop(es, st, d);
    if p == X_OPACITY { return 1; }
    if p == X_TRANSFORM { return 2; }
    return -1;
}
fn node_has_pseudo_over(es: const Es&, n: i64) -> bool {
    if !es.pseudo_motion || es.css_over.count == 0 { return false; }
    for part in 1..MOTION_PARTS {
        if es.css_over.contains(motion_key(n, part)) { return true; }
    }
    return false;
}
fn style_motion_fast(es: Es&, c: i64) -> bool {
    if !es.css_motion || es.rule_stale ||
       es.tops.len > 0 || es.forced_pseudo.count > 0 || (es.anchors.len > 0 || es.snaps.len > 0 || es.starts.len > 0) || es.funcs.count > 0 ||
       es.nodes[c].ns != 0 || es.motion_base.count == 0 || node_has_pseudo_over(es, c) { return false; }
    let hit = es.motion_base.get(c);
    if !hit { return false; }
    let mb: MotionBase = hit;
    if mb.style < 0 || (mb.style as i64) >= es.styles.len || (mb.rule_gen as i64) != rule_idx_gen { return false; }
    let pn = flat_up(es, c);
    if pn < 0 || es.nodes[pn].style != mb.parent { return false; }
    let slot = dict_or(es.css_slot, c, -1);
    let is_held = slot >= 0 && es.css_held[slot];
    if is_held && (es.motion_values.len > 0 && motion_destination(es, mb.parent as i64) >= 0) { return false; }
    let over = dict_or(es.css_over, c, -1);
    let m = es.decls.len;
    var dn: i64 = 0;
    var moving = false;
    var local = false;
    if over >= 0 {
        let t = es.strs[over];
        css_decl_list(es, t.start, t.start + t.len);
        dn = es.decls.len - m;
        for j in dn {
            let bit = motion_decl_visual_bit(es, mb.style as i64, es.decls[m + j]);
            if bit < 0 || (((mb.imp_mask as i64) & bit) != 0) {
                es.decls.resize(m);
                return false;
            }
            if bit == 1 || bit == 2 { moving = true; } else { local = true; }
        }
    } else if is_held && !mb.easing {
        return false;
    }
    let st = style_clone_for_motion(es, mb.style as i64, c);
    es.nodes[c].style = st as i32;
    if es.sd_inc && es.told_same_arena { es.told_changed.push(c as i32); }
    if mb.moving { es.css_moving.push(c); }
    if mb.easing { es.css_easing.push(c); }
    if over >= 0 {
        if moving && !local {
            if !es.raster_motion.contains(c) { es.raster_motion.insert(c, 0); }
        } else {
            es.raster_motion.remove(c);
            es.raster_ver = -1;
        }
        es.styles[st].plain_vars = es.styles[st].vars;
        let prev_node = es.cx_node; let prev_st = es.cx_st; let prev_lh = es.cx_lh;
        es.cx_node = c; es.cx_st = st; es.cx_lh = st;
        es.cur_root = -1; es.cur_host = -1;
        style_outside(es);
        for j in dn {
            let d = es.decls[m + j];
            if d.prop == -4 {
                style_keep(es, st, d.name, d.v.s, d.v.source);
            } else {
                let p = decl_prop(es, st, d);
                if p >= 0 && p < NX {
                    let x = st_ext_at(es, st);
                    let before = MotionValue { previous: es.style_ext[x].underlying, prop: p as i32, value: sv(es, st, p) };
                    es.style_ext[x].underlying = es.motion_values.len as i32;
                    es.motion_values.push(before);
                }
                style_set(es, st, p, d.v);
            }
        }
        if is_held && dn > 0 && es.styles[st].extra >= 0 {
            let x = es.styles[st].extra;
            if es.style_ext[x].destination < 0 { es.style_ext[x].destination = es.style_ext[x].underlying; }
        }
        es.cx_node = prev_node; es.cx_st = prev_st; es.cx_lh = prev_lh;
        es.decls.resize(m);
        let row = (es.styles[st].values as i64) / NX;
        if row >= 0 && row < style_row_cache.len {
            style_row_cache[row].sgen = 0;
            style_row_cache[row].lgen = 0;
        }
    } else {
        es.raster_motion.remove(c);
        es.raster_ver = -1;
    }
    return true;
}
recursive fn style_branch(es: Es&, c: i64, forced: bool) {
    let orig_dirty = es.nodes[c].sdirty;
    let f = forced || orig_dirty != 0 || es.nodes[c].style < 0;
    var recurse_forced = f;
    if f {
        let old = es.nodes[c].style;
        var fast_done = false;
        if orig_dirty == 5 && !forced && old >= 0 {
            fast_done = style_motion_fast(es, c);
        }
        if fast_done {
            // Children can have a value that only just stopped moving.
            recurse_forced = !styles_anim_self_only(es, old, es.nodes[c].style);
            es.nodes[c].sdirty = if recurse_forced { 2 } else { 3 };
        } else {
            if es.css_motion {
                if old >= 0 && es.starting_rules.count > 0 && !style_displayed(es, old) {
                    es.nodes[c].values_prev = -1;
                } else {
                    es.nodes[c].values_prev = if old < 0 { -1 } else { es.styles[old].values };
                }
                if old >= 0 && es.styles[old].extra >= 0 {
                    for part in 1..MOTION_PARTS {
                        let ps = motion_style(es, c, part);
                        let mk = motion_key(c, part);
                        if ps >= 0 { es.pseudo_prev.insert(mk, es.styles[ps].values); }
                        else if es.pseudo_prev.contains(mk) { es.pseudo_prev.insert(mk, -1); }
                    }
                } else if es.pseudo_prev.count > 0 {
                    for part in 1..MOTION_PARTS {
                        let mk = motion_key(c, part);
                        if es.pseudo_prev.contains(mk) { es.pseudo_prev.insert(mk, -1); }
                    }
                }
            }
            style_element(es, c);
            if es.nodes[c].sdirty == 0 { es.sd_nodes.push(c); }
            let nst2 = es.nodes[c].style;
            if (orig_dirty == 4 || orig_dirty == 5) && !forced && old >= 0 && nst2 >= 0 && styles_anim_self_only(es, old, nst2) {
                es.nodes[c].sdirty = 3;
                recurse_forced = false;
            } else {
                es.nodes[c].sdirty = 2;
            }
        }
        let nst = es.nodes[c].style;
        if po_ok {
            if old < 0 || nst < 0 || !styles_paint_only_equal(es, c, old, nst) {
                po_ok = false;
            } else if old != nst {
                if po_len + 3 > 512 { po_ok = false; }
                else {
                    po_old[po_len] = old as i32; po_new[po_len] = nst as i32; po_node[po_len] = c as i32; po_flags[po_len] = po_cur_flags; po_len += 1;
                    let ob = st_before(es, old);
                    let nb = st_before(es, nst);
                    if ob >= 0 && ob != nb { po_old[po_len] = ob as i32; po_new[po_len] = nb as i32; po_node[po_len] = -1; po_flags[po_len] = 0; po_len += 1; }
                    let oa = st_after(es, old);
                    let na = st_after(es, nst);
                    if oa >= 0 && oa != na { po_old[po_len] = oa as i32; po_new[po_len] = na as i32; po_node[po_len] = -1; po_flags[po_len] = 0; po_len += 1; }
                }
            }
        }
        if es.flow_ver == es.dom_ver {
            if !flow_compatible(es, c, old) { es.flow_ver = -1; }
            // One inline change, confined to non-inherited box sizes,
            // padding or margins. Reflow still visits this subtree.
            else if c == es.flow_node && es.flow_inline && !es.sx_style_attr && !es.box_inherited &&
                !es.cq_used && !es.css_motion && es.css_moving.len == 0 && es.css_easing.len == 0 { return; }
        }
    }
    if es.nodes[c].name == A_SELECT || es.nodes[c].ns == NS_PICKER {
        // What a select offers inherits from its picker, all but the button.
        let sel = if es.nodes[c].ns == NS_PICKER { es.nodes[c].parent as i64 } else { c };
        let pick = picker_of(es, sel);
        if pick >= 0 {
            let button = select_button(es, sel);
            if c == sel {
                style_branch(es, pick, recurse_forced);
                if button >= 0 { style_branch(es, button, recurse_forced); }
                return;
            }
            var k = es.nodes[sel].first;
            while k >= 0 {
                if k != button && es.nodes[k].kind == NK_ELEMENT { style_branch(es, k, recurse_forced); }
                k = es.nodes[k].next;
            }
            return;
        }
        if c != sel { return; }
    }
    if es.any_parts && es.nodes[c].ns == 0 {
        var part = nd_parts(es, c);
        while part >= 0 {
            if part_shown(es, part) { style_branch(es, part, recurse_forced); }
            part = nd_parts(es, part);
        }
    }
    if is_details(es, c) {
        // All but the summary inherits from the ::details-content.
        let inside = nd_picker(es, c);
        style_branch(es, inside, recurse_forced);
        let label = nd_picker(es, inside);
        style_branch(es, label, recurse_forced);
        var k = es.nodes[c].first;
        while k >= 0 {
            if es.nodes[k].kind == NK_ELEMENT { style_branch(es, k, recurse_forced); }
            k = es.nodes[k].next;
        }
        return;
    }
    if !recurse_forced && style_targeted { return; }
    let csh = nd_shadow(es, c);
    if csh >= 0 {
        let prev_root = cur_style_root;
        if prev_root >= 0 { cur_style_root = csh; }
        style_walk(es, csh, recurse_forced);
        cur_style_root = prev_root;
    }
    if es.nodes[c].first >= 0 { style_walk(es, c, recurse_forced); }
}
struct PsigSlot { gen: i32 = 0, psig: i32 = 0, tag: i32 = 0, cls: i32 = 0, vals: i32 = 0, vars: i32 = 0, sig: i32 = 0 }
struct ElShareSlot { gen: i32 = 0, psig: i32 = 0, tag: i32 = 0, cls: i32 = 0, tpl_st: i32 = -1, csig: i32 = 0 }
var el_sh_active: bool = false;
var el_sh_mode: i64 = 0;
var pe_ba_impure: bool = false;
var psig_next: i64 = 2;
var psig_tab: PsigSlot[2048] = [PsigSlot {}; 2048];
var el_sh_tab: ElShareSlot[2048] = [ElShareSlot {}; 2048];

fn psig_intern(es: const Es&, psig: i64, tag: i64, cls: i64, vals: i64, vars: i64) -> i64 {
    let g = es.sh_cache_gen as! i32;
    let p32 = psig as! i32;
    let t32 = tag as! i32;
    let c32 = cls as! i32;
    let v32 = vals as! i32;
    let r32 = vars as! i32;
    var h = (psig * 131 + tag * 37 + cls * 17 + vals * 7 + vars) & 0x7FFFFFFF;
    var s = ((h * 2654435761) >> 21) & 2047;
    for _step in 8 {
        if psig_tab[s].gen != g {
            if psig_next >= 1900 { return 0; }
            let id = psig_next;
            psig_next += 1;
            psig_tab[s].gen = g;
            psig_tab[s].psig = p32;
            psig_tab[s].tag = t32;
            psig_tab[s].cls = c32;
            psig_tab[s].vals = v32;
            psig_tab[s].vars = r32;
            psig_tab[s].sig = id as! i32;
            return id;
        }
        if psig_tab[s].psig == p32 && psig_tab[s].tag == t32 && psig_tab[s].cls == c32 && psig_tab[s].vals == v32 && psig_tab[s].vars == r32 {
            return psig_tab[s].sig as i64;
        }
        s = (s + 1) & 2047;
    }
    return 0;
}
fn psig_for_node(es: Es&, parent_sig: i64, n: i64, cls_known: bool, cls_atom0: i64) -> i64 {
    if parent_sig <= 0 || !el_sh_active || es.nodes[n].ns != 0 || es.nodes[n].state != 0 || nd_shadow(es, n) >= 0 { return 0; }
    if holds_focus(es, n) { return 0; }
    let nm = es.nodes[n].name;
    let st = es.nodes[n].style;
    if st < 0 { return 0; }
    let ss = es.styles[st];
    if st_zoom(es, st) != 1.0 || ss.fabs || ss.parts || ss.cols || ss.broken || ss.deep { return 0; }
    var cls_atom = cls_atom0;
    if !cls_known {
        let a0 = es.nodes[n].attr;
        if a0 < 0 { cls_atom = -1; }
        else if es.attrs[a0].next < 0 && es.attrs[a0].ns == 0 && es.attrs[a0].name == A_CLASS {
            let c0, cn = node_classes_v(es, n, es.attrs[a0].val);
            if cn == 0 { cls_atom = -2; }
            else if cn == 1 { cls_atom = es.cls_pool[c0]; }
            else if cn <= 32 && es.strs[es.attrs[a0].val].len <= 256 { cls_atom = intern(es, es.attrs[a0].val); }
            else { return 0; }
        } else if es.attrs[a0].next < 0 && es.attrs[a0].ns == 0 && es.attrs[a0].name == A_STYLE && es.attrs[a0].resolved < 0 && es.strs[es.attrs[a0].val].len <= 256 {
            cls_atom = -1000000 - intern(es, es.attrs[a0].val);
        } else { return 0; }
    }
    return psig_intern(es, parent_sig, nm, cls_atom, ss.values, ss.vars);
}
recursive fn style_tree_sig(es: Es&, n: i64, parent_sig: i64) {
    let parent_st = if parent_sig > 0 { es.nodes[n].style } else { -1 };
    let sgen = es.sh_cache_gen as! i32;
    var qbody: i64 = -1;
    if es.doc_quirks && n == doc_element(es) {
        var b = es.nodes[n].first;
        while b >= 0 {
            if es.nodes[b].kind == NK_ELEMENT && es.nodes[b].ns == 0 && es.nodes[b].name == A_BODY { qbody = b; break; }
            b = es.nodes[b].next;
        }
        if qbody >= 0 { style_element(es, qbody); }
    }
    var c: i64 = es.nodes[n].first;
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT {
            var hit_csig: i64 = -1;
            var c_cls_known = false;
            var c_cls_atom: i64 = -1;
            let csh = nd_shadow(es, c);
            if c == qbody {}
            else if el_sh_active && parent_sig > 0 && !is_details(es, c) && es.nodes[c].ns == 0 && es.nodes[c].state == 0 && csh < 0 &&
                    c != es.focus && (es.css_over.count == 0 || !es.css_over.contains(c)) && !is_disableable(es, c) {
                let nm = es.nodes[c].name;
                var ok_attr = false;
                let a0 = es.nodes[c].attr;
                if a0 < 0 { ok_attr = true; c_cls_known = true; c_cls_atom = -1; }
                else if es.attrs[a0].next < 0 && es.attrs[a0].ns == 0 {
                    let an = es.attrs[a0].name;
                    if an == A_CLASS {
                        let c0, cn = node_classes_v(es, c, es.attrs[a0].val);
                        if cn == 0 { ok_attr = true; c_cls_known = true; c_cls_atom = -2; }
                        else if cn == 1 {
                            c_cls_known = true;
                            c_cls_atom = es.cls_pool[c0];
                            ok_attr = true;
                        } else if cn <= 32 && es.strs[es.attrs[a0].val].len <= 256 {
                            c_cls_known = true;
                            c_cls_atom = intern(es, es.attrs[a0].val);
                            ok_attr = true;
                        }
                    } else if an == A_STYLE && es.attrs[a0].resolved < 0 && es.strs[es.attrs[a0].val].len <= 256 {
                        c_cls_known = true;
                        c_cls_atom = -1000000 - intern(es, es.attrs[a0].val);
                        ok_attr = true;
                    }
                }
                if ok_attr {
                    let p32 = parent_sig as! i32;
                    let t32 = nm as! i32;
                    let cl32 = c_cls_atom as! i32;
                    let h = (parent_sig * 131 + nm * 37 + c_cls_atom) & 0x7FFFFFFF;
                    var slot = ((h * 2654435761) >> 21) & 2047;
                    var found: i64 = -1;
                    var empty_slot: i64 = -1;
                    var evict_slot: i64 = -1;
                    for _step in 8 {
                        if el_sh_tab[slot].gen != sgen { empty_slot = slot; break; }
                        if el_sh_tab[slot].psig == p32 && el_sh_tab[slot].tag == t32 && el_sh_tab[slot].cls == cl32 {
                            found = slot;
                            break;
                        }
                        if evict_slot < 0 && el_sh_tab[slot].psig != p32 { evict_slot = slot; }
                        slot = (slot + 1) & 2047;
                    }
                    if empty_slot < 0 { empty_slot = evict_slot; }
                    if found >= 0 {
                        let tpl = el_sh_tab[found].tpl_st as i64;
                        var s = es.styles[tpl];
                        s.node = c as i32;
                        s.parent = parent_st as i32;
                        let st = es.styles.len;
                        es.styles.push(s);
                        es.nodes[c].style = st as i32;
                        hit_csig = el_sh_tab[found].csig as i64;
                    } else {
                        es.node_dependent = false;
                        es.sh_track_impure = true;
                        es.sh_impure_hit = false;
                        let m0_c = es.css_moving.len;
                        let e0_c = es.css_easing.len;
                        style_under(es, c, parent_st);
                        let impure_hit = es.sh_impure_hit;
                        es.sh_track_impure = false;
                        if es.cq_used || es.any_parts { el_sh_active = false; el_sh_mode = 0; }
                        else if empty_slot >= 0 && !impure_hit && !es.matched_starting && es.css_moving.len == m0_c && es.css_easing.len == e0_c {
                            let st = es.nodes[c].style;
                            if st >= 0 && !es.node_dependent && es.hints.len == 0 {
                                let ss = es.styles[st];
                                if ss.extra < 0 && !list_display(s_kw(es, st, X_DISPLAY)) {
                                    let cs = psig_for_node(es, parent_sig, c, true, c_cls_atom);
                                    el_sh_tab[empty_slot].gen = sgen;
                                    el_sh_tab[empty_slot].psig = p32;
                                    el_sh_tab[empty_slot].tag = t32;
                                    el_sh_tab[empty_slot].cls = cl32;
                                    el_sh_tab[empty_slot].tpl_st = st as! i32;
                                    el_sh_tab[empty_slot].csig = cs as! i32;
                                    hit_csig = cs;
                                }
                            }
                        }
                    }
                } else {
                    style_under(es, c, parent_st);
                    if es.cq_used || es.any_parts { el_sh_active = false; el_sh_mode = 0; }
                }
            } else {
                style_element(es, c);
                if es.nodes[c].name == A_SELECT && es.nodes[c].ns == 0 {
                    let pick = picker_of(es, c);
                    if pick >= 0 { style_element(es, pick); }
                }
                if is_details(es, c) {
                    let inside = nd_picker(es, c);
                    style_element(es, inside);
                    let label = nd_picker(es, inside);
                    style_element(es, label);
                }
                if es.any_parts && es.nodes[c].ns == 0 { parts_style(es, c); }
                if es.cq_used || es.any_parts { el_sh_active = false; el_sh_mode = 0; }
            }
            if csh >= 0 {
                let prev_root = cur_style_root;
                if prev_root >= 0 { cur_style_root = csh; }
                style_tree_sig(es, csh, 0);
                cur_style_root = prev_root;
            }
            let f = es.nodes[c].first;
            if f >= 0 && (es.nodes[f].kind == NK_ELEMENT || es.nodes[f].next >= 0) {
                var csig: i64 = 0;
                if el_sh_active && csh < 0 && !is_details(es, c) {
                    if hit_csig > 0 { csig = hit_csig; }
                    else {
                        let base_sig = if parent_sig > 0 { parent_sig } else if es.nodes[n].kind == NK_DOCUMENT { 1 } else { 0 };
                        csig = psig_for_node(es, base_sig, c, c_cls_known, c_cls_atom);
                        if csig <= 0 { csig = 16777216 + c; }
                    }
                }
                style_tree_sig(es, c, csig);
            }
        }
        c = es.nodes[c].next;
    }
}
recursive fn style_tree(es: Es&, n: i64) {
    style_tree_sig(es, n, 0);
}
// Marks where an element's own custom properties start, when there are any
// that aren't inherited.
fn css_vars_start(es: Es&, up: i64) -> i64 {
    if es.regs.len == 0 { return up; }
    es.cvars.push(CssVar { name: -2, val: -1, next: up as i32, lev: 0, how: 3 });
    return es.cvars.len - 1;
}
// Full cascades need the before-change values to start new transitions.
// A partial cascade appends rows, often many generations for a single
// element. Only current node references can reach those values later.
fn freeze_values(es: Es&) {
    es.css_prev.clear();
    let rows = es.cvals.len / NX;
    if rows <= 64 || rows <= es.nodes.len {
        es.css_prev.append(es.cvals[..]);
        return;
    }
    let base = es.ktmp.len;
    es.ktmp.resize(base + rows, -1);
    for i in es.nodes.len {
        let start = es.nodes[i].values_prev;
        if start < 0 { continue; }
        let k = base + start / NX;
        if es.ktmp[k] < 0 {
            es.ktmp[k] = es.css_prev.len;
            es.css_prev.append(es.cvals[start..start + NX]);
        }
        es.nodes[i].values_prev = es.ktmp[k] as i32;
    }
    // Generated boxes do not have their own DNode. Remap their saved
    // value offsets as well when compacting the before-change snapshot.
    if es.pseudo_prev.count > 0 {
        for i in es.nodes.len {
            if es.nodes[i].kind != NK_ELEMENT { continue; }
            for part in 1..MOTION_PARTS {
                let key = motion_key(i, part);
                let start = dict_or(es.pseudo_prev, key, -1);
                if start < 0 { continue; }
                es.pseudo_prev.insert(key, es.css_prev.len);
                es.css_prev.append(es.cvals[start..start + NX]);
            }
        }
    }
    es.ktmp.resize(base);
}
fn motion_style(es: const Es&, n: i64, part: i64) -> i64 {
    let st = es.nodes[n].style;
    if st < 0 || part == 0 { return st; }
    if part == 1 { return st_before(es, st); }
    if part == 2 { return st_after(es, st); }
    if part == 4 { return st_first_line(es, st); }
    if part == MOTION_BACKDROP { return st_backdrop(es, st); }
    if part == MOTION_GLYPH { return st_glyph(es, st); }
    return st_marker(es, st);
}
fn motion_name(es: Es&, part: i64, n: i64) -> i64 {
    if part == MOTION_GLYPH { return glyph_name(es, n); }
    if part == 1 { return W_BEFORE; }
    if part == 2 { return W_AFTER; }
    if part == 3 { return atom(es, "marker"); }
    if part == 4 { return atom(es, "first-line"); }
    if part == MOTION_BACKDROP { return atom(es, "backdrop"); }
    return -1;
}
fn remember_values(es: Es&) {
    es.pseudo_prev.clear();
    for i in es.nodes.len {
        let st = es.nodes[i].style;
        if st >= 0 && es.starting_rules.count > 0 && !style_displayed(es, st) {
            es.nodes[i].values_prev = -1;
            continue;
        }
        es.nodes[i].values_prev = if st < 0 { -1 } else { es.styles[st].values };
        if st >= 0 && es.styles[st].extra >= 0 {
            for part in 1..MOTION_PARTS {
                let ps = motion_style(es, i, part);
                if ps >= 0 { es.pseudo_prev.insert(motion_key(i, part), es.styles[ps].values); }
            }
        }
    }
}
fn style_reset_vals(es: Es&, st: i64, parent: i64, at: i64) {
    if parent >= 0 {
        let pv = es.styles[parent].values as i64;
        for p in es.css_inh_list { es.cvals[at + (p as i64)] = es.cvals[pv + (p as i64)]; }
    }
    // Reapplying the cascade for animation starts from the same
    // inherited scale. style_zoom applies the element's own zoom once.
    if es.has_math {
        es.styles[st].math_depth = if parent >= 0 { es.styles[parent].math_depth } else { 0 };
        es.styles[st].math_flags = if parent >= 0 { es.styles[parent].math_flags } else { 0 };
        let n = es.styles[st].node;
        // Every MathML element is a box of its own. ::before and the like,
        // whose parent is the style of the same node, are not.
        if n >= 0 && es.nodes[n].ns == 2 && (parent < 0 || es.styles[parent].node != n) { es.cvals[at + X_DISPLAY] = cv_kw(W_BLOCK_MATH); }
    }
    st_set_zoom(es, st, 1.0);
    if parent >= 0 {
        let z = st_zoom(es, parent);
        if z != 1.0 {
            if in_drawing(es, es.styles[st].node, es.styles[parent].node) { style_scale(es, st, 1.0 / z, true); }
            else { st_set_zoom(es, st, z); style_scale(es, st, z, false); }
        }
    }
}
fn style_reset(es: Es&, st: i64) {
    es.styles[st].own_color = false;
    es.styles[st].dressed = 0;
    es.styles[st].has_own_kept = false;
    let parent = es.styles[st].parent;
    es.styles[st].kept_mask = if parent >= 0 { es.styles[parent].kept_mask } else { 0 };
    let at = es.styles[st].values as i64;
    es.cvals[at..at + NX].copy_from(es.css_init[..]);
    style_reset_vals(es, st, parent, at);
}
// Start a style inheriting from `parent` (a style index or -1).
fn style_new(es: Es&, node: i64, parent: i64) -> i64 {
    let st = es.styles.len;
    var vars: i64 = -1;
    var feat_owner: i32 = -1;
    var kept_mask: u64 = 0;
    if parent >= 0 {
        vars = es.styles[parent].vars;
        feat_owner = es.styles[parent].feat_owner;
        kept_mask = es.styles[parent].kept_mask;
    }
    vars = css_vars_start(es, vars);
    let at = es.cvals.len;
    es.styles.push(Style { node: node as i32, parent: parent as i32, values: at as i32, vars: vars as i32, feat_owner: feat_owner, kept_mask: kept_mask });
    es.cvals.append(es.css_init[..]);
    style_reset_vals(es, st, parent, at);
    return st;
}
// What a drawing shows is as big as it is whatever the zoom, which the drawing
// as a whole has.
fn in_drawing(es: const Es&, n: i64, up: i64) -> bool { return n >= 0 && up >= 0 && es.nodes[n].ns == 1 && es.nodes[up].ns == 1; }
// Makes the lengths a style has so far, those it inherits or the others, k times as long.
fn style_scale(es: Es&, st: i64, k: f64, inherited: bool) {
    for p in NX {
        if es.css_inh[p] != inherited { continue; }
        let x = es.cvals[es.styles[st].values + p];
        if x.k == CV_LEN && x.a != 0.0 { es.cvals[es.styles[st].values + p].a = x.a * k; }
    }
}
// What its own zoom does to a style.
fn style_zoom(es: Es&, st: i64) {
    let own = s_num(es, st, X_ZOOM, 1.0);
    let up = es.styles[st].parent;
    if own == 1.0 || own <= 0.0 || (up >= 0 && in_drawing(es, es.styles[st].node, es.styles[up].node)) { return; }
    st_set_zoom(es, st, st_zoom(es, st) * own);
    style_scale(es, st, own, true);
    style_scale(es, st, own, false);
}
// How much a style's lengths are its parent's.
fn style_grown(es: const Es&, st: i64) -> f64 {
    let up = es.styles[st].parent;
    if up < 0 { return st_zoom(es, st); }
    return st_zoom(es, st) / st_zoom(es, up);
}
var pe_el_mask: i64 = 0;
var pe_line: i64 = -1;
var pe_before_mask: i64 = 0;
var pe_after_mask: i64 = 0;
var pe_before_tag: i64 = -2;
var pe_after_tag: i64 = -2;
var pe_ptag_only: i64 = -2;
var idx_anc_impure: bool = false;
var idx_global_impure: bool = false;
struct RuleSlot { gen: i32 = 0, key: i32 = 0, val: i32 = -1, flags: i32 = 0 }
var rule_idx_gen: i64 = 0;
var tag_rf_n: i64 = 0;
var cls_rf_n: i64 = 0;
var attr_rf_n: i64 = 0;
var tag_rf_over: bool = false;
var cls_rf_over: bool = false;
var attr_rf_over: bool = false;
var pe_el_univ_head: i64 = -1;
var pe_before_univ_head: i64 = -1;
var pe_after_univ_head: i64 = -1;
var pe_el_pseudo_head: i32[40] = [-1; 40];
var tag_rf_tab: RuleSlot[1024] = [RuleSlot {}; 1024];
var cls_rf_tab: RuleSlot[4096] = [RuleSlot {}; 4096];
var attr_rf_tab: RuleSlot[256] = [RuleSlot {}; 256];

fn rf_put_tag(rgen: i32, key: i64, idx: i64, impure: bool) -> i64 {
    let k32 = key as! i32;
    let fl = if impure { 1 as i32 } else { 0 as i32 };
    var s = (((key & 0x7FFFFFFF) * 2654435761) >> 22) & 1023;
    loop {
        if tag_rf_tab[s].gen != rgen {
            if tag_rf_n >= 768 { tag_rf_over = true; return -2; }
            tag_rf_tab[s].gen = rgen;
            tag_rf_tab[s].key = k32;
            tag_rf_tab[s].val = idx as! i32;
            tag_rf_tab[s].flags = fl;
            tag_rf_n += 1;
            return -1;
        }
        if tag_rf_tab[s].key == k32 {
            let prev = tag_rf_tab[s].val as i64;
            tag_rf_tab[s].val = idx as! i32;
            tag_rf_tab[s].flags = tag_rf_tab[s].flags | fl;
            return prev;
        }
        s = (s + 1) & 1023;
    }
    return -1;
}
fn rf_put_cls(rgen: i32, key: i64, idx: i64, impure: bool) -> i64 {
    let k32 = key as! i32;
    let fl = if impure { 1 as i32 } else { 0 as i32 };
    var s = (((key & 0x7FFFFFFF) * 2654435761) >> 20) & 4095;
    loop {
        if cls_rf_tab[s].gen != rgen {
            if cls_rf_n >= 3072 { cls_rf_over = true; return -2; }
            cls_rf_tab[s].gen = rgen;
            cls_rf_tab[s].key = k32;
            cls_rf_tab[s].val = idx as! i32;
            cls_rf_tab[s].flags = fl;
            cls_rf_n += 1;
            return -1;
        }
        if cls_rf_tab[s].key == k32 {
            let prev = cls_rf_tab[s].val as i64;
            cls_rf_tab[s].val = idx as! i32;
            cls_rf_tab[s].flags = cls_rf_tab[s].flags | fl;
            return prev;
        }
        s = (s + 1) & 4095;
    }
    return -1;
}
fn rf_get_tag(rgen: i32, key: i64) -> i64 {
    let k32 = key as! i32;
    var s = (((key & 0x7FFFFFFF) * 2654435761) >> 22) & 1023;
    loop {
        if tag_rf_tab[s].gen != rgen { return -1; }
        if tag_rf_tab[s].key == k32 { return tag_rf_tab[s].val as i64; }
        s = (s + 1) & 1023;
    }
    return -1;
}
fn rf_get_cls(rgen: i32, key: i64) -> i64 {
    let k32 = key as! i32;
    var s = (((key & 0x7FFFFFFF) * 2654435761) >> 20) & 4095;
    loop {
        if cls_rf_tab[s].gen != rgen { return -1; }
        if cls_rf_tab[s].key == k32 { return cls_rf_tab[s].val as i64; }
        s = (s + 1) & 4095;
    }
    return -1;
}
fn rf_put_attr(rgen: i32, key: i64, idx: i64, impure: bool) -> i64 {
    let k32 = key as! i32;
    let fl = if impure { 1 as i32 } else { 0 as i32 };
    var s = (((key & 0x7FFFFFFF) * 2654435761) >> 24) & 255;
    loop {
        if attr_rf_tab[s].gen != rgen {
            if attr_rf_n >= 192 { attr_rf_over = true; return -2; }
            attr_rf_tab[s].gen = rgen;
            attr_rf_tab[s].key = k32;
            attr_rf_tab[s].val = idx as! i32;
            attr_rf_tab[s].flags = fl;
            attr_rf_n += 1;
            return -1;
        }
        if attr_rf_tab[s].key == k32 {
            let prev = attr_rf_tab[s].val as i64;
            attr_rf_tab[s].val = idx as! i32;
            attr_rf_tab[s].flags = attr_rf_tab[s].flags | fl;
            return prev;
        }
        s = (s + 1) & 255;
    }
    return -1;
}
fn rf_get_attr(rgen: i32, key: i64) -> i64 {
    let k32 = key as! i32;
    var s = (((key & 0x7FFFFFFF) * 2654435761) >> 24) & 255;
    loop {
        if attr_rf_tab[s].gen != rgen { return -1; }
        if attr_rf_tab[s].key == k32 { return attr_rf_tab[s].val as i64; }
        s = (s + 1) & 255;
    }
    return -1;
}
fn rf_tag_impure(rgen: i32, key: i64) -> bool {
    let k32 = key as! i32;
    var s = (((key & 0x7FFFFFFF) * 2654435761) >> 22) & 1023;
    loop {
        if tag_rf_tab[s].gen != rgen { return false; }
        if tag_rf_tab[s].key == k32 { return (tag_rf_tab[s].flags & 1) != 0; }
        s = (s + 1) & 1023;
    }
    return false;
}
fn rf_cls_impure(rgen: i32, key: i64) -> bool {
    let k32 = key as! i32;
    var s = (((key & 0x7FFFFFFF) * 2654435761) >> 20) & 4095;
    loop {
        if cls_rf_tab[s].gen != rgen { return false; }
        if cls_rf_tab[s].key == k32 { return (cls_rf_tab[s].flags & 1) != 0; }
        s = (s + 1) & 4095;
    }
    return false;
}
recursive fn sel_simple_pure(es: const Es&, at: i64, is_anc: bool) -> bool {
    let sk = es.sel[at];
    if sk == SK_TAG || sk == SK_CLASS || sk == SK_ID || sk == SK_NS || sk == SK_UNIV { return true; }
    if sk == SK_ATTR { return (es.sel[at + 4] & AS_ANY) == 0 && es.sel[at + 1] != A_CLASS; }
    if sk == SK_PSEUDO {
        let ps = es.sel[at + 1];
        if ps == PS_ROOT || ps == PS_FOCUS || ps == PS_FOCUS_VISIBLE || ps == PS_FOCUS_WITHIN || ps == PS_HOVER ||
            ps == PS_OPEN || ps == PS_LINK || ps == PS_POPOVER || ps == PS_MODAL || ps == PS_NEVER ||
            ps == PS_ALWAYS || ps == PS_INDETERMINATE || ps == PS_TOOL || ps == PS_REQUIRED || ps == PS_OPTIONAL { return true; }
        if is_anc && (ps == PS_DISABLED || ps == PS_ENABLED) { return true; }
        return false;
    }
    if sk == SK_NOT || sk == SK_IS {
        let l = es.sel[at + 1];
        let cnt = es.sel[l];
        for i in cnt {
            let c = es.sel[l + 1 + i];
            if es.sel[c + 2] != 1 { return false; }
            let simples = es.sel[c + 4];
            for k in es.sel[c + 5] {
                if !sel_simple_pure(es, simples + k * 5, is_anc) { return false; }
            }
        }
        return true;
    }
    return false;
}
fn sel_rule_purity(es: const Es&, c: i64) -> bool, bool {
    let ncomp = es.sel[c + 2];
    var subj_impure = false;
    var anc_impure = false;
    for ci in ncomp {
        let at = c + 3 + ci * 3;
        let comb = es.sel[at];
        if ci + 1 < ncomp && comb != ' ' && comb != '>' {
            if ci == 0 { subj_impure = true; } else { anc_impure = true; }
        }
        let simples = es.sel[at + 1];
        let is_anc = ci > 0;
        for k in es.sel[at + 2] {
            if !sel_simple_pure(es, simples + k * 5, is_anc) {
                if is_anc { anc_impure = true; } else { subj_impure = true; }
            }
        }
    }
    return subj_impure, anc_impure;
}

var anc_attr_bloom: u64[4] = [0; 4];
var anc_cls_bloom: u64[4] = [0; 4];
var anc_id_bloom: u64[4] = [0; 4];
var sib_attr_bloom: u64[4] = [0; 4];
var sib_cls_bloom: u64[4] = [0; 4];
var sib_id_bloom: u64[4] = [0; 4];
var sx_sib_in_anc: bool = false;
var sib_anc_any: bool = false;
var sib_anc_has_tag: bool = false;
var sib_anc_has_cls: bool = false;
var sib_anc_has_attr: bool = false;
var sib_anc_tag: u64[4] = [0; 4];
var sib_anc_cls: u64[4] = [0; 4];
var sib_anc_attr: u64[4] = [0; 4];
var sx_has_in_anc: bool = false;
var sx_empty_in_anc: bool = false;

inline fn bloom256_set(b: u64[:], atom_id: i64) {
    let w = (atom_id >> 6) & 3;
    b[w] = b[w] | ((1 as u64) << ((atom_id & 63) as u64));
}
inline fn bloom256_has(b: const u64[:], atom_id: i64) -> bool {
    return (b[(atom_id >> 6) & 3] & ((1 as u64) << ((atom_id & 63) as u64))) != 0;
}

recursive fn sel_compound_has_sib_dep(es: const Es&, simples: i64, nsim: i64, depth: i64) -> bool {
    if depth > 6 { return true; }
    for k in nsim {
        let sat = simples + k * 5;
        let sk = es.sel[sat];
        if sk == SK_NTH || sk == SK_HAS || (sk == SK_PSEUDO && es.sel[sat + 1] == PS_EMPTY) { return true; }
        if sk == SK_NOT || sk == SK_IS {
            let l = es.sel[sat + 1];
            let cnt = es.sel[l];
            for i in cnt {
                let c = es.sel[l + 1 + i];
                if es.sel[c + 2] > 1 && (es.sel[c + 3] == '+' || es.sel[c + 3] == '~') { return true; }
                if sel_compound_has_sib_dep(es, es.sel[c + 4], es.sel[c + 5], depth + 1) { return true; }
            }
        }
    }
    return false;
}
fn sel_record_sib_anc(es: const Es&, simples: i64, nsim: i64) {
    sx_sib_in_anc = true;
    if sib_anc_any { return; }
    if !pe_index_compound(es, simples, nsim, true,
        sib_anc_has_tag, sib_anc_has_cls, sib_anc_has_attr,
        sib_anc_tag[..], sib_anc_cls[..], sib_anc_attr[..], 0) {
        sib_anc_any = true;
    }
}
recursive fn sel_record_list_ex(es: Es&, l: i64, in_anc: bool, in_sib: bool, el_guarded: bool, in_has: bool) {
    for i in es.sel[l] { sel_record_dep_ex(es, es.sel[l + 1 + i], in_anc, in_sib, el_guarded, in_has); }
}
recursive fn sel_record_list(es: Es&, l: i64, in_anc: bool, in_sib: bool) {
    sel_record_list_ex(es, l, in_anc, in_sib, false, false);
}
recursive fn sel_record_dep(es: Es&, c: i64, in_anc: bool, in_sib: bool) {
    sel_record_dep_ex(es, c, in_anc, in_sib, false, false);
}
recursive fn sel_record_dep_ex(es: Es&, c: i64, in_anc: bool, in_sib: bool, el_guarded: bool, in_has: bool) {
    let ncomp = es.sel[c + 2];
    var anc = in_anc;
    var sib = in_sib;
    for ci in ncomp {
        let at = c + 3 + ci * 3;
        let simples = es.sel[at + 1];
        let nsim = es.sel[at + 2];
        let comb = es.sel[at];
        let has_next_sib = ci + 1 < ncomp && (comb == '+' || comb == '~');
        let guarded_here = ci == 0 && el_guarded;
        var comp_sib_anc = false;
        if anc && !in_has && !guarded_here {
            if has_next_sib || sel_compound_has_sib_dep(es, simples, nsim, 0) {
                comp_sib_anc = true;
            }
        }
        let child_guarded = guarded_here || (anc && !in_has && pe_index_compound(es, simples, nsim, false,
            sib_anc_has_tag, sib_anc_has_cls, sib_anc_has_attr,
            sib_anc_tag[..], sib_anc_cls[..], sib_anc_attr[..], 0));
        if comp_sib_anc {
            sel_record_sib_anc(es, simples, nsim);
        }
        for k in nsim {
            let sat = simples + k * 5;
            let sk = es.sel[sat];
            if anc && sk == SK_HAS { sx_has_in_anc = true; }
            if anc && sk == SK_PSEUDO && es.sel[sat + 1] == PS_EMPTY { sx_empty_in_anc = true; }
            if anc || sib {
                if sk == SK_ID {
                    let aid = intern(es, es.sel[sat + 1]);
                    if anc { bloom256_set(anc_id_bloom[..], aid); }
                    if sib { bloom256_set(sib_id_bloom[..], aid); }
                } else if sk == SK_CLASS {
                    let aid = es.sel[sat + 1];
                    if anc { bloom256_set(anc_cls_bloom[..], aid); }
                    if sib { bloom256_set(sib_cls_bloom[..], aid); }
                } else if sk == SK_ATTR {
                    let d = es.sel[sat + 4];
                    if (d & AS_ANY) != 0 {
                        for wi in 4 {
                            if anc { anc_attr_bloom[wi] = ~(0 as u64); }
                            if sib { sib_attr_bloom[wi] = ~(0 as u64); }
                        }
                    } else {
                        let a1 = es.sel[sat + 1];
                        let raw = d / 256;
                        if anc {
                            bloom256_set(anc_attr_bloom[..], a1);
                            if raw >= 0 { bloom256_set(anc_attr_bloom[..], raw); }
                        }
                        if sib {
                            bloom256_set(sib_attr_bloom[..], a1);
                            if raw >= 0 { bloom256_set(sib_attr_bloom[..], raw); }
                        }
                    }
                }
            }
            if sk == SK_NOT || sk == SK_IS { sel_record_list_ex(es, es.sel[sat + 1], anc, sib, child_guarded, in_has); }
            else if sk == SK_NTH && es.sel[sat + 4] >= 0 { sel_record_list_ex(es, es.sel[sat + 4], anc, true, child_guarded, in_has); }
            else if sk == SK_HAS { sel_record_list_ex(es, es.sel[sat + 1], true, true, false, true); }
        }
        if ci + 1 < ncomp {
            if comb == '+' || comb == '~' {
                sib = true;
            }
            else { anc = true; }
        }
    }
}

fn css_indexable_pseudo(ps: i64) -> bool {
    return ps == PS_ROOT || ps == PS_FOCUS || ps == PS_FOCUS_VISIBLE || ps == PS_FOCUS_WITHIN ||
        ps == PS_HOVER || ps == PS_DISABLED || ps == PS_ENABLED || ps == PS_POPOVER || ps == PS_MODAL;
}
var pe_b_c_any: bool = false;
var pe_b_c_has_tag: bool = false;
var pe_b_c_has_cls: bool = false;
var pe_b_c_has_attr: bool = false;
var pe_b_c_tag: u64[4] = [0; 4];
var pe_b_c_cls: u64[4] = [0; 4];
var pe_b_c_attr: u64[4] = [0; 4];
var pe_a_c_any: bool = false;
var pe_a_c_has_tag: bool = false;
var pe_a_c_has_cls: bool = false;
var pe_a_c_has_attr: bool = false;
var pe_a_c_tag: u64[4] = [0; 4];
var pe_a_c_cls: u64[4] = [0; 4];
var pe_a_c_attr: u64[4] = [0; 4];
var pe_a_content_atom: i64 = -1;
var pe_a_all_atom: i64 = -1;

fn rule_has_content(es: const Es&, r: CssRule, a_content: i64, a_all: i64) -> bool {
    let d0 = r.d0 as i64;
    let dn = r.dn as i64;
    for k in dn {
        let d = es.decls[d0 + k];
        if (d.prop as i64) == X_CONTENT { return true; }
        if d.prop == -3 || d.prop == -4 {
            let nm = d.name as i64;
            if nm == a_content || nm == a_all { return true; }
        }
    }
    return false;
}

// Recursively check whether a subject compound (or every branch of an :is() inside it)
// has an indexable tag, class, attr, or id constraint, and record those bits when commit == true.
recursive fn pe_index_compound(es: const Es&, simples: i64, nsim: i64, commit: bool,
        has_tag: bool&, has_cls: bool&, has_attr: bool&,
        tag_b: u64[:], cls_b: u64[:], attr_b: u64[:], depth: i64) -> bool {
    if es.doc_quirks || depth > 4 { return false; }
    var best_kind: i64 = 0;
    var best_what: i64 = -1;
    var is_list: i64 = -1;
    for k in nsim {
        let at = simples + k * 5;
        let sk = es.sel[at];
        let a = es.sel[at + 1];
        if sk == SK_ID {
            best_kind = 4; best_what = A_ID; break;
        } else if sk == SK_CLASS && a >= 0 {
            best_kind = 2; best_what = a; break;
        } else if sk == SK_ATTR && best_kind == 0 {
            let d = es.sel[at + 4];
            if (d & AS_ANY) == 0 && d / 256 == a && a >= 0 { best_kind = 4; best_what = a; }
        } else if sk == SK_TAG && best_kind == 0 && es.sel[at + 2] == a && a >= 0 {
            best_kind = 1; best_what = a;
        } else if sk == SK_IS && is_list < 0 {
            is_list = a;
        }
    }
    if best_kind != 0 {
        if commit {
            if best_kind == 1 { has_tag = true; bloom256_set(tag_b, best_what); }
            else if best_kind == 2 { has_cls = true; bloom256_set(cls_b, best_what); }
            else if best_kind == 4 { has_attr = true; bloom256_set(attr_b, best_what); }
        }
        return true;
    }
    if is_list >= 0 {
        let n = es.sel[is_list];
        if n <= 0 { return false; }
        for i in n {
            let c = es.sel[is_list + 1 + i];
            if !pe_index_compound(es, es.sel[c + 4], es.sel[c + 5], false, has_tag, has_cls, has_attr, tag_b, cls_b, attr_b, depth + 1) {
                return false;
            }
        }
        if commit {
            for i in n {
                let c = es.sel[is_list + 1 + i];
                let _ = pe_index_compound(es, es.sel[c + 4], es.sel[c + 5], true, has_tag, has_cls, has_attr, tag_b, cls_b, attr_b, depth + 1);
            }
        }
        return true;
    }
    return false;
}

// Check whether any active content-bearing ::before/::after rule actually matches `n`.
fn pseudo_content_rule_matches(es: Es&, n: i64, part: i64) -> bool {
    let pe = if part == 1 { W_BEFORE } else { W_AFTER };
    let cnt = if part == 1 { es.pe_b_c_act.len } else { es.pe_a_c_act.len };
    if cnt == 0 { return false; }
    let root = if cur_style_root >= 0 { cur_style_root } else { node_root(es, n) };
    let host = nd_shadow(es, n);
    let np = es.nodes[n].parent;
    let slot = if np >= 0 && es.nodes[np].kind == NK_ELEMENT && nd_shadow(es, np) >= 0 { slot_of(es, n) } else { -1 };
    for ci in cnt {
        let order = (if part == 1 { es.pe_b_c_act[ci] } else { es.pe_a_c_act[ci] }) as i64;
        let ar = es.act[order];
        let r = es.rules[ar.rule];
        if r.pe != pe { continue; }
        let is_part = es.sel[r.sel + 3] == 'p';
        var slotted = false;
        if is_part {
            var outer = nd_host(es, root);
            while outer >= 0 && node_root(es, outer) != ar.root {
                outer = nd_host(es, node_root(es, outer));
            }
            if outer < 0 { continue; }
        } else if ar.root >= 0 {
            slotted = es.sel[r.sel + 3] == 's';
            if slotted {
                var at = slot;
                while at >= 0 && node_root(es, at) != ar.root { at = slot_of(es, at); }
                if at < 0 { continue; }
            } else if ar.root != root && ar.root != host { continue; }
        }
        var sc_root: i64 = -1;
        if r.scope >= 0 {
            if es.sh_track_impure { es.sh_impure_hit = true; }
            sc_root = css_scope_match(es, n, r.scope, ar.root);
            if sc_root < 0 { continue; }
        }
        if !slotted {
            let is_host_rule = ar.root >= 0 && ar.root == host;
            if is_host_rule && r.scope >= 0 {
                if sc_root != n || !sel_uses_scope(es, r.sel) { continue; }
            } else if is_host_rule || ever_parsed_host {
                if is_host_rule != sel_hosts(es, r.sel, 0) { continue; }
            }
        }
        if is_part { es.part_target_root = ar.root; es.part_matched_host = -1; }
        let match_scope = if r.scope >= 0 { sc_root } else if is_part { ar.root as i64 } else { root };
        if sel_complex(es, n, r.sel, 0, match_scope) {
            if r.cont >= 0 {
                if es.sh_track_impure { es.sh_impure_hit = true; }
                if !cq_holds(es, n, r.cont, true, false) { continue; }
            }
            return true;
        }
    }
    return false;
}

fn can_match_pseudo_content(es: Es&, n: i64, nm: i64, part: i64, any_flag: bool,
        has_tag: bool, has_cls: bool, has_attr: bool,
        tag_b: const u64[:], cls_b: const u64[:], attr_b: const u64[:]) -> bool {
    if any_flag { return true; }
    if es.pseudo_motion && es.css_over.contains(motion_key(n, part)) { return true; }
    var hit = false;
    if has_tag && nm >= 0 && bloom256_has(tag_b, nm) { hit = true; }
    if !hit && has_attr {
        var a = es.nodes[n].attr;
        while a >= 0 {
            if es.attrs[a].ns == 0 && bloom256_has(attr_b, es.attrs[a].name) { hit = true; break; }
            a = es.attrs[a].next;
        }
    }
    if !hit && has_cls && !es.doc_quirks && (es.nodes[n].attr >= 0 || svg_motion_class(es, n) >= 0) {
        let c0, cn = node_classes(es, n);
        for k in cn {
            let aid = es.cls_pool[c0 + k];
            if aid >= 0 && bloom256_has(cls_b, aid) { hit = true; break; }
        }
    }
    if !hit { return false; }
    let cnt = if part == 1 { es.pe_b_c_act.len } else { es.pe_a_c_act.len };
    if cnt <= 128 { return pseudo_content_rule_matches(es, n, part); }
    return true;
}

// Sort the rules in effect by the id, class, tag, attribute or selective
// pseudo-class their last compound asks for, so that an element need only
// look at those it may match.
fn css_index(es: Es&) {
    es.rule_stale = false;
    es.rule_first.clear();
    es.rule_next.clear();
    es.rule_pes.clear();
    es.rule_next.resize(es.act.len, -1);
    rule_idx_gen += 1;
    let rgen = rule_idx_gen as! i32;
    tag_rf_n = 0;
    cls_rf_n = 0;
    attr_rf_n = 0;
    tag_rf_over = false;
    cls_rf_over = false;
    attr_rf_over = false;
    pe_el_univ_head = -1;
    pe_before_univ_head = -1;
    pe_after_univ_head = -1;
    for pi in 40 { pe_el_pseudo_head[pi] = -1; }
    pe_el_mask = 0;
    pe_line = -1;
    pe_before_mask = 0;
    pe_after_mask = 0;
    pe_before_tag = -2;
    pe_after_tag = -2;
    pe_ptag_only = -2;
    idx_anc_impure = false;
    idx_global_impure = false;
    pe_ba_impure = false;
    pe_b_c_any = false;
    pe_b_c_has_tag = false;
    pe_b_c_has_cls = false;
    pe_b_c_has_attr = false;
    pe_a_c_any = false;
    pe_a_c_has_tag = false;
    pe_a_c_has_cls = false;
    pe_a_c_has_attr = false;
    sx_sib_in_anc = false;
    sib_anc_any = false;
    sib_anc_has_tag = false;
    sib_anc_has_cls = false;
    sib_anc_has_attr = false;
    sx_has_in_anc = false;
    sx_empty_in_anc = false;
    es.pe_b_c_act.clear();
    es.pe_a_c_act.clear();
    pe_a_content_atom = atom(es, "content");
    pe_a_all_atom = atom(es, "all");
    let a_content = pe_a_content_atom;
    let a_all = pe_a_all_atom;
    for wi in 4 {
        anc_attr_bloom[wi] = 0;
        anc_cls_bloom[wi] = 0;
        anc_id_bloom[wi] = 0;
        sib_attr_bloom[wi] = 0;
        sib_cls_bloom[wi] = 0;
        sib_id_bloom[wi] = 0;
        sib_anc_tag[wi] = 0;
        sib_anc_cls[wi] = 0;
        sib_anc_attr[wi] = 0;
        pe_b_c_tag[wi] = 0;
        pe_b_c_cls[wi] = 0;
        pe_b_c_attr[wi] = 0;
        pe_a_c_tag[wi] = 0;
        pe_a_c_cls[wi] = 0;
        pe_a_c_attr[wi] = 0;
    }
    for j in es.act.len {
        let i = es.act.len - 1 - j;
        let ar = es.act[i];
        let r = es.rules[ar.rule];
        sel_record_dep(es, r.sel, false, false);
        var kind: i64 = 0;
        var what: i64 = 0;
        var pri: i64 = 0;
        let simples = es.sel[r.sel + 4];
        var ar_fl: u8 = 0;
        let nsim0 = es.sel[r.sel + 5];
        for k in nsim0 {
            let at = simples + k * 5;
            let a = es.sel[at + 1];
            let sk = es.sel[at];
            if sk == SK_ID && !es.doc_quirks { pri = 5; kind = 3; what = intern(es, a); }
            else if sk == SK_CLASS && !es.doc_quirks && pri < 4 { pri = 4; kind = 2; what = a; }
            else if sk == SK_TAG && pri < 3 && es.sel[at + 2] == a { pri = 3; kind = 1; what = a; }
            else if sk == SK_ATTR && pri < 2 {
                let d = es.sel[at + 4];
                if (d & AS_ANY) == 0 && d / 256 == a { pri = 2; kind = 4; what = a; }
            }
            else if sk == SK_PSEUDO && pri < 1 && css_indexable_pseudo(a) { pri = 1; kind = 5; what = a; }
            if sk == SK_PSEUDO {
                if a == PS_HOVER { ar_fl = ar_fl | 2; }
                else if a == PS_FOCUS || a == PS_FOCUS_VISIBLE || a == PS_FOCUS_WITHIN { ar_fl = ar_fl | 4; }
                else if a == PS_ACTIVE { ar_fl = ar_fl | 8; }
                else if a == PS_DISABLED { ar_fl = ar_fl | 16; }
            } else if sk == SK_IS && es.sel[a] == 1 {
                let ic = es.sel[a + 1];
                for ici in es.sel[ic + 2] {
                    let isims = es.sel[ic + 4 + ici * 3];
                    for ik in es.sel[ic + 5 + ici * 3] {
                        let iat = isims + ik * 5;
                        if es.sel[iat] == SK_PSEUDO {
                            let ia = es.sel[iat + 1];
                            if ia == PS_HOVER { ar_fl = ar_fl | 2; }
                            else if ia == PS_FOCUS || ia == PS_FOCUS_VISIBLE || ia == PS_FOCUS_WITHIN { ar_fl = ar_fl | 4; }
                            else if ia == PS_ACTIVE { ar_fl = ar_fl | 8; }
                        }
                    }
                }
            }
        }
        let ncomp_r = es.sel[r.sel + 2];
        for ci_r in 1..ncomp_r {
            let cs = es.sel[r.sel + 4 + ci_r * 3];
            for ck in es.sel[r.sel + 5 + ci_r * 3] {
                let cat = cs + ck * 5;
                let csk = es.sel[cat];
                let ca = es.sel[cat + 1];
                if csk == SK_PSEUDO {
                    if ca == PS_HOVER { ar_fl = ar_fl | 2; }
                    else if ca == PS_FOCUS || ca == PS_FOCUS_VISIBLE || ca == PS_FOCUS_WITHIN { ar_fl = ar_fl | 4; }
                    else if ca == PS_ACTIVE { ar_fl = ar_fl | 8; }
                } else if csk == SK_IS && es.sel[ca] == 1 {
                    let ic = es.sel[ca + 1];
                    for ici in es.sel[ic + 2] {
                        let isims = es.sel[ic + 4 + ici * 3];
                        for ik in es.sel[ic + 5 + ici * 3] {
                            let iat = isims + ik * 5;
                            if es.sel[iat] == SK_PSEUDO {
                                let ia = es.sel[iat + 1];
                                if ia == PS_HOVER { ar_fl = ar_fl | 2; }
                                else if ia == PS_FOCUS || ia == PS_FOCUS_VISIBLE || ia == PS_FOCUS_WITHIN { ar_fl = ar_fl | 4; }
                                else if ia == PS_ACTIVE { ar_fl = ar_fl | 8; }
                            }
                        }
                    }
                }
            }
        }
        if r.pe < 0 && (ar.root < 0 || ar.root == es.doc) && r.scope < 0 && r.cont < 0 && !es.doc_quirks &&
           (kind == 1 || kind == 2) && es.sel[r.sel + 2] == 1 && es.sel[r.sel + 3] == 0 && nsim0 == 1 {
            ar_fl = ar_fl | 1;
        }
        es.act[i].flags = ar_fl;
        if kind == 0 && es.sel[r.sel + 2] >= 2 && es.sel[r.sel + 3] == '>' && !sel_hosts(es, r.sel, 1) {
            let s1 = es.sel[r.sel + 7];
            for k in es.sel[r.sel + 8] {
                let at = s1 + k * 5;
                if es.sel[at] == SK_TAG && es.sel[at + 2] == es.sel[at + 1] {
                    kind = 6;
                    what = es.sel[at + 1];
                    break;
                }
            }
        }
        var subj_impure = false;
        if r.pe < 0 {
            if (ar.root >= 0 && ar.root != es.doc) || r.cont >= 0 || r.scope >= 0 { idx_anc_impure = true; }
            else {
                let si, ai = sel_rule_purity(es, r.sel);
                subj_impure = si;
                if ai { idx_anc_impure = true; }
                if (kind == 0 && si) || (kind == 4 && what == A_CLASS) { idx_global_impure = true; }
            }
        } else if r.pe == W_BEFORE || r.pe == W_AFTER {
            if (ar.root >= 0 && ar.root != es.doc) || r.cont >= 0 || r.scope >= 0 { idx_anc_impure = true; }
            else {
                let si, ai = sel_rule_purity(es, r.sel);
                if ai { idx_anc_impure = true; }
                if si || (kind == 4 && what == A_CLASS) { pe_ba_impure = true; }
            }
        }
        var stored = false;
        if r.pe < 0 {
            if kind == 1 && what >= 0 {
                let prev = rf_put_tag(rgen, what, i, subj_impure);
                if prev != -2 { es.rule_next[i] = prev; stored = true; }
            } else if kind == 2 && what >= 0 {
                let prev = rf_put_cls(rgen, what, i, subj_impure);
                if prev != -2 { es.rule_next[i] = prev; stored = true; }
            } else if kind == 4 && what >= 0 {
                let prev = rf_put_attr(rgen, what, i, subj_impure);
                if prev != -2 { es.rule_next[i] = prev; stored = true; }
            } else if kind == 0 {
                es.rule_next[i] = pe_el_univ_head;
                pe_el_univ_head = i;
                stored = true;
            } else if kind == 5 && what >= 0 && what < 40 {
                es.rule_next[i] = pe_el_pseudo_head[what] as i64;
                pe_el_pseudo_head[what] = i as! i32;
                stored = true;
            }
        } else if kind == 0 {
            if r.pe == W_BEFORE {
                es.rule_next[i] = pe_before_univ_head;
                pe_before_univ_head = i;
                stored = true;
            } else if r.pe == W_AFTER {
                es.rule_next[i] = pe_after_univ_head;
                pe_after_univ_head = i;
                stored = true;
            }
        }
        if !stored {
            let key = css_rule_key(r.pe, kind, what);
            es.rule_next[i] = dict_or(es.rule_first, key, -1);
            es.rule_first.insert(key, i);
        }
        var bit: i64 = 1 << kind;
        if kind == 4 {
            if what == A_CLASS { bit = bit | (1 << 40); }
            else if what == A_ID { bit = bit | (1 << 41); }
            else if what == A_STYLE { bit = bit | (1 << 42); }
            else { bit = bit | (1 << 43); }
        } else if kind == 5 {
            bit = bit | (1 << (8 + what));
        }
        let inner: i64 = if r.pe < 0 { 0 } else if pe_starts(es, r.pe, "picker::") { 8 } else if pe_starts(es, r.pe, "details-content::") { 17 } else { 0 };
        if inner > 0 {
            // Also a rule for that part of any element, as the quick checks see it.
            let s = es.strs[r.pe];
            let part = intern(es, str_slice(es, r.pe, inner, s.len));
            let had = dict_or(es.rule_pes, part, 0);
            es.rule_pes.insert(part, had | bit);
            if str_eq_ascii(es, part, "first-line") { pe_line = part; }
        }
        let prev = dict_or(es.rule_pes, r.pe, 0);
        let mask = prev | bit;
        es.rule_pes.insert(r.pe, mask);
        if r.pe < 0 {
            pe_el_mask = mask;
            if kind == 6 {
                if pe_ptag_only == -2 { pe_ptag_only = what; }
                else if pe_ptag_only != what { pe_ptag_only = -1; }
            }
        }
        else if r.pe == W_BEFORE {
            pe_before_mask = mask;
            if kind == 1 {
                if pe_before_tag == -2 { pe_before_tag = what; }
                else if pe_before_tag != what { pe_before_tag = -1; }
            } else { pe_before_tag = -1; }
            if rule_has_content(es, r, a_content, a_all) {
                es.pe_b_c_act.push(i as! i32);
                if !pe_b_c_any {
                    if es.doc_quirks {
                        pe_b_c_any = true;
                    } else if kind == 1 && what >= 0 {
                        pe_b_c_has_tag = true; bloom256_set(pe_b_c_tag[..], what);
                    } else if kind == 2 && what >= 0 {
                        pe_b_c_has_cls = true; bloom256_set(pe_b_c_cls[..], what);
                    } else if kind == 4 && what >= 0 {
                        pe_b_c_has_attr = true; bloom256_set(pe_b_c_attr[..], what);
                    } else if kind == 3 {
                        pe_b_c_has_attr = true; bloom256_set(pe_b_c_attr[..], A_ID);
                    } else if !pe_index_compound(es, simples, es.sel[r.sel + 5], true, pe_b_c_has_tag, pe_b_c_has_cls, pe_b_c_has_attr, pe_b_c_tag[..], pe_b_c_cls[..], pe_b_c_attr[..], 0) {
                        pe_b_c_any = true;
                    }
                }
            }
        }
        else if str_eq_ascii(es, r.pe, "first-line") { pe_line = r.pe; }
        else if r.pe == W_AFTER {
            pe_after_mask = mask;
            if kind == 1 {
                if pe_after_tag == -2 { pe_after_tag = what; }
                else if pe_after_tag != what { pe_after_tag = -1; }
            } else { pe_after_tag = -1; }
            if rule_has_content(es, r, a_content, a_all) {
                es.pe_a_c_act.push(i as! i32);
                if !pe_a_c_any {
                    if es.doc_quirks {
                        pe_a_c_any = true;
                    } else if kind == 1 && what >= 0 {
                        pe_a_c_has_tag = true; bloom256_set(pe_a_c_tag[..], what);
                    } else if kind == 2 && what >= 0 {
                        pe_a_c_has_cls = true; bloom256_set(pe_a_c_cls[..], what);
                    } else if kind == 4 && what >= 0 {
                        pe_a_c_has_attr = true; bloom256_set(pe_a_c_attr[..], what);
                    } else if kind == 3 {
                        pe_a_c_has_attr = true; bloom256_set(pe_a_c_attr[..], A_ID);
                    } else if !pe_index_compound(es, simples, es.sel[r.sel + 5], true, pe_a_c_has_tag, pe_a_c_has_cls, pe_a_c_has_attr, pe_a_c_tag[..], pe_a_c_cls[..], pe_a_c_attr[..], 0) {
                        pe_a_c_any = true;
                    }
                }
            }
        }
    }
}
fn css_rule_key(pe: i64, kind: i64, what: i64) -> i64 { return ((pe + 1) * 0x40000000 + what) * 8 + kind; }
fn css_candidates(es: Es&, key: i64) {
    var i = dict_or(es.rule_first, key, -1);
    while i >= 0 { es.rule_cand.push(i); i = es.rule_next[i]; }
}
fn css_push_chain(es: Es&, head: i64) {
    var i = head;
    while i >= 0 { es.rule_cand.push(i); i = es.rule_next[i]; }
}
fn css_match_rules(es: Es&, n: i64, pe: i64) {
    if es.nodes[n].ns == NS_VT {
        // A rule names the element the transition is in, then the pseudo-element.
        if pe >= 0 { es.mroots.clear(); return; }
        var scope = es.nodes[n].parent as i64;
        while scope >= 0 && es.nodes[scope].ns == NS_VT { scope = es.nodes[scope].parent; }
        if scope >= 0 {
            es.vt_now = n;
            es.vt_ghost = false;
            for v in es.vts { if v.ghost && node_contains(es, v.root, n) { es.vt_ghost = true; } }
            css_match_collect(es, scope, es.nodes[n].name);
            es.vt_now = -1;
        }
        css_match_finish(es);
        return;
    }
    css_match_part(es, n, pe);
    css_match_finish(es);
}
fn own_name(es: Es&, ns: i64) -> i64 { return if ns == NS_PICKER { atom(es, "picker") } else if ns == NS_DETAILS { atom(es, "details-content") } else { atom(es, "-internal-summary") }; }
// Collect the rules for a part of an element, or of a select's picker: those
// name the select, then its picker and perhaps more.
fn css_match_part(es: Es&, n: i64, pe: i64) {
    let ns = es.nodes[n].ns;
    if is_part(es, n) {
        if pe >= 0 { return; }
        let owner = es.nodes[n].parent as i64;
        es.part_owner = owner; es.part_now = n; es.part_side = if ns == NS_BUTTON { nd_side(es, n) } else { -1 };
        let name = part_name(es, ns);
        css_match_collect(es, owner, name);
        es.part_owner = -1; es.part_now = -1; es.part_side = -1;
        return;
    }
    if ns > NS_PICKER || ns < NS_LABEL { css_match_collect(es, n, pe); return; }
    var name = own_name(es, ns);
    if pe >= 0 {
        let u0 = es.units.len;
        units_add(es, name);
        units_ascii(es, "::");
        units_add(es, pe);
        name = intern(es, str_from_tail(es, u0));
    }
    css_match_collect(es, es.nodes[n].parent, name);
}
// The pseudo-element that a control in its base look draws a sign with.
fn glyph_name(es: Es&, n: i64) -> i64 {
    if es.nodes[n].name == A_SELECT { return atom(es, "picker-icon"); }
    return atom(es, "checkmark");
}
fn css_match_finish(es: Es&) {
    es.mroots.clear();
    for i in es.mlist.len {
        let ar = es.act[es.mlist[i]];
        es.mroots.push(ar.root);
        es.mlist[i] = ar.rule;
    }
}
recursive fn sel_uses_scope(es: const Es&, c: i64) -> bool {
    let simples = es.sel[c + 4];
    let nsim = es.sel[c + 5];
    for k in nsim {
        let sat = simples + k * 5;
        let sk = es.sel[sat];
        if sk == SK_HOST { return true; }
        if sk == SK_PSEUDO && es.sel[sat + 1] == PS_SCOPE { return true; }
        if sk == SK_IS {
            let l = es.sel[sat + 1];
            for i in es.sel[l] {
                if sel_uses_scope(es, es.sel[l + 1 + i]) { return true; }
            }
        }
    }
    return false;
}
fn sel_list_match_scope(es: Es&, n: i64, l: i64, scope: i64, as_host: bool) -> bool {
    for i in es.sel[l] {
        let c = es.sel[l + 1 + i];
        if es.sel[c + 1] >= 0 || es.sel[c + 3] == 's' || es.sel[c + 3] == 'p' { continue; }
        if sel_hosts(es, c, 0) != as_host { continue; }
        if sel_complex(es, n, c, 0, scope) { return true; }
    }
    return false;
}
recursive fn css_scope_match(es: Es&, n: i64, scope_id: i64, ar_root: i64) -> i64 {
    let sc = es.scopes[scope_id];
    var outer_scope = ar_root;
    if sc.up >= 0 {
        outer_scope = css_scope_match(es, n, sc.up, ar_root);
        if outer_scope < 0 { return -1; }
    }
    let sh_host = if ar_root >= 0 { nd_host(es, ar_root) } else { -1 };
    if sc.start < 0 {
        var imp_root: i64 = -1;
        if sc.owner >= 0 && sc.owner < es.nodes.len && es.nodes[sc.owner].kind == NK_ELEMENT {
            let op = es.nodes[sc.owner].parent;
            if op >= 0 && es.nodes[op].kind == NK_ELEMENT { imp_root = op; }
            else if op >= 0 && nd_host(es, op) >= 0 { imp_root = nd_host(es, op); }
        }
        if imp_root < 0 { imp_root = if sh_host >= 0 { sh_host } else { doc_element(es) }; }
        if imp_root < 0 { return -1; }
        var cur = n;
        var reached = false;
        while cur >= 0 {
            if cur == imp_root { reached = true; break; }
            if sc.end >= 0 && es.nodes[cur].kind == NK_ELEMENT && sel_list_match(es, cur, sc.end, imp_root) { return -1; }
            let p = es.nodes[cur].parent;
            if p >= 0 && es.nodes[p].kind == NK_ELEMENT { cur = p; }
            else if p == ar_root && sh_host >= 0 { cur = sh_host; }
            else { break; }
        }
        return if reached { imp_root } else { -1 };
    }
    var cur = n;
    while cur >= 0 && es.nodes[cur].kind == NK_ELEMENT {
        let as_host = sh_host >= 0 && cur == sh_host;
        if sel_list_match_scope(es, cur, sc.start, outer_scope, as_host) {
            if sc.end >= 0 {
                var x = n;
                var limited = false;
                while x >= 0 && x != cur {
                    if es.nodes[x].kind == NK_ELEMENT && sel_list_match(es, x, sc.end, cur) { limited = true; break; }
                    let xp = es.nodes[x].parent;
                    if xp >= 0 && es.nodes[xp].kind == NK_ELEMENT { x = xp; }
                    else if xp == ar_root && sh_host >= 0 { x = sh_host; }
                    else { break; }
                }
                if limited { return -1; }
            }
            return cur;
        }
        if as_host { break; }
        let p = es.nodes[cur].parent;
        if p >= 0 && es.nodes[p].kind == NK_ELEMENT { cur = p; }
        else if p == ar_root && sh_host >= 0 { cur = sh_host; }
        else { break; }
    }
    return -1;
}
fn css_attr_cand(es: Es&, pe: i64, rgen: i32, an: i64) {
    if pe < 0 && an >= 0 {
        let head = rf_get_attr(rgen, an);
        if head >= 0 { css_push_chain(es, head); }
        else if attr_rf_over { css_candidates(es, css_rule_key(pe, 4, an)); }
    } else { css_candidates(es, css_rule_key(pe, 4, an)); }
}
fn css_pseudo_cand(es: Es&, pe: i64, ps: i64) {
    if pe < 0 && ps >= 0 && ps < 40 {
        let head = pe_el_pseudo_head[ps] as i64;
        if head >= 0 { css_push_chain(es, head); }
    } else { css_candidates(es, css_rule_key(pe, 5, ps)); }
}
fn css_match_collect(es: Es&, n: i64, pe: i64) {
    if es.rule_stale { css_index(es); }
    let mask = if pe < 0 { pe_el_mask } else if pe == W_BEFORE { pe_before_mask } else if pe == W_AFTER { pe_after_mask } else { dict_or(es.rule_pes, pe, 0) };
    if mask == 0 { return; }
    let rgen = rule_idx_gen as! i32;
    es.rule_cand.clear();
    if (mask & 1) != 0 {
        if pe < 0 { if pe_el_univ_head >= 0 { css_push_chain(es, pe_el_univ_head); } }
        else if pe == W_BEFORE { if pe_before_univ_head >= 0 { css_push_chain(es, pe_before_univ_head); } }
        else if pe == W_AFTER { if pe_after_univ_head >= 0 { css_push_chain(es, pe_after_univ_head); } }
        else { css_candidates(es, css_rule_key(pe, 0, 0)); }
    }
    if (mask & 2) != 0 {
        let nm = es.nodes[n].name;
        if pe < 0 && nm >= 0 {
            let head = rf_get_tag(rgen, nm);
            if head >= 0 { css_push_chain(es, head); }
            else if tag_rf_over { css_candidates(es, css_rule_key(pe, 1, nm)); }
        } else { css_candidates(es, css_rule_key(pe, 1, nm)); }
    }
    let a0 = es.nodes[n].attr;
    let sampled_class = svg_motion_class(es, n) >= 0;
    if a0 >= 0 || sampled_class {
        if !sampled_class && es.attrs[a0].next < 0 && es.attrs[a0].ns == 0 {
            let an = es.attrs[a0].name;
            if an == A_CLASS {
                if !es.doc_quirks && (mask & 4) != 0 {
                    let c0, cn = node_classes_v(es, n, es.attrs[a0].val);
                    for k in cn {
                        let a = es.cls_pool[c0 + k];
                        if pe < 0 && a >= 0 {
                            let head = rf_get_cls(rgen, a);
                            if head >= 0 { css_push_chain(es, head); }
                            else if cls_rf_over { css_candidates(es, css_rule_key(pe, 2, a)); }
                        } else { css_candidates(es, css_rule_key(pe, 2, a)); }
                    }
                }
                if (mask & (1 << 40)) != 0 { css_attr_cand(es, pe, rgen, A_CLASS); }
            } else if an == A_ID {
                if !es.doc_quirks && (mask & 8) != 0 {
                    let a = intern(es, es.attrs[a0].val);
                    css_candidates(es, css_rule_key(pe, 3, a));
                }
                if (mask & (1 << 41)) != 0 { css_attr_cand(es, pe, rgen, A_ID); }
            } else if an == A_STYLE {
                if (mask & (1 << 42)) != 0 { css_attr_cand(es, pe, rgen, A_STYLE); }
            } else if (mask & (1 << 43)) != 0 {
                css_attr_cand(es, pe, rgen, an);
            }
        } else {
            if !es.doc_quirks {
                if (mask & 8) != 0 {
                    let id = attr_get_ns0(es, n, A_ID);
                    if id >= 0 { let a = intern(es, id); css_candidates(es, css_rule_key(pe, 3, a)); }
                }
                if (mask & 4) != 0 {
                    let c0, cn = node_classes(es, n);
                    for k in cn {
                        let a = es.cls_pool[c0 + k];
                        if pe < 0 && a >= 0 {
                            let head = rf_get_cls(rgen, a);
                            if head >= 0 { css_push_chain(es, head); }
                            else if cls_rf_over { css_candidates(es, css_rule_key(pe, 2, a)); }
                        } else { css_candidates(es, css_rule_key(pe, 2, a)); }
                    }
                }
            }
            if (mask & 16) != 0 {
                var a = a0;
                while a >= 0 {
                    if es.attrs[a].ns == 0 {
                        let an = es.attrs[a].name;
                        if an == A_CLASS { if (mask & (1 << 40)) != 0 { css_attr_cand(es, pe, rgen, an); } }
                        else if an == A_ID { if (mask & (1 << 41)) != 0 { css_attr_cand(es, pe, rgen, an); } }
                        else if an == A_STYLE { if (mask & (1 << 42)) != 0 { css_attr_cand(es, pe, rgen, an); } }
                        else if (mask & (1 << 43)) != 0 { css_attr_cand(es, pe, rgen, an); }
                    }
                    a = es.attrs[a].next;
                }
            }
        }
    }
    if (mask & 32) != 0 {
        if (mask & (1 << (8 + PS_ROOT))) != 0 {
            let p = es.nodes[n].parent;
            if p >= 0 && es.nodes[p].kind == NK_DOCUMENT { css_pseudo_cand(es, pe, PS_ROOT); }
        }
        let has_fp = es.forced_pseudo.count > 0 || es.pressed >= 0;
        if (mask & (1 << (8 + PS_FOCUS))) != 0 && (es.focus == n || has_fp || host_has_focus(es, n)) { css_pseudo_cand(es, pe, PS_FOCUS); }
        if (mask & (1 << (8 + PS_FOCUS_VISIBLE))) != 0 && ((es.focus == n && es.focus_seen) || has_fp) { css_pseudo_cand(es, pe, PS_FOCUS_VISIBLE); }
        if (mask & (1 << (8 + PS_FOCUS_WITHIN))) != 0 && (es.focus >= 0 || has_fp) { css_pseudo_cand(es, pe, PS_FOCUS_WITHIN); }
        if (mask & (1 << (8 + PS_HOVER))) != 0 && (es.hover >= 0 || has_fp) { css_pseudo_cand(es, pe, PS_HOVER); }
        if has_fp {
            css_pseudo_cand(es, pe, PS_ACTIVE);
            css_pseudo_cand(es, pe, PS_VISITED);
            css_pseudo_cand(es, pe, PS_TARGET);
        }
        if (mask & ((1 << (8 + PS_DISABLED)) | (1 << (8 + PS_ENABLED)))) != 0 && is_disableable(es, n) {
            if (mask & (1 << (8 + PS_DISABLED))) != 0 { css_pseudo_cand(es, pe, PS_DISABLED); }
            if (mask & (1 << (8 + PS_ENABLED))) != 0 { css_pseudo_cand(es, pe, PS_ENABLED); }
        }
        if (mask & (1 << (8 + PS_POPOVER))) != 0 && (es.nodes[n].state & 256) != 0 { css_pseudo_cand(es, pe, PS_POPOVER); }
        if (mask & (1 << (8 + PS_MODAL))) != 0 && (es.nodes[n].state & 512) != 0 { css_pseudo_cand(es, pe, PS_MODAL); }
    }
    if (mask & 64) != 0 {
        let p = es.nodes[n].parent;
        if p >= 0 && es.nodes[p].kind == NK_ELEMENT {
            let pnm = es.nodes[p].name;
            if pe >= 0 || pe_ptag_only < 0 || pnm == pe_ptag_only {
                css_candidates(es, css_rule_key(pe, 6, pnm));
            }
        }
    }
    if es.rule_cand.len == 0 { return; }
    let root = if cur_style_root >= 0 { cur_style_root } else { node_root(es, n) };
    let host = nd_shadow(es, n);
    let np = es.nodes[n].parent;
    let slot = if np >= 0 && es.nodes[np].kind == NK_ELEMENT && nd_shadow(es, np) >= 0 { slot_of(es, n) } else { -1 };
    let filtered = es.rule_cand.len > 1 && bl_ready(es, n);
    let no_fp = es.forced_pseudo.count == 0 && es.pressed < 0;
    let no_hover = no_fp && es.hover < 0;
    let no_focus = no_fp && es.focus < 0;
    let has_starting = es.starting_rules.count > 0;
    for ci in es.rule_cand.len {
        let order = es.rule_cand[ci];
        let ar = es.act[order];
        let afl = ar.flags;
        if afl != 0 {
            if (afl & 1) != 0 && pe < 0 {
                // Single-compound, single-simple class/tag rule indexed by exact match -> guaranteed match!
                if ar.root >= 0 && (ar.root != root || ar.root == host) { continue; }
                let r = es.rules[ar.rule];
                if has_starting && es.starting_rules.contains(ar.rule) {
                    if !es.include_starting { continue; }
                    es.matched_starting = true;
                }
                let layer = if r.layer < 0 { 4000 } else { css_layer_at(es, r.layer) };
                let origin: i64 = (ar.origin as i64) * 2;
                let key = origin * 0x400000000000000 + layer * 0x200000000000 + (r.spec as i64);
                es.mlist.push(order);
                es.mkeys.push(key);
                es.mhosts.push(-1);
                var k = es.mkeys.len - 1;
                while k > 0 && (es.mkeys[k - 1] > key || es.mkeys[k - 1] == key && es.mlist[k - 1] > order) {
                    let a = es.mkeys[k - 1];
                    let b = es.mlist[k - 1];
                    let h = es.mhosts[k - 1];
                    es.mkeys[k] = a;
                    es.mlist[k] = b;
                    es.mhosts[k] = h;
                    k -= 1;
                }
                es.mkeys[k] = key;
                es.mlist[k] = order;
                es.mhosts[k] = -1;
                continue;
            }
            if (afl & 2) != 0 && no_hover { continue; }
            if (afl & 4) != 0 && no_focus { continue; }
            if (afl & 8) != 0 && no_fp { continue; }
            if (afl & 16) != 0 && !is_disableable(es, n) { continue; }
        }
        let r = es.rules[ar.rule];
        let part = es.sel[r.sel + 3] == 'p';
        var slotted = false;
        if part {
            // Walk outward through shadow hosts until we reach ar.root (handles exportparts).
            var outer = nd_host(es, root);
            while outer >= 0 && node_root(es, outer) != ar.root {
                outer = nd_host(es, node_root(es, outer));
            }
            if outer < 0 { continue; }
        } else if ar.root >= 0 {
            slotted = es.sel[r.sel + 3] == 's';
            if slotted {
                var at = slot;
                while at >= 0 && node_root(es, at) != ar.root { at = slot_of(es, at); }
                if at < 0 { continue; }
            }
            else if ar.root != root && ar.root != host { continue; }
        }
        if r.pe != pe { continue; }
        var sc_root: i64 = -1;
        if r.scope >= 0 {
            if es.sh_track_impure { es.sh_impure_hit = true; }
            sc_root = css_scope_match(es, n, r.scope, ar.root);
            if sc_root < 0 { continue; }
        }
        if !slotted {
            let is_host_rule = ar.root >= 0 && ar.root == host;
            if is_host_rule && r.scope >= 0 {
                if sc_root != n || !sel_uses_scope(es, r.sel) { continue; }
            } else if is_host_rule || ever_parsed_host {
                if is_host_rule != sel_hosts(es, r.sel, 0) { continue; }
            }
        }
        if filtered && (ar.root < 0 || (ar.root == root && !part && !slotted && ar.root != host)) && !bl_may(es, ar.rule) { continue; }
        if part { es.part_target_root = ar.root; es.part_matched_host = -1; }
        let match_scope = if r.scope >= 0 { sc_root } else if part { ar.root as i64 } else { root };
        if sel_complex(es, n, r.sel, 0, match_scope) {
            if r.cont >= 0 {
                if es.sh_track_impure { es.sh_impure_hit = true; }
                if !cq_holds(es, n, r.cont, pe >= 0, pe >= 0 && es.part_owner >= 0 && beside_scroller(es, pe)) { continue; }
            }
            if es.starting_rules.count > 0 && es.starting_rules.contains(ar.rule) {
                if !es.include_starting { continue; }
                es.matched_starting = true;
            }
            var layer = if r.layer < 0 { 4000 } else { css_layer_at(es, r.layer) };
            // what a shadow tree says of its host counts for less
            var origin: i64 = (ar.origin as i64) * 2;
            if part { origin += 1; }
            else if ar.root >= 0 && ar.root != root {
                origin -= 1;
                // and what that of the slot does comes before it
                if slotted { layer += 4096; }
            }
            let key = origin * 0x400000000000000 + layer * 0x200000000000 + (r.spec as i64);
            let mhost: i32 = if part { es.part_matched_host } else { -1 };
            // Only sort matches. Break ties by sheet order across candidate lists.
            es.mlist.push(order);
            es.mkeys.push(key);
            es.mhosts.push(mhost);
            var k = es.mkeys.len - 1;
            while k > 0 && (es.mkeys[k - 1] > key || es.mkeys[k - 1] == key && es.mlist[k - 1] > order) {
                let a = es.mkeys[k - 1];
                let b = es.mlist[k - 1];
                let h = es.mhosts[k - 1];
                es.mkeys[k] = a;
                es.mlist[k] = b;
                es.mhosts[k] = h;
                k -= 1;
            }
            es.mkeys[k] = key;
            es.mlist[k] = order;
            es.mhosts[k] = mhost;
        }
    }
}
fn style_element(es: Es&, n: i64) {
    let pn = flat_up(es, n);
    var parent: i64 = -1;
    if pn >= 0 { parent = es.nodes[pn].style; }
    style_under(es, n, parent);
}
// The parent row identifies the entire inherited cascade, including variables.
// Hash only to find candidates. Validate the ordered rules, their cascade
// keys and any inline declaration span before reusing a row.
fn shared_key(es: const Es&, n: i64, parent: i64, inl: i64) -> i64 {
    if es.motion_values.len > 0 && motion_destination(es, parent) >= 0 { return -1; }
    if parent < 0 || es.hints.len > 0 || es.nodes[n].ns != 0 || es.scopes.len > es.ua_scopes ||
        es.tops.len > 0 || es.forced_pseudo.count > 0 || (es.css_over.count > 0 && es.css_over.contains(n)) || es.mlist.len > 64 { return -1; }
    for r in es.mroots { if r >= 0 && r != es.doc { return -1; } }
    for h in es.mhosts { if h >= 0 { return -1; } }
    var key: i64 = (((es.styles[parent].values as i64) + 1) * 31 + (es.nodes[n].name as i64)) & 0x7FFFFFFF;
    let pf = es.styles[parent].feat_owner as i64;
    if pf >= 0 { key = (key * 31 + pf + 1) & 0x7FFFFFFF; }
    if inl != 0 { key = (key * 131 + (inl >> 16) * 17 + (inl & 65535)) & 0x7FFFFFFF; }
    for r in es.mlist { key = (key * 257 + r) & 0x7FFFFFFF; }
    return key;
}
var sh_cgen: i64[256] = [0; 256];
var sh_ckey: i64[256] = [0; 256];
var sh_cslot: i64[256] = [0; 256];

fn shared_find(es: const Es&, key: i64, n: i64, parent: i64, inl: i64) -> i64 {
    if key < 0 { return -1; }
    let bi = key & 255;
    var slot: i64 = -1;
    if sh_cgen[bi] == es.sh_cache_gen && sh_ckey[bi] == key {
        slot = sh_cslot[bi];
    } else {
        slot = dict_or(es.shared_at, key, -1);
        if slot >= 0 {
            sh_cgen[bi] = es.sh_cache_gen;
            sh_ckey[bi] = key;
            sh_cslot[bi] = slot;
        }
    }
    if slot < 0 { return -1; }
    let x = es.shared_styles[slot];
    if x.tag != es.nodes[n].name || x.inherited != es.styles[parent].values || x.parent_feat != es.styles[parent].feat_owner || x.inl != inl || x.count != es.mlist.len { return -1; }
    for i in x.count {
        if es.shared_rules[x.start + 2 * i] != es.mlist[i] || es.shared_rules[x.start + 2 * i + 1] != es.mkeys[i] { return -1; }
    }
    return slot;
}
fn shared_save(es: Es&, key: i64, st: i64, inl: i64) {
    if key < 0 || es.node_dependent || es.shared_styles.len >= 2048 || es.shared_at.contains(key) { return; }
    let duration = sv(es, st, X_TRANSITION_DURATION);
    if duration.k == CV_STR && duration.s != es.css_init[X_TRANSITION_DURATION].s { return; }
    let s = es.styles[st];
    if s.extra >= 0 { return; }
    let slot = es.shared_styles.len;
    es.shared_at.insert(key, slot);
    let bi = key & 255;
    sh_cgen[bi] = es.sh_cache_gen;
    sh_ckey[bi] = key;
    sh_cslot[bi] = slot;
    es.shared_styles.push(SharedStyle { tag: es.nodes[s.node].name, inherited: es.styles[s.parent].values,
        parent_feat: es.styles[s.parent].feat_owner, start: es.shared_rules.len as i32, count: es.mlist.len as i32, inl: inl, template: s });
    for i in es.mlist.len { es.shared_rules.push(es.mlist[i]); es.shared_rules.push(es.mkeys[i]); }
}
// Element n's style, inheriting from style `parent`.
// Include @starting-style rules in the normal specificity/layer sort for
// newly displayed boxes. Remove those entries before computing the actual
// style, preserving the order of every other match (including revert-layer).
fn motion_match(es: Es&, n: i64, pe: i64, key: i64) {
    es.matched_starting = false;
    if es.starting_rules.count > 0 && es.css_motion {
        let prev = if key == n { es.nodes[n].values_prev as i64 } else { dict_or(es.pseudo_prev, key, -1) };
        es.include_starting = prev < 0;
    }
    css_match_rules(es, n, pe);
    es.include_starting = false;
}
fn motion_start(es: Es&, n: i64, parent: i64, inl: i64) -> i64 {
    let st = style_new(es, n, parent);
    style_building = true;
    style_apply(es, st, inl);
    style_building = false;
    style_fix(es, st, n);
    var w: i64 = 0;
    for i in es.mlist.len {
        if es.starting_rules.contains(es.mlist[i]) { continue; }
        es.mlist[w] = es.mlist[i];
        es.mkeys[w] = es.mkeys[i];
        if i < es.mroots.len { es.mroots[w] = es.mroots[i]; }
        if i < es.mhosts.len { es.mhosts[w] = es.mhosts[i]; }
        w += 1;
    }
    es.mlist.resize(w);
    es.mkeys.resize(w);
    if es.mroots.len > w { es.mroots.resize(w); }
    if es.mhosts.len > w { es.mhosts.resize(w); }
    return es.styles[st].values;
}
recursive fn style_under(es: Es&, n: i64, parent: i64) {
    es.mlist.clear();
    es.mkeys.clear();
    es.mroots.clear();
    es.mhosts.clear();
    if parent < 0 {
        // Custom scrollbar tracks overlay the viewport in this renderer.
        let pe = atom(es, "-webkit-scrollbar");
        css_match_collect(es, n, pe);
        es.root_custom_scrollbar = es.mlist.len > 0;
        es.mlist.clear();
        es.mkeys.clear();
        es.mroots.clear();
        es.mhosts.clear();
    }
    motion_match(es, n, -1, n);
    es.hints.clear();
    style_hints(es, n);
    var inl: i64 = 0;
    let a0 = es.nodes[n].attr;
    if a0 >= 0 {
        var sa: i64 = -1;
        if es.attrs[a0].next < 0 {
            if es.attrs[a0].ns == 0 && es.attrs[a0].name == A_STYLE { sa = a0; }
        } else { sa = attr_find(es, n, A_STYLE); }
        if sa >= 0 {
            let attr = es.attrs[sa];
            inl = css_inline(es, if attr.resolved >= 0 { attr.resolved } else { attr.val });
        }
    }
    var starting: i64 = -1;
    if es.matched_starting { starting = motion_start(es, n, parent, inl); }
    let key = shared_key(es, n, parent, inl);
    let slot = shared_find(es, key, n, parent, inl);
    let st = es.styles.len;
    if slot >= 0 {
        var s = es.shared_styles[slot].template;
        s.node = n as i32;
        s.parent = parent as i32;
        es.styles.push(s);
        es.nodes[n].style = st as i32;
        if es.sd_inc && es.told_same_arena { es.told_changed.push(n as i32); }
    } else {
        let _st = style_new(es, n, parent);
        es.nodes[n].style = st as i32;
        if es.sd_inc && es.told_same_arena { es.told_changed.push(n as i32); }
        es.node_dependent = false;
        style_building = true;
        style_apply(es, st, inl);
        style_building = false;
        style_fix(es, st, n);
        shared_save(es, key, st, inl);
    }
    if es.nodes[n].name == A_SELECT && es.nodes[n].ns == 0 || es.nodes[n].ns == NS_PICKER {
        // The browser's own rules for a control depend on its appearance.
        let base = s_kw(es, st, X_APPEARANCE) == es.w_base_select;
        let state = es.nodes[n].state as i64;
        if base && es.nodes[n].ns == 0 && !is_list(es, n) { picker_make(es, n); }
        if base != (state & SELECT_BASE != 0) {
            es.nodes[n].state = (state ^ SELECT_BASE) as! u16;
            es.layout_struct_dirty = true;
            style_under(es, n, parent);
            return;
        }
    }
    if is_details(es, n) { details_make(es, n); }
    if es.any_parts && es.nodes[n].ns == 0 { parts_make(es, n, es.nodes[n].style); }
    var mb_base: i64 = -1;
    var mb_imp: i64 = 0;
    var mb_moving = false;
    var mb_easing = false;
    if es.css_motion {
        let ease0 = es.css_easing.len;
        if parent >= 0 && es.nodes[n].ns == 0 && !es.matched_starting && !node_has_pseudo_over(es, n) &&
           es.tops.len == 0 && es.forced_pseudo.count == 0 && es.anchors.len == 0 && es.snaps.len == 0 && es.funcs.count == 0 &&
           es.css_over.count > 0 && es.css_over.contains(n) &&
           !(es.motion_values.len > 0 && motion_destination(es, parent) >= 0) {
            mb_base = style_clone_for_motion(es, st, n);
            for q in es.imp_props {
                if q == X_OPACITY { mb_imp = mb_imp | 1; }
                else if q == X_TRANSFORM { mb_imp = mb_imp | 2; }
            }
            mb_moving = sv(es, st, X_ANIMATION_NAME).k == CV_STR && style_displayed(es, st);
        }
        style_motion(es, st, n, inl, n, starting);
        if mb_base >= 0 && es.css_easing.len > ease0 && es.css_easing[es.css_easing.len - 1] == n {
            mb_easing = true;
        }
    }
    if es.ua_sheet >= 0 && es.act.len > 0 && es.nodes[n].ns != NS_VT {
        if es.rule_stale { css_index(es); }
        let nm = es.nodes[n].name;
        var b: i64 = -1;
        if pe_before_mask != 0 && (pe_before_tag < 0 || nm == pe_before_tag) &&
           can_match_pseudo_content(es, n, nm, 1, pe_b_c_any, pe_b_c_has_tag, pe_b_c_has_cls, pe_b_c_has_attr, pe_b_c_tag[..], pe_b_c_cls[..], pe_b_c_attr[..]) {
            b = style_pseudo(es, st, n, W_BEFORE, false);
        }
        if es.nodes[n].ns == NS_PICKER || es.nodes[n].ns == NS_DETAILS { b = style_pseudo(es, st, n, W_BEFORE, false); }
        st_set_before(es, st, b);
        var a: i64 = -1;
        if pe_after_mask != 0 && (pe_after_tag < 0 || nm == pe_after_tag) &&
           can_match_pseudo_content(es, n, nm, 2, pe_a_c_any, pe_a_c_has_tag, pe_a_c_has_cls, pe_a_c_has_attr, pe_a_c_tag[..], pe_a_c_cls[..], pe_a_c_attr[..]) {
            a = style_pseudo(es, st, n, W_AFTER, false);
        }
        if es.nodes[n].ns == NS_PICKER || es.nodes[n].ns == NS_DETAILS { a = style_pseudo(es, st, n, W_AFTER, false); }
        st_set_after(es, st, a);
        if pe_line >= 0 {
            let line = style_pseudo(es, st, n, pe_line, false);
            st_set_first_line(es, st, line);
        }
        // An open top-layer element generates a backdrop without content.
        // Sample it with the other pseudos, before layout and CSSOM reads.
        for top in es.tops {
            if n == top {
                let bs = style_pseudo(es, st, n, atom(es, "backdrop"), false);
                if bs >= 0 {
                    let x = st_ext_at(es, st);
                    es.style_ext[x].backdrop = bs as i32;
                }
                break;
            }
        }
        if es.nodes[n].ns == 0 && (nm == A_OPTION || nm == A_SELECT && !is_list(es, n)) && base_control(es, n) {
            let g = style_pseudo(es, st, n, glyph_name(es, n), false);
            if g >= 0 { let x = st_ext_at(es, st); es.style_ext[x].glyph = g as i32; }
        }
        if (es.any_marker || es.pseudo_motion && es.css_over.contains(motion_key(n, 3))) && list_display(s_kw(es, st, X_DISPLAY)) {
            let m = style_pseudo(es, st, n, atom(es, "marker"), false);
            st_set_marker(es, st, m);
        }
    }
    if mb_base >= 0 {
        if s_kw(es, st, X_DISPLAY) == s_kw(es, mb_base, X_DISPLAY) {
            let sb = st_before(es, st); if sb >= 0 { st_set_before(es, mb_base, sb); }
            let sa = st_after(es, st); if sa >= 0 { st_set_after(es, mb_base, sa); }
            let sl = st_first_line(es, st); if sl >= 0 { st_set_first_line(es, mb_base, sl); }
            let sm = st_marker(es, st); if sm >= 0 { st_set_marker(es, mb_base, sm); }
            es.motion_base.insert(n, MotionBase { style: mb_base as i32, parent: parent as i32, rule_gen: rule_idx_gen as! i32, imp_mask: mb_imp as! u8, moving: mb_moving, easing: mb_easing });
        }
    }
}
// The style that ::before or ::after has, though it may generate nothing.
fn style_bare(es: Es&, st: i64, pe: i64) -> i64 {
    var r = st_before(es, st);
    if pe == W_AFTER { r = st_after(es, st); }
    if r >= 0 { return r; }
    r = st_bare_before(es, st);
    if pe == W_AFTER { r = st_bare_after(es, st); }
    if r >= 0 { return r; }
    let b = style_pseudo(es, st, es.styles[st].node, pe, true);
    if pe == W_AFTER { st_set_bare_after(es, st, b); } else { st_set_bare_before(es, st, b); }
    return b;
}
// Style of ::before or ::after, or -1 when it generates nothing (unless `all`).
fn style_pseudo(es: Es&, st: i64, n: i64, pe: i64, all: bool) -> i64 {
    es.mlist.clear();
    es.mkeys.clear();
    es.mroots.clear();
    es.mhosts.clear();
    let marker = str_eq_ascii(es, pe, "marker");
    let line = str_eq_ascii(es, pe, "first-line");
    let back = str_eq_ascii(es, pe, "backdrop");
    let glyph = !all && (str_eq_ascii(es, pe, "checkmark") || str_eq_ascii(es, pe, "picker-icon"));
    let part = if back { MOTION_BACKDROP } else if glyph { MOTION_GLYPH } else if line { 4 } else if marker { 3 } else { if pe == W_BEFORE { 1 } else { 2 } };
    var starting: i64 = -1;
    if !all && (back || line || marker || glyph || pe == W_BEFORE || pe == W_AFTER) {
        motion_match(es, n, pe, motion_key(n, part));
        if es.matched_starting {
            es.hints.clear();
            starting = motion_start(es, n, st, 0);
        }
    } else { css_match_rules(es, n, pe); }
    if es.mlist.len == 0 && !all && !(marker && es.pseudo_motion && es.css_over.contains(motion_key(n, 3))) { return -1; }
    if !all && (pe == W_BEFORE || pe == W_AFTER) && !(es.pseudo_motion && es.css_over.contains(motion_key(n, part))) {
        var has_c = false;
        for mi in es.mlist.len {
            if rule_has_content(es, es.rules[es.mlist[mi]], pe_a_content_atom, pe_a_all_atom) { has_c = true; break; }
        }
        if !has_c { return -1; }
    }
    let se_mark = es.style_ext.len;
    let ps = style_new(es, n, st);
    es.hints.clear();
    let saved_pe = es.rand_pe;
    es.rand_pe = pe;
    style_building = true;
    style_apply(es, ps, 0);
    style_building = false;
    let c = sv(es, ps, X_CONTENT);
    if str_eq_ascii(es, pe, "first-letter") { style_fix(es, ps, n); es.rand_pe = saved_pe; return ps; }
    if !back && !marker && !line && c.k == CV_KW && (c.s == W_NONE || c.s == W_NORMAL) && !all {
        es.cvals.resize(es.styles[ps].values);
        es.styles.resize(ps);
        es.style_ext.resize(se_mark);
        style_row_gen += 1;
        font_cache_gen += 1;
        es.rand_pe = saved_pe;
        return -1;
    }
    style_fix(es, ps, n);
    es.rand_pe = saved_pe;
    // A computed style requested for an absent pseudo-element must never
    // cause an animation to start merely because script inspected it.
    if !all && es.css_motion {
        style_motion(es, ps, n, 0, motion_key(n, part), starting);
    }
    return ps;
}
// Highlight styles use the originating element for font metrics and custom
// properties. Only the paint properties below can come from highlight rules.
fn highlight_property(p: i64) -> bool {
    return p == X_COLOR || p == X_BACKGROUND_COLOR || p == X_TEXT_SHADOW ||
        p == X_TEXT_DECORATION_LINE || p == X_TEXT_DECORATION_COLOR || p == X_TEXT_DECORATION_STYLE ||
        p == X_TEXT_DECORATION_THICKNESS || p == X_TEXT_UNDERLINE_OFFSET ||
        p == X_FILL || p == X_STROKE || p == X_STROKE_WIDTH;
}
fn highlight_base(es: Es&, n: i64, base: i64, h: HighlightStyle) -> i64 {
    let ps = style_new(es, n, base);
    let dst = es.styles[ps].values;
    if h.st >= 0 {
        let src = es.styles[h.st].values;
        // An inherited currentColor resolves against this originating
        // element. Only an explicit highlight color overrides that base.
        if h.fg && h.recolor { es.cvals[dst + X_COLOR] = es.cvals[src + X_COLOR]; }
        if h.bg { es.cvals[dst + X_BACKGROUND_COLOR] = es.cvals[src + X_BACKGROUND_COLOR]; }
        if h.shadow { es.cvals[dst + X_TEXT_SHADOW] = es.cvals[src + X_TEXT_SHADOW]; }
        es.cvals[dst + X_TEXT_DECORATION_LINE] = es.cvals[src + X_TEXT_DECORATION_LINE];
        es.cvals[dst + X_TEXT_DECORATION_COLOR] = es.cvals[src + X_TEXT_DECORATION_COLOR];
        es.cvals[dst + X_TEXT_DECORATION_STYLE] = es.cvals[src + X_TEXT_DECORATION_STYLE];
        es.cvals[dst + X_TEXT_DECORATION_THICKNESS] = es.cvals[src + X_TEXT_DECORATION_THICKNESS];
        es.cvals[dst + X_TEXT_UNDERLINE_OFFSET] = es.cvals[src + X_TEXT_UNDERLINE_OFFSET];
    }
    return ps;
}
// A container unit can occur solely in a highlight. In that case the layout
// pass didn't gather container sizes. Sample them at most once per revision.
fn highlight_measure(es: Es&) {
    if !es.cq_used && es.hi_measured != es.dom_ver {
        let _measured = cq_measure(es);
        es.hi_measured = es.dom_ver;
    }
}
// Custom highlights inherit from the same highlight on the parent. Resolve
// both the named and universal rule lists in cascade order, keeping the
// originating element for custom properties, font metrics and relative units.
fn highlight_style(es: Es&, st: i64, pe: i64) -> HighlightStyle {
    let key = (st << 32) + pe;
    let had = dict_or(es.hi_cached, key, -1);
    if had >= 0 { return es.hi_styles[had]; }
    let any = if str_eq_ascii(es, pe, "selection") || str_eq_ascii(es, pe, "target-text") || str_eq_ascii(es, pe, "search-text") || str_eq_ascii(es, pe, "spelling-error") || str_eq_ascii(es, pe, "grammar-error") { pe } else { atom(es, "highlight") };
    if es.rule_stale { css_index(es); }
    if dict_or(es.rule_pes, any, 0) == 0 && dict_or(es.rule_pes, pe, 0) == 0 { return HighlightStyle {}; }
    let mark = es.hi_walk.len;
    var up = st;
    var h = HighlightStyle {};
    while up >= 0 {
        let cached = dict_or(es.hi_cached, (up << 32) + pe, -1);
        if cached >= 0 { h = es.hi_styles[cached]; break; }
        es.hi_walk.push(up);
        up = es.styles[up].parent;
    }
    for i in mark..es.hi_walk.len {
        let base = es.hi_walk[es.hi_walk.len - (i - mark) - 1];
        let n = es.styles[base].node as i64;
        if n < 0 || es.nodes[n].kind != NK_ELEMENT { continue; }
        es.mlist.clear();
        es.mkeys.clear();
        es.mroots.clear();
        es.mhosts.clear();
        css_match_part(es, n, any);
        if pe != any { css_match_part(es, n, pe); }
        css_match_finish(es);
        if es.mlist.len > 0 {
            let ps = highlight_base(es, n, base, h);
            for j in es.mlist.len {
                let ri = es.mlist[j];
                if es.rules[ri].d0 < 0 { css_rule_ready(es, ri); }
                let r = es.rules[ri];
                for k in r.dn {
                    let d = es.decls[r.d0 + k];
                    let p = if d.prop == -3 { dict_or(es.css_ids, d.name, -1) } else { d.prop as i64 };
                    if p == X_COLOR { h.fg = true; }
                    if p == X_BACKGROUND_COLOR || d.prop == -3 && dict_or(es.css_short, d.name, 0) == SH_BACKGROUND { h.bg = true; }
                    if p == X_TEXT_SHADOW { h.shadow = true; }
                }
            }
            es.hints.clear();
            es.cx_node = n;
            es.cx_st = base;
            es.cx_lh = base;
            style_building = true;
            es.cq_self = true;
            es.hi_recolor = h.recolor;
            style_apply(es, ps, 0);
            h.recolor = es.hi_recolor;
            es.cq_self = false;
            style_building = false;
            h.st = ps;
        } else if h.st >= 0 && !h.recolor &&
            (h.fg || h.bg && s_kw(es, h.st, X_BACKGROUND_COLOR) == W_CURRENTCOLOR) &&
            s_color_own(es, h.st) != s_color_own(es, base) {
            // The painter can share the ancestor's style only while
            // currentColor still denotes the same color.
            h.st = highlight_base(es, n, base, h);
        }
        es.hi_cached.insert((base << 32) + pe, es.hi_styles.len);
        es.hi_styles.push(h);
    }
    es.hi_walk.resize(mark);
    es.cx_node = es.styles[st].node;
    es.cx_st = st;
    es.cx_lh = st;
    return h;
}
// Whether the style and its ancestors participate in rendering.
fn style_displayed(es: const Es&, st: i64) -> bool {
    var p = st;
    while p >= 0 {
        if s_kw(es, p, X_DISPLAY) == W_NONE { return false; }
        p = es.styles[p].parent;
    }
    return true;
}
// The same, but an element that a transition may keep in view as it goes still
// counts: what is in it can start transitions of its own then.
fn style_rendered(es: const Es&, st: i64) -> bool {
    var p = st;
    while p >= 0 {
        if s_kw(es, p, X_DISPLAY) == W_NONE && !(es.styles[p].extra >= 0 && es.style_ext[es.styles[p].extra].leaving) { return false; }
        p = es.styles[p].parent;
    }
    return true;
}
fn style_kept_value(es: const Es&, st: i64, name: i64) -> CVal {
    let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [name], false, false);
    if v < 0 || es.cvars[v].val < 0 { return CVal {}; }
    return CVal { k: CV_STR, s: es.cvars[v].val };
}
// Rendering inherits the parent's current sample. Starting a transition
// compares after-change styles instead. Carry just the affected longhands
// through the cascade so a seek cannot retarget descendant transitions.
fn motion_destination(es: const Es&, st: i64) -> i64 {
    if st < 0 || es.styles[st].extra < 0 { return -1; }
    return es.style_ext[es.styles[st].extra].destination;
}
fn motion_swap(es: Es&, st: i64, head: i64) {
    var i = head;
    while i >= 0 {
        let v = es.motion_values[i];
        let at = es.styles[st].values + v.prop;
        es.motion_values[i].value = es.cvals[at];
        es.cvals[at] = v.value;
        i = v.previous;
    }
}
// Note what moves on element n: its animations, what changed under a
// transition; then put the values of running animations over its style.
fn style_motion(es: Es&, st: i64, n: i64, inl: i64, key: i64, starting: i64) {
    // Relative keyframes follow the cascade for this element. Report a
    // target at most once until the page asks for its next motion update.
    if key == n && es.anim_watch.count > 0 && dict_or(es.anim_watch,n,-1) == 0 {
        es.anim_watch.insert(n,1);
        es.anim_restyle.push(n);
    }
    if sv(es, st, X_ANIMATION_NAME).k == CV_STR && style_displayed(es, st) {
        if key != n { es.pseudo_motion = true; }
        es.css_moving.push(key);
        var at = dict_or(es.anim_slot, key, -1);
        var other = at < 0;
        if other { at = es.anim_base.len; es.anim_base.resize(at + 13, CVal {}); es.anim_slot.insert(key, at); }
        // Composition, timeline and attachment ranges live in the token
        // cascade. Relative range lengths also depend on the target font.
        for i in 13 {
            let a = es.anim_base[at + i];
            var b = CVal {};
            if i < 8 { b = sv(es, st, MOTION_PROPS[i]); }
            else if i == 12 {
                if es.anim_base[at + 10].k == CV_STR || es.anim_base[at + 11].k == CV_STR { b = sv(es, st, X_FONT_SIZE); }
            } else if es.styles[st].vars >= 0 {
                var name: i64 = 0;
                if i == 8 { name = atom(es, "animation-composition"); }
                else if i == 9 { name = atom(es, "animation-timeline"); }
                else if i == 10 { name = atom(es, "animation-range-start"); }
                else { name = atom(es, "animation-range-end"); }
                b = style_kept_value(es, st, name);
            }
            if !(a.k == b.k && a.a == b.a && (a.s == b.s || a.k == CV_STR && str_eq(es, a.s, b.s))) { other = true; }
            es.anim_base[at + i] = b;
        }
        if other { es.anim_new.push(key); }
    }
    let d = sv(es, st, X_TRANSITION_DURATION);
    var on = false;
    // A discrete exit can keep the old box visible until the transition
    // finishes. The animation layer checks the per-property behavior list.
    let hidden = s_kw(es, st, X_DISPLAY) == W_NONE;
    let behavior = sv(es, st, X_TRANSITION_BEHAVIOR);
    let rendered = d.k == CV_STR && style_rendered(es, es.styles[st].parent);
    let discrete = (behavior.k == CV_STR || behavior.k == CV_KW) && !str_eq_ascii(es, behavior.s, "normal");
    if rendered && (!hidden || discrete) {
        let s = es.strs[d.s];
        for i in s.len { let c = es.units[s.start + i] as i64; if c >= '1' && c <= '9' { on = true; } }
    }
    var slot = dict_or(es.css_slot, key, -1);
    let over = dict_or(es.css_over, key, -1);
    // A transition with a zero *new* duration can still be running.
    // Report changes to its destination until the last overlay is gone.
    // Otherwise an interrupted sample becomes the next before-change style.
    if on || over >= 0 && slot >= 0 && es.css_held[slot] && !hidden && style_rendered(es, es.styles[st].parent) {
        if key != n { es.pseudo_motion = true; }
        if on {
            es.css_easing.push(key);
            if discrete { es.css_discrete = true; }
        }
        if slot < 0 {
            slot = es.css_held.len;
            es.css_held.push(false);
            es.css_base.resize((slot + 1) * NX, CVal {});
            es.css_slot.insert(key, slot);
        }
        let prev = if key == n { es.nodes[n].values_prev as i64 } else { dict_or(es.pseudo_prev, key, -1) };
        var held = es.css_held[slot] && (key == n || prev >= 0);
        if (!held || es.css_base[slot * NX + X_DISPLAY].s == W_NONE) && starting >= 0 && es.cvals[starting + X_DISPLAY].s != W_NONE {
            for p in NX { es.css_base[slot * NX + p] = es.cvals[starting + p]; }
            held = true;
        }
        if !held && prev >= 0 && es.sd_inc && es.cvals[prev + X_DISPLAY].s != W_NONE {
            for p in NX { let v = es.cvals[prev + p]; es.css_base[slot * NX + p] = v; }
            held = true;
        }
        if !held && prev >= 0 && !es.sd_inc && es.css_prev[prev + X_DISPLAY].s != W_NONE {
            for p in NX { let v = es.css_prev[prev + p]; es.css_base[slot * NX + p] = v; }
            held = true;
        }
        let dest = motion_destination(es, st);
        if dest >= 0 { motion_swap(es, st, dest); }
        // display:none has no before-change style for an entrance.
        if held && es.css_base[slot * NX + X_DISPLAY].s != W_NONE {
            if hidden && on && discrete {
                let names = sv(es, st, X_TRANSITION_PROPERTY);
                if (names.k == CV_STR || names.k == CV_KW) && (has_word(es, names.s, "display") || has_word(es, names.s, "all")) { let x = st_ext_at(es, st); es.style_ext[x].leaving = true; }
            }
            for p in NX {
                let a = es.css_base[slot * NX + p];
                let b = es.cvals[es.styles[st].values + p];
                if a.k == b.k && a.a == b.a && a.b == b.b && (a.s == b.s || (a.k == CV_STR || a.k == CV_SIZE || a.k == CV_ANCHOR) && str_eq(es, a.s, b.s)) { continue; }
                // the old value's text, read through this style
                es.cvals[es.styles[st].values + p] = a;
                let was = css_motion_text(es, st, p);
                es.cvals[es.styles[st].values + p] = b;
                let now = css_motion_text(es, st, p);
                es.css_moves.push(CssMove { node: key, prop: p, was: was, now: now });
            }
        }
        es.css_held[slot] = true;
        for p in NX { es.css_base[slot * NX + p] = es.cvals[es.styles[st].values + p]; }
        if dest >= 0 { motion_swap(es, st, dest); }
    } else if slot >= 0 {
        if es.css_held[slot] { es.css_moves.push(CssMove { node: key, prop: X_TRANSITION_PROPERTY, was: A_EMPTY, now: A_EMPTY }); }
        es.css_held[slot] = false;
    }
    if over >= 0 {
        let m = es.decls.len;
        let t = es.strs[over];
        css_decl_list(es, t.start, t.start + t.len);
        let dn = es.decls.len - m;
        // A transform or group opacity can change without
        // changing local pixels. Classify the actual parsed declarations.
        var moving = false;
        var local = false;
        for j in dn {
            let p = decl_prop(es, st, es.decls[m + j]);
            // Keep only the longhands replaced by the overlay. A missing
            // keyframe inherits the current cascade underneath the effect.
            if p >= 0 && p < NX {
                let x = st_ext_at(es, st);
                let before = MotionValue { previous: es.style_ext[x].underlying, prop: p as i32, value: sv(es, st, p) };
                es.style_ext[x].underlying = es.motion_values.len as i32;
                es.motion_values.push(before);
            }
            if p == X_TRANSFORM || p == X_OPACITY { moving = true; }
            else { local = true; }
        }
        if slot >= 0 && es.css_held[slot] && dn > 0 && es.styles[st].extra >= 0 {
            let x = es.styles[st].extra;
            let head = es.style_ext[x].underlying;
            if es.style_ext[x].destination < 0 {
                es.style_ext[x].destination = head;
            } else {
                var j: i64 = head;
                while j >= 0 {
                    var item = es.motion_values[j];
                    j = item.previous;
                    var i: i64 = es.style_ext[x].destination;
                    while i >= 0 && es.motion_values[i].prop != item.prop { i = es.motion_values[i].previous; }
                    if i >= 0 { continue; }
                    item.previous = es.style_ext[x].destination;
                    es.style_ext[x].destination = es.motion_values.len as i32;
                    es.motion_values.push(item);
                }
            }
        }
        if key == n && moving && !local {
            if !es.raster_motion.contains(n) { es.raster_motion.insert(n, 0); }
        }
        else { es.raster_motion.remove(n); es.raster_ver = -1; }
        var fast_visual = dn > 0;
        for j in dn {
            let decl = es.decls[m + j];
            let p = if decl.prop == -2 { -1 - decl.name } else { decl_prop(es, st, decl) };
            // The motion overlay is applied in a normal-declaration pass
            // after author importance. Its transition insets outrank both
            // !important and the position fallback origin.
            if decl.imp && p >= X_TOP && p <= X_LEFT {
                es.decls[m + j].imp = false;
                fast_visual = false;
                continue;
            }
            var imp_hit = false;
            for q in es.imp_props { if p == q { es.decls[m + j].imp = true; imp_hit = true; } }
            if fast_visual {
                if imp_hit || motion_decl_visual_bit(es, st, decl) < 0 { fast_visual = false; }
            }
        }
        if fast_visual {
            es.styles[st].plain_vars = es.styles[st].vars;
            let prev_node = es.cx_node; let prev_st = es.cx_st; let prev_lh = es.cx_lh;
            es.cx_node = n; es.cx_st = st; es.cx_lh = st;
            es.cur_root = -1; es.cur_host = -1;
            style_outside(es);
            for j in dn {
                let d = es.decls[m + j];
                if d.prop == -4 { style_keep(es, st, d.name, d.v.s, d.v.source); }
                else { style_set(es, st, decl_prop(es, st, d), d.v); }
            }
            es.cx_node = prev_node; es.cx_st = prev_st; es.cx_lh = prev_lh;
            es.decls.resize(m);
            let row = (es.styles[st].values as i64) / NX;
            if row >= 0 && row < style_row_cache.len {
                style_row_cache[row].sgen = 0;
                style_row_cache[row].lgen = 0;
            }
        } else {
            // once more from the start: much hangs on fonts and custom properties
            style_reset(es, st);
            style_row_gen += 1;
            font_cache_gen += 1;
            es.styles[st].plain_vars = es.styles[st].vars;
            es.styles[st].vars = -1;
            var vars: i64 = -1;
            if es.styles[st].parent >= 0 { vars = es.styles[es.styles[st].parent].vars; }
            vars = css_vars_start(es, vars);
            es.styles[st].vars = vars as i32;
            es.over_d0 = m;
            es.over_dn = dn;
            style_building = true;
            style_apply(es, st, inl);
            style_building = false;
            es.over_dn = 0;
            es.decls.resize(m);
            style_fix(es, st, n);
        }
    }
}
// The longhands `text` sets on element n, with their values computed there:
// pushed on the tail of es.css_moves (was = value). Returns how many.
fn style_values(es: Es&, n: i64, text: i64, part: i64) -> i64 {
    style_now(es);
    let src = motion_style(es, n, part);
    if src < 0 { return 0; }
    var from = es.styles[src];
    let prev_node = es.cx_node;
    let prev_st = es.cx_st;
    let prev_lh = es.cx_lh;
    let st = es.styles.len;
    es.cx_node = n; es.cx_st = st; es.cx_lh = st;
    es.styles.push(from);
    es.styles[st].values = es.cvals.len as i32;
    for p in NX { let v = es.cvals[es.styles[src].values + p]; es.cvals.push(v); }
    if from.extra >= 0 {
        var i: i64 = es.style_ext[from.extra].underlying;
        while i >= 0 {
            let item = es.motion_values[i];
            es.cvals[es.styles[st].values + item.prop] = item.value;
            i = item.previous;
        }
    }
    if from.plain_vars != -2 { from.vars = from.plain_vars; es.styles[st].vars = from.vars; }
    es.fs_base = 16.0;
    if from.parent >= 0 { es.fs_base = s_fs(es, from.parent); }
    es.fs_base *= style_grown(es, st);
    let m = es.decls.len;
    let t = es.strs[text];
    css_decl_list(es, t.start, t.start + t.len);
    // what "revert" takes it back to
    es.mlist.clear();
    es.mkeys.clear();
    es.mroots.clear();
    es.mhosts.clear();
    es.hints.clear();
    let pe = motion_name(es, part, n);
    css_match_rules(es, n, pe);
    if part == 0 { style_hints(es, n); }
    style_outside(es);
    // A reference can use a custom property set inside the same
    // keyframe. Resolve that frame's declarations as a temporary scope.
    let saved_vars = es.cvars.len;
    for i in m..es.decls.len {
        let d = es.decls[i];
        if d.prop != -2 { continue; }
        es.cvars.push(CssVar { name: d.name, val: d.v.s, next: es.styles[st].vars, lev: es.cur_key });
        es.styles[st].vars = (es.cvars.len - 1) as i32;
    }
    let head = es.styles[st].vars;
    let prev_sub = es.sub_node;
    let prev_rst = es.reg_st;
    let prev_cvup = es.cvup;
    let prev_rpe = es.rand_pe;
    es.sub_node = n;
    es.reg_st = st;
    es.cvup = from.vars;
    es.rand_pe = if pe >= 0 { pe } else { 0 };
    for i in saved_vars..es.cvars.len { css_var_resolve(es, i, head); }
    for i in m..es.decls.len {
        let d = es.decls[i];
        if d.prop != -3 { continue; }
        es.sub_node = n;
        let sb = css_subst_decl(es, d, head);
        if sb < 0 { continue; }
        let ts = es.strs[sb];
        css_decl(es, d.name, ts.start, ts.start + ts.len, false);
    }
    var k: i64 = 0;
    for pass in 5 {
        for i in m..es.decls.len {
            let d = es.decls[i];
            if d.prop >= 0 && style_pass(d.prop) == pass { style_set(es, st, decl_prop(es, st, d), d.v); }
        }
    }
    for i in m..es.decls.len {
        if es.decls[i].prop == -2 || es.decls[i].prop == -4 {
            var mv: i64 = es.decls[i].v.s;
            if es.decls[i].prop == -2 && dict_or(es.reg_at, es.decls[i].name, -1) >= 0 {
                let ts = es.strs[mv];
                var skip_res = str_is_fold(es, mv, "revert") || str_is_fold(es, mv, "revert-layer") ||
                    str_is_fold(es, mv, "unset") || str_is_fold(es, mv, "initial") || str_is_fold(es, mv, "inherit");
                if !skip_res && ts.len >= 8 {
                    let sib: const u8[:] = "sibling-";
                    for j in ts.len - 7 {
                        var ok = true;
                        for k2 in 8 {
                            var ch = es.units[ts.start + j + k2] as i64;
                            if ch >= 'A' && ch <= 'Z' { ch += 32; }
                            if ch != (sib[k2] as i64) { ok = false; break; }
                        }
                        if ok { skip_res = true; break; }
                    }
                }
                if !skip_res {
                    let slot = css_var_at(es, head, es.decls[i].name);
                    // Do not hand a bare string back to the animation layer when
                    // substitution would discard the attribute provenance.
                    if slot >= 0 && es.cvars[slot].val >= 0 && !es.cvars[slot].taint { mv = es.cvars[slot].val; }
                }
            }
            es.css_moves.push(CssMove { node: n, prop: -1 - es.decls[i].name, was: mv, now: -1 });
            k += 1;
        }
        if es.decls[i].prop < 0 { continue; }
        let p = decl_prop(es, st, es.decls[i]);
        let v = css_motion_text(es, st, p);
        es.css_moves.push(CssMove { node: n, prop: p, was: v, now: -1 });
        k += 1;
    }
    es.sub_node = prev_sub;
    es.reg_st = prev_rst;
    es.cvup = prev_cvup;
    es.rand_pe = prev_rpe;
    es.decls.resize(m);
    es.cvars.resize(saved_vars);
    es.cvals.resize(es.styles[st].values);
    es.styles.resize(st);
    es.cx_node = prev_node; es.cx_st = prev_st; es.cx_lh = prev_lh;
    return k;
}
// Presentational attributes.
fn style_hint(es: Es&, p: i64, v: CVal) { es.hints.push(CssHint { prop: p, v: v }); }
// An attribute's whole number, as HTML reads them; is there one?
fn attr_whole(es: Es&, n: i64, name: i64) -> i64, bool {
    let a = attr_get(es, n, name);
    if a < 0 { return 0, false; }
    let s = es.strs[a];
    var i = css_skip(es, s.start, s.start + s.len);
    let end = s.start + s.len;
    var neg = false;
    if i < end && (es.units[i] as i64 == '-' || es.units[i] as i64 == '+') { neg = es.units[i] as i64 == '-'; i += 1; }
    var k: i64 = 0;
    var any = false;
    while i < end && k < 100000000 {
        let c = es.units[i] as i64;
        if c < '0' || c > '9' { break; }
        k = k * 10 + c - '0';
        any = true;
        i += 1;
    }
    if neg { k = 0 - k; }
    return k, any;
}
fn counter_hint(es: Es&, what: const u8[:], k: i64) -> CVal {
    let u0 = es.units.len;
    units_ascii(es, what);
    units_num(es, k as f64);
    return CVal { k: CV_STR, s: str_from_tail(es, u0) as i32 };
}
// What the transition itself says of a pseudo-element: its size and place,
// and the keyframes it follows.
fn transition_hints(es: Es&, n: i64) {
    let a = attr_get(es, n, atom(es, "ua"));
    if a < 0 { return; }
    let m = es.decls.len;
    let s = es.strs[a];
    css_decl_list(es, s.start, s.start + s.len);
    for j in m..es.decls.len {
        let d = es.decls[j];
        if d.prop >= 0 { style_hint(es, d.prop, d.v); }
        else if d.prop == -4 || d.prop == -3 { es.hints.push(CssHint { prop: d.prop, v: d.v, name: d.name }); }
    }
    es.decls.resize(m);
}
// Style the pseudo-elements of transitions, after the elements they are in.
fn style_transitions(es: Es&, all: bool) {
    for i in es.vts.len {
        let v = es.vts[i];
        if v.doc != es.doc || es.nodes[v.scope].style < 0 { continue; }
        let was = cur_style_root;
        cur_style_root = node_root(es, v.scope);
        if all { style_element(es, v.root); style_tree_sig(es, v.root, 0); }
        else {
            let forced = es.nodes[v.scope].sdirty == 1 || es.nodes[v.scope].sdirty == 2;
            style_branch(es, v.root, forced);
        }
        cur_style_root = was;
    }
}
fn style_hints(es: Es&, n: i64) {
    let nm = es.nodes[n].name;
    let ns = es.nodes[n].ns;
    if ns == NS_VT { transition_hints(es, n); return; }
    if ns == 0 {
        if es.doc_quirks && nm == A_TABLE {
            var body: i64 = -1;
            let root = doc_element(es);
            if root >= 0 && es.nodes[root].ns == 0 && es.nodes[root].name == A_HTML {
                var c = es.nodes[root].first;
                while c >= 0 {
                    if es.nodes[c].kind == NK_ELEMENT && es.nodes[c].ns == 0 && es.nodes[c].name == A_BODY { body = c; break; }
                    c = es.nodes[c].next;
                }
            }
            if body >= 0 && es.nodes[body].style >= 0 {
                style_hint(es, X_COLOR, sv(es, es.nodes[body].style, X_COLOR));
            } else {
                style_hint(es, X_COLOR, es.css_init[X_COLOR]);
            }
        }
        if es.nodes[n].attr >= 0 {
            if nm == A_LI { let k, ok = attr_whole(es, n, A_VALUE_ATTR); if ok { style_hint(es, X_COUNTER_SET, counter_hint(es, "list-item ", k)); } }
            if nm == A_OL {
                let k, ok = attr_whole(es, n, A_START_ATTR);
                let rev = attr_get(es, n, atom(es, "reversed")) >= 0;
                if rev && !ok { let u0 = es.units.len; units_ascii(es, "reversed(list-item)"); style_hint(es, X_COUNTER_RESET, CVal { k: CV_STR, s: str_from_tail(es, u0) as i32 }); }
                else if rev { style_hint(es, X_COUNTER_RESET, counter_hint(es, "reversed(list-item) ", k + 1)); }
                else if ok { style_hint(es, X_COUNTER_RESET, counter_hint(es, "list-item ", k - 1)); }
            }
            if nm == A_OL || nm == A_LI || nm == A_UL {
                let a = attr_get(es, n, A_TYPE);
                if a >= 0 {
                    let s = es.strs[a];
                    if (nm == A_OL || nm == A_LI) && s.len == 1 {
                        let c = es.units[s.start] as i64;
                        if c == '1' { style_hint(es, X_LIST_STYLE_TYPE, cv_kw(atom(es, "decimal"))); }
                        if c == 'a' { style_hint(es, X_LIST_STYLE_TYPE, cv_kw(atom(es, "lower-alpha"))); }
                        if c == 'A' { style_hint(es, X_LIST_STYLE_TYPE, cv_kw(atom(es, "upper-alpha"))); }
                        if c == 'i' { style_hint(es, X_LIST_STYLE_TYPE, cv_kw(atom(es, "lower-roman"))); }
                        if c == 'I' { style_hint(es, X_LIST_STYLE_TYPE, cv_kw(atom(es, "upper-roman"))); }
                    }
                    if (nm == A_UL || nm == A_LI) && (s.len == 4 || s.len == 6) {
                        var low: u8[6] = [0; 6];
                        var ascii = true;
                        for k in s.len {
                            let u = es.units[s.start + k] as i64;
                            if u >= 128 { ascii = false; break; }
                            low[k] = ascii_lower(u) as u8;
                        }
                        if ascii {
                            let w = atom(es, low[0..s.len]);
                            if w == W_DISC || w == W_CIRCLE || w == W_SQUARE || w == W_NONE { style_hint(es, X_LIST_STYLE_TYPE, cv_kw(w)); }
                        }
                    }
                }
            }
        }
        if nm == A_SVG {
            style_hint_len(es, n, A_WIDTH, X_WIDTH);
            style_hint_len(es, n, A_HEIGHT, X_HEIGHT);
            return;
        }
        hints_of(es, n);
        return;
    }
    if ns == 2 {
        if math_node(es, n) == MG_SPACE { math_hint(es, n, "width", X_WIDTH); }
        let sl = attr_get(es, n, atom(es, "scriptlevel"));
        if sl >= 0 {
            let s = es.strs[sl];
            var a: i64 = 0;
            var b: i64 = s.len;
            while a < b && (es.units[s.start + a] == 32 || es.units[s.start + a] == 9 || es.units[s.start + a] == 10 || es.units[s.start + a] == 12 || es.units[s.start + a] == 13) { a += 1; }
            while b > a && (es.units[s.start + b - 1] == 32 || es.units[s.start + b - 1] == 9 || es.units[s.start + b - 1] == 10 || es.units[s.start + b - 1] == 12 || es.units[s.start + b - 1] == 13) { b -= 1; }
            if a < b {
                let first = es.units[s.start + a] as i64;
                let signed = first == '+' || first == '-';
                let d0 = if signed { a + 1 } else { a };
                var ok = d0 < b;
                for k in d0..b {
                    let u = es.units[s.start + k] as i64;
                    if u < '0' || u > '9' { ok = false; break; }
                }
                if ok {
                    var out: u8[>..] = [];
                    if signed {
                        out.append("add(");
                        if first == '-' { out.push('-'); }
                        for k in d0..b { out.push(es.units[s.start + k] as u8); }
                        out.push(')');
                    } else {
                        for k in d0..b { out.push(es.units[s.start + k] as u8); }
                    }
                    let val = CVal { k: CV_STR, s: atom(es, out[..]) as i32 };
                    let nm_md = atom(es, "math-depth");
                    es.hints.push(CssHint { prop: -4, v: val, name: nm_md });
                }
            }
        }
        let way = attr_get(es, n, atom(es, "dir"));
        if way >= 0 {
            let q = es.strs[way];
            if units_eq_ci(es, q.start, q.start + q.len, "ltr") { style_hint(es, X_DIRECTION, cv_kw(W_LTR)); }
            if units_eq_ci(es, q.start, q.start + q.len, "rtl") { style_hint(es, X_DIRECTION, cv_kw(W_RTL)); }
        }
        let ds = attr_get(es, n, atom(es, "displaystyle"));
        if ds >= 0 {
            for w in ["true", "false"] {
                let q = es.strs[ds];
                if !units_eq_ci(es, q.start, q.start + q.len, w) { continue; }
                es.hints.push(CssHint { prop: -4, v: CVal { k: CV_STR, s: atom(es, if w.len == 4 { "normal" } else { "compact" }) as i32 }, name: W_MATH_STYLE });
            }
        }
        let ms = attr_get(es, n, atom(es, "mathsize"));
        if ms >= 0 {
            let s = es.strs[ms];
            let m = es.decls.len;
            css_decl(es, atom(es, "font-size"), s.start, s.start + s.len, false);
            for j in m..es.decls.len { let d = es.decls[j]; if d.prop == X_FONT_SIZE && d.v.k != CV_STR && d.v.k != CV_KW { style_hint(es, X_FONT_SIZE, d.v); } }
            es.decls.resize(m);
        }
        let mc = attr_get(es, n, atom(es, "mathcolor"));
        if mc >= 0 {
            let s = es.strs[mc];
            let m = es.decls.len;
            css_decl(es, atom(es, "color"), s.start, s.start + s.len, false);
            for j in m..es.decls.len { let d = es.decls[j]; if d.prop == X_COLOR { style_hint(es, X_COLOR, d.v); } }
            es.decls.resize(m);
        }
        let mb = attr_get(es, n, atom(es, "mathbackground"));
        if mb >= 0 {
            let s = es.strs[mb];
            let m = es.decls.len;
            css_decl(es, atom(es, "background-color"), s.start, s.start + s.len, false);
            for j in m..es.decls.len { let d = es.decls[j]; if d.prop == X_BACKGROUND_COLOR { style_hint(es, X_BACKGROUND_COLOR, d.v); } }
            es.decls.resize(m);
        }
        return;
    }
    if ns == 1 { svg_hints(es, n); }
    if nm != A_SVG || svg_nested_viewport(es, n) { return; }
    style_hint_len(es, n, A_WIDTH, X_WIDTH);
    style_hint_len(es, n, A_HEIGHT, X_HEIGHT);
}
// The attributes of SVG that are properties too.
const SVG_PROPS = "fill stroke stroke-width fill-opacity stroke-opacity fill-rule clip-rule stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset stop-color stop-opacity text-anchor opacity visibility display text-overflow color font-size font-family font-weight font-style clip clip-path mask filter letter-spacing overflow pointer-events cursor mask-type dominant-baseline alignment-baseline baseline-shift paint-order text-decoration word-spacing direction unicode-bidi font-variant font-stretch font-size-adjust writing-mode image-rendering shape-rendering text-rendering color-interpolation color-interpolation-filters flood-color flood-opacity lighting-color marker-start marker-mid marker-end vector-effect transform-origin";
fn svg_nested_viewport(es: Es&, n: i64) -> bool {
    let p = es.nodes[n].parent;
    return p >= 0 && es.nodes[p].kind == NK_ELEMENT && es.nodes[p].ns == 1 && !svg_is(es, p, "foreignObject");
}
// Which of an SVG element's attributes are its geometry.
fn svg_geometry(es: Es&, n: i64) -> const u8[:] {
    let nm = es.nodes[n].name;
    if str_eq_ascii(es, nm, "rect") { return "x y width height rx ry"; }
    if str_eq_ascii(es, nm, "circle") { return "cx cy r"; }
    if str_eq_ascii(es, nm, "ellipse") { return "cx cy rx ry"; }
    if str_eq_ascii(es, nm, "image") || str_eq_ascii(es, nm, "use") || str_eq_ascii(es, nm, "foreignObject") { return "x y width height"; }
    // A nested svg sets its viewport from attributes, without mapping
    // those dimensions onto the CSS width and height properties.
    if nm == A_SVG && svg_nested_viewport(es, n) { return "x y"; }
    return "";
}
// An attribute that is a property.
fn svg_hint(es: Es&, n: i64, name: i64) {
    let a = attr_get(es, n, name);
    if a < 0 { return; }
    let m = es.decls.len;
    let s = es.strs[a];
    let id = dict_or(es.css_ids, name, -1);
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    // SVG image dimensions are length attributes. An empty value or
    // keyword resolves to zero, while a CSS declaration can still set auto.
    if (id == X_WIDTH || id == X_HEIGHT) && svg_is(es, n, "image") &&
        (es.vt.len == mark || es.vt[mark].t == VT_IDENT) {
        es.vt.resize(mark);
        style_hint(es, id, cv_px(0.0));
        return;
    }
    // A negative radius is an invalid presentation attribute. Leave
    // the initial auto value so the other radius can supply it.
    if es.vt.len == mark + 1 && (es.vt[mark].t == VT_NUM || es.vt[mark].t == VT_DIM) &&
        es.vt[mark].a < 0.0 && (str_eq_ascii(es, name, "r") || str_eq_ascii(es, name, "rx") || str_eq_ascii(es, name, "ry")) {
        es.vt.resize(mark);
        return;
    }
    let plain = es.vt.len == mark + 1 && es.vt[mark].t == VT_NUM;
    var num = 0.0;
    if plain { num = es.vt[mark].a; }
    es.vt.resize(mark);
    if plain && id >= 0 && (es.css_types[id] == 'l' || es.css_types[id] == 'f') { style_hint(es, id, cv_px(num)); return; }
    if plain && str_eq_ascii(es, name, "baseline-shift") {
        let start = es.units.len;
        units_num(es, num); units_ascii(es, "px");
        let value = str_from_tail(es, start);
        es.hints.push(CssHint { prop: -4, v: CVal { k: CV_STR, s: value as i32 }, name: name });
        return;
    }
    css_decl(es, name, s.start, s.start + s.len, false);
    for j in m..es.decls.len { let d = es.decls[j]; if d.prop >= 0 { style_hint(es, d.prop, d.v); } else if d.prop == -4 || d.prop == -3 { es.hints.push(CssHint { prop: d.prop, v: d.v, name: d.name }); } }
    es.decls.resize(m);
}
fn svg_hint_geometry(es: Es&, n: i64) {
    let t = svg_geometry(es, n);
    var i: i64 = 0;
    while i < t.len {
        let e = css_word_end(t, i);
        let name = atom(es, t[i..e]);
        svg_hint(es, n, name);
        i = e + 1;
    }
}
// A unitless SVG number and the first unit following it. No advance
// indicates a missing number. Path data can omit the next separator.
fn svg_number(es: const Es&, start: i64, hi: i64) -> f64, i64 {
    if start >= hi { return 0.0, start; }
    var i = start;
    if es.units[i] as i64 == '-' || es.units[i] as i64 == '+' { i += 1; }
    var digits: i64 = 0;
    while i < hi && is_digit_unit(es.units[i] as i64) { i += 1; digits += 1; }
    if i < hi && es.units[i] as i64 == '.' { i += 1; while i < hi && is_digit_unit(es.units[i] as i64) { i += 1; digits += 1; } }
    if digits == 0 { return 0.0, start; }
    if i < hi && (es.units[i] as i64 | 32) == 'e' {
        var e = i + 1;
        if e < hi && (es.units[e] as i64 == '-' || es.units[e] as i64 == '+') { e += 1; }
        if e < hi && is_digit_unit(es.units[e] as i64) { i = e; while i < hi && is_digit_unit(es.units[i] as i64) { i += 1; } }
    }
    let v = units_to_num(es.units[start..i]);
    if v - v != 0.0 { return 0.0, start; }
    return v, i;
}

// SVG presentation transforms are unitless and may rotate around a
// point. Translate the SVG grammar into the CSS transform list used by
// the cascade, resolved style, box geometry and painting.
fn svg_translate(es: Es&, out: u16[>..]&, x: f64, y: f64) {
    push_ascii(out, "translate(");
    num_to_units(out, x, es.buf);
    push_ascii(out, "px, ");
    num_to_units(out, y, es.buf);
    push_ascii(out, "px)");
}
fn svg_transform_value(es: Es&, source: i64) -> i64 {
    let a = es.strs[source];
    var sp = SelP { pos: a.start, end: a.start + a.len };
    var out: u16[>..] = [];
    sp_ws(es, sp);
    while sp.pos < sp.end {
        let word = sp_ident(es, sp, false);
        if word < 0 { return -1; }
        let translate = str_eq_ascii(es, word, "translate");
        let scale = str_eq_ascii(es, word, "scale");
        let rotate = str_eq_ascii(es, word, "rotate");
        let matrix = str_eq_ascii(es, word, "matrix");
        let skew = str_eq_ascii(es, word, "skewX") || str_eq_ascii(es, word, "skewY");
        if !translate && !scale && !rotate && !matrix && !skew { return -1; }
        sp_ws(es, sp);
        if sp_unit(es, sp, 0) != '(' { return -1; }
        sp.pos += 1;
        sp_ws(es, sp);
        var g: f64[6] = [0.0; 6];
        var k: i64 = 0;
        loop {
            if k >= 6 { return -1; }
            let value, after = svg_number(es, sp.pos, sp.end);
            if after == sp.pos { return -1; }
            g[k] = value;
            sp.pos = after;
            k += 1;
            let space = sp_ws(es, sp);
            if sp_unit(es, sp, 0) == ')' { sp.pos += 1; break; }
            if sp_unit(es, sp, 0) == ',' { sp.pos += 1; sp_ws(es, sp); }
            else if !space { return -1; }
        }
        if (matrix && k != 6) || (skew && k != 1) || (rotate && k != 1 && k != 3) || ((scale || translate) && k > 2) { return -1; }
        if out.len > 0 { out.push(' '); }
        if translate { svg_translate(es, out, g[0], g[1]); }
        else {
            if rotate && k == 3 { svg_translate(es, out, g[1], g[2]); out.push(' '); }
            let name = es.strs[word];
            out.append(es.units[name.start..name.start + name.len]);
            out.push('(');
            for j in (if rotate { 1 } else { k }) {
                if j != 0 { push_ascii(out, ", "); }
                num_to_units(out, g[j], es.buf);
            }
            if rotate || skew { push_ascii(out, "deg"); }
            out.push(')');
            if rotate && k == 3 { out.push(' '); svg_translate(es, out, 0.0 - g[1], 0.0 - g[2]); }
        }
        sp_ws(es, sp);
        if sp_unit(es, sp, 0) == ',' {
            sp.pos += 1;
            sp_ws(es, sp);
            if sp.pos == sp.end { return -1; }
        }
    }
    if out.len == 0 { return -1; }
    return traced_atom(es, out[..]);
}
fn svg_hints(es: Es&, n: i64) {
    // Inside an SVG viewport the default origin is its top left. An
    // authored center (including 50% 50%) still uses the viewport center.
    let parent = es.nodes[n].parent;
    if parent >= 0 && es.nodes[parent].ns == 1 && !str_eq_ascii(es, es.nodes[parent].name, "foreignObject") {
        style_hint(es, X_TRANSFORM_ORIGIN, CVal { k: CV_STR, s: atom(es, "0 0") as i32 });
    }
    if es.nodes[n].attr < 0 { return; }
    svg_hint_geometry(es, n);
    // Keep the path in its original units. Serialize the command stream
    // only when CSSOM asks for it, using the same parser as painting.
    if svg_is(es, n, "path") {
        let d = attr_get(es, n, atom(es, "d"));
        if d >= 0 { style_hint(es, X_D, CVal { k: CV_STR, a: 1.0, s: d as i32 }); }
    }
    let pattern = svg_is(es, n, "pattern");
    let gradient = svg_is(es, n, "linearGradient") || svg_is(es, n, "radialGradient");
    let attr = attr_get(es, n, if pattern { atom(es, "patternTransform") } else if gradient { atom(es, "gradientTransform") } else { atom(es, "transform") });
    if attr >= 0 {
        let value = svg_transform_value(es, attr);
        if value >= 0 { style_hint(es, X_TRANSFORM, CVal { k: CV_STR, s: value as i32 }); }
    }
    if es.svg_names.len == 0 {
        let t = SVG_PROPS;
        var i: i64 = 0;
        while i < t.len { let e = css_word_end(t, i); es.svg_names.push(atom(es, t[i..e])); i = e + 1; }
    }
    // On SMIL elements fill is timing behavior, not a paint.
    let timing = svg_is(es, n, "animate") || svg_is(es, n, "animateMotion") || svg_is(es, n, "animateTransform") || svg_is(es, n, "set");
    for i in es.svg_names.len {
        if timing && str_eq_ascii(es, es.svg_names[i], "fill") { continue; }
        svg_hint(es, n, es.svg_names[i]);
    }
    if (es.nodes[n].state & NS_DOM_IMAGE) == 0 && str_eq_ascii(es, es.nodes[n].name, "image") {
        var a = attr_get(es, n, atom(es, "href"));
        if a < 0 { a = attr_get(es, n, atom(es, "xlink:href")); }
        if a >= 0 { let s = es.strs[a]; css_img(es, s.start, s.start + s.len); }
    }
}
fn style_hint_len(es: Es&, n: i64, at: i64, prop: i64) {
    let a = attr_get(es, n, at);
    if a < 0 { return; }
    let mark = es.vt.len;
    let s = es.strs[a];
    css_tokens(es, s.start, s.start + s.len);
    if es.vt.len > mark {
        let t = es.vt[mark];
        if t.t == VT_NUM { style_hint(es, prop, cv_px(t.a)); }
        else if t.t == VT_DIM && t.s == U_PCT { style_hint(es, prop, CVal { k: CV_LEN, b: t.a }); }
        else if t.t == VT_DIM { style_hint(es, prop, cv_px(t.a)); }
    }
    es.vt.resize(mark);
}
// Apply es.mlist (sorted) and the inline declarations, normal then important.
fn style_apply(es: Es&, st: i64, inl: i64) {
    if es.styles[st].extra >= 0 { es.style_ext[es.styles[st].extra].try_priority = 0; }
    var inherited: i64 = -1;
    if es.motion_values.len > 0 && es.over_dn == 0 && !es.cq_self {
        inherited = motion_destination(es, es.styles[st].parent);
        if inherited >= 0 {
            if es.motion_inherits.len < NX { es.motion_inherits.resize(NX, false); }
            var i = inherited;
            while i >= 0 {
                let v = es.motion_values[i];
                es.motion_inherits[v.prop] = es.css_inh[v.prop];
                i = v.previous;
            }
            es.track_inheritance = true;
        }
    }
    // what is !important goes the other way: the weakest layers win, and the
    // browser's own rules at last
    var imps = false;
    es.imp_props.clear();
    for i in es.mlist.len {
        let ri = es.mlist[i];
        if es.rules[ri].d0 < 0 { css_rule_ready(es, ri); }
        if !imps {
            let r = es.rules[ri];
            for k in r.dn { if es.decls[r.d0 + k].imp { imps = true; break; } }
        }
    }
    if imps {
        es.ilist.clear();
        es.ikeys.clear();
        for i in es.mlist.len {
            let x = es.mkeys[i];
            let key = (3 - x / 0x400000000000000) * 0x400000000000000 + (8191 - x % 0x400000000000000 / 0x200000000000) * 0x200000000000 + x % 0x200000000000;
            es.ilist.push(i);
            es.ikeys.push(key);
            var k = es.ikeys.len - 1;
            while k > 0 && es.ikeys[k - 1] > key {
                let a = es.ikeys[k - 1];
                let b = es.ilist[k - 1];
                es.ikeys[k] = a;
                es.ilist[k] = b;
                k -= 1;
            }
            es.ikeys[k] = key;
            es.ilist[k] = i;
        }
    }
    for pass in 5 {
        if es.cq_self && pass != 4 { continue; }
        // 0: custom properties; 1: font-family, writing-mode; 2: font-size, overflow; 3: line-height
        // and the font; 4: the rest
        if pass == 1 { es.font_vars.clear(); css_vars_resolve(es, st); }
        if pass == 2 {
            if es.styles[st].parent < 0 { es.root_st = st; }
            style_zoom(es, st); style_font_base(es, st);
        }
        if pass >= 1 {
            es.reg_st = st;
            let parent = es.styles[st].parent;
            es.cvup = if parent >= 0 { es.styles[parent].vars as i64 } else { -1 };
        }
        if pass == 3 {
            // Font-relative lengths use the capped specified size. The
            // computed font is capped again after applying CSS zoom.
            let size = s_fs(es, st);
            let z = st_zoom(es, st);
            if size > 10000.0 * z || size < 1.1920928955078125e-7 * z {
                es.cvals[es.styles[st].values + X_FONT_SIZE].a = if size < 1.1920928955078125e-7 * z { 0.0 } else { 10000.0 * z };
            }
            if es.styles[st].parent < 0 { es.root_fs = s_fs(es, st); es.root_st = st; }
            // Re-evaluate custom properties with font-relative units against final font-size.
            if es.font_vars.len > 0 {
                es.re_resolving_font_vars = true;
                var fi: i64 = 0;
                while fi + 1 < es.font_vars.len {
                    let slot = es.font_vars[fi];
                    let orig_raw = es.font_vars[fi + 1];
                    es.cvars[slot].val = orig_raw as i32;
                    es.cvars[slot].how = 0;
                    es.cvars[slot].unit_deps = 0;
                    es.cvars[slot].taint = false;
                    es.cvars[slot].image_taint = false;
                    fi += 2;
                }
                fi = 0;
                while fi + 1 < es.font_vars.len {
                    let slot = es.font_vars[fi];
                    css_var_resolve(es, slot, es.styles[st].vars);
                    fi += 2;
                }
                es.re_resolving_font_vars = false;
                es.font_vars.clear();
            }
        }
        var hinted = es.hints.len == 0;
        var inline_pending = inl > 0;
        for i in es.mlist.len {
            // Normal outer-tree ::part rules outrank even an inline
            // declaration in the shadow tree. Important order reverses.
            if inline_pending && es.mkeys[i] >= 3 * 0x400000000000000 {
                es.cur_root = -1;
                es.cur_host = -1;
                if !hinted { style_hinted(es, st, pass); hinted = true; }
                style_inline(es, st, inl, pass, false);
                inline_pending = false;
            }
            if !hinted && es.mkeys[i] >= 0x400000000000000 { es.cur_root = -1; es.cur_host = -1; style_hinted(es, st, pass); hinted = true; }
            es.cur_at = i;
            es.cur_key = es.mkeys[i];
            es.cur_root = if i < es.mroots.len { es.mroots[i] } else { -1 };
            es.cur_host = if i < es.mhosts.len { es.mhosts[i] } else { -1 };
            let r = es.rules[es.mlist[i]];
            style_decls(es, st, r.d0, r.dn, pass, false);
        }
        es.cur_root = -1;
        es.cur_host = -1;
        if !hinted { style_hinted(es, st, pass); }
        if inline_pending { style_inline(es, st, inl, pass, false); }
        if imps {
            var own = false;
            for j in es.ilist.len {
                let i = es.ilist[j];
                if !own && es.mkeys[i] < 2 * 0x400000000000000 { es.cur_root = -1; es.cur_host = -1; if inl > 0 { style_inline(es, st, inl, pass, true); } own = true; }
                es.cur_at = i;
                es.cur_key = es.mkeys[i];
                es.cur_root = if i < es.mroots.len { es.mroots[i] } else { -1 };
                es.cur_host = if i < es.mhosts.len { es.mhosts[i] } else { -1 };
                let r = es.rules[es.mlist[i]];
                es.cur_imp = true;
                style_decls(es, st, r.d0, r.dn, pass, true);
                es.cur_imp = false;
            }
            es.cur_root = -1;
            es.cur_host = -1;
            if !own && inl > 0 { style_inline(es, st, inl, pass, true); }
        }
        else if inl > 0 { style_inline(es, st, inl, pass, true); }
        es.cur_root = -1;
        es.cur_host = -1;
        if es.over_dn > 0 { style_outside(es); style_decls(es, st, es.over_d0, es.over_dn, pass, false); }
    }
    if inherited >= 0 {
        es.track_inheritance = false;
        while inherited >= 0 {
            var v = es.motion_values[inherited];
            inherited = v.previous;
            if !es.motion_inherits[v.prop] { continue; }
            let x = st_ext_at(es, st);
            if v.value.k == CV_LEN { v.value.a *= style_grown(es, st); }
            v.previous = es.style_ext[x].destination;
            es.style_ext[x].destination = es.motion_values.len as i32;
            es.motion_values.push(v);
        }
    }
}
fn style_inline(es: Es&, st: i64, inl: i64, pass: i64, imp: bool) {
    style_outside(es);
    es.cur_imp = imp;
    style_decls(es, st, inl / 65536, inl % 65536, pass, imp);
    es.cur_imp = false;
}
// Declarations outside of rules, stronger than all of them, come next.
fn style_outside(es: Es&) {
    es.cur_at = es.mlist.len;
    es.cur_key = 2 * 0x400000000000000 + 8000 * 0x200000000000;
}
fn style_hinted(es: Es&, st: i64, pass: i64) {
    for i in es.hints.len {
        let h = es.hints[i];
        if h.prop == -4 {
            if pass >= 3 && pass == keep_pass(es, h.name) { style_keep(es, st, h.name, h.v.s, h.v.source); }
            else if pass == 1 && math_property(h.name) { style_math(es, st, h.name, h.v.s); }
        }
        else if h.prop == -3 {
            if pass == 0 { continue; }
            if !substitution_pass(es, h.name, pass) { continue; }
            es.sub_node = es.styles[st].node;
            es.fn_scope = node_root(es, es.styles[st].node);
            let text = css_subst_decl(es, CssDecl { prop: -3, name: h.name as i32, v: h.v, imp: false }, es.styles[st].vars);
            let m = es.decls.len;
            if text >= 0 {
                let ts = es.strs[text];
                css_decl(es, h.name, ts.start, ts.start + ts.len, false);
            }
            for j in m..es.decls.len {
                let e = es.decls[j];
                if e.prop >= 0 && style_pass(e.prop) == pass { style_set(es, st, decl_prop(es, st, e), e.v); }
                if e.prop == -4 && pass >= 3 && pass == keep_pass(es, e.name) { style_keep(es, st, e.name, e.v.s, e.v.source); }
                if e.prop == -4 && pass == 1 && math_property(e.name) { style_math(es, st, e.name, e.v.s); }
            }
            es.decls.resize(m);
        }
        else if style_pass(h.prop) == pass { style_set(es, st, h.prop, h.v); }
    }
}
// Property p as the rules weaker than the one being applied have it: those of
// weaker origins (revert), of weaker layers (revert-layer), or just the one
// before (revert-rule).
recursive fn style_revert(es: Es&, st: i64, p: i64, kw: i64) {
    let m = es.decls.len;
    var how = kw;
    var at = es.cur_at;
    var key = es.cur_key;
    // all the normal rules are weaker than an important one
    if how == W_REVERT_RULE && es.cur_imp { at = es.mlist.len; }
    if how == W_REVERT_LAYER && es.cur_imp && at == es.mlist.len {
        // an important declaration of an element's own gives way to those in sheets
        var j = es.ilist.len - 1;
        while j >= 0 {
            let r = es.rules[es.mlist[es.ilist[j]]];
            if es.mkeys[es.ilist[j]] >= 0x400000000000000 {
                var k = r.dn - 1;
                while k >= 0 {
                    let d = es.decls[r.d0 + k];
                    if d.imp && d.prop >= 0 && decl_prop(es, st, d) == p && !(d.v.k == CV_KW && css_reverts(d.v.s)) { style_dress(es, st, p, true); style_set(es, st, p, d.v); return; }
                    k -= 1;
                }
            }
            j -= 1;
        }
    }
    var i = at - 1;
    while i >= -1 {
        let was = key;
        if i < 0 || es.mkeys[i] < 0x400000000000000 {
            // presentational hints are before the author's own rules
            if was >= 0x400000000000000 && how != W_REVERT {
                for j in es.hints.len { let h = es.hints[j]; if h.prop == p { es.decls.resize(m); style_set(es, st, p, h.v); return; } }
            }
            if i < 0 { break; }
        }
        let k = es.mkeys[i];
        var weaker = true;
        if how == W_REVERT { weaker = (k + 0x400000000000000) / 0x800000000000000 < (key + 0x400000000000000) / 0x800000000000000; }
        else if how == W_REVERT_LAYER { weaker = k / 0x200000000000 < key / 0x200000000000; }
        if weaker {
            let r = es.rules[es.mlist[i]];
            var v = CVal {};
            var found = false;
            for j in r.dn {
                let d = es.decls[r.d0 + j];
                if d.imp { continue; }
                if d.prop >= 0 && decl_prop(es, st, d) == p { v = d.v; found = true; }
                else if d.prop == -3 {
                    let h = if i < es.mhosts.len { es.mhosts[i] as i64 } else { -1 };
                    es.sub_node = if h >= 0 { h } else { es.styles[st].node as i64 };
                    let r_root = if i < es.mroots.len { es.mroots[i] as i64 } else { -1 };
                    es.fn_scope = if r_root >= 0 { r_root } else { node_root(es, es.styles[st].node) };
                    let text = css_subst_decl(es, d, es.styles[st].vars);
                    if text < 0 { continue; }
                    let ts = es.strs[text];
                    css_decl(es, d.name, ts.start, ts.start + ts.len, false);
                    for q in m..es.decls.len { if decl_prop(es, st, es.decls[q]) == p { v = es.decls[q].v; found = true; } }
                    es.decls.resize(m);
                }
            }
            if found {
                if v.k == CV_KW && css_reverts(v.s) { how = v.s; key = k; }
                else { style_dress(es, st, p, k >= 0x400000000000000); style_set(es, st, p, v); return; }
            }
        }
        i -= 1;
    }
    if p == X_FONT_SIZE { es.cvals[es.styles[st].values + p] = cv_px(es.fs_base); return; }
    style_set(es, st, p, cv_kw(W_UNSET));
}
fn css_reverts(w: i64) -> bool { return w == W_REVERT || w == W_REVERT_LAYER || w == W_REVERT_RULE; }
// A declaration containing var() is expanded only after the cascade.
// Schedule its substitution on every pass that can consume a longhand.
fn substitution_pass(es: const Es&, name: i64, pass: i64) -> bool {
    let pid = dict_or(es.css_ids, name, -1);
    if pid >= 0 { return style_pass(pid) == pass; }
    let code = dict_or(es.css_short, name, 0);
    if code == SH_OVERFLOW { return style_pass(X_OVERFLOW_X) == pass; }
    if pass == 1 && math_property(name) { return true; }
    return pass == keep_pass(es, name) || code == SH_FONT || code == SH_ALL;
}
fn style_pass(p: i64) -> i64 { if p == X_FONT_FAMILY || p == X_DIRECTION || p == X_WRITING_MODE || p == X_TEXT_ORIENTATION || p == X_ZOOM { return 1; } if p == X_FONT_SIZE || p == X_OVERFLOW_X || p == X_OVERFLOW_Y { return 2; } if p == X_LINE_HEIGHT || p == X_FONT_WEIGHT || p == X_FONT_STYLE { return 3; } return 4; }
fn style_is_mono(es: const Es&, st: i64) -> bool { let v = sv(es, st, X_FONT_FAMILY); if v.k == CV_STR { return str_eq_ascii(es, v.s, "monospace"); } let f = s_kw(es, st, X_FONT_FAMILY); return f >= 0 && str_eq_ascii(es, f, "monospace"); }
// The size relative font sizes count from: the parent's, except that plain
// `monospace` text is 13/16 the size.
fn style_font_base(es: Es&, st: i64) {
    let parent = es.styles[st].parent;
    var fs = 16.0;
    var pm = false;
    if parent >= 0 { fs = s_fs(es, parent); pm = style_is_mono(es, parent); }
    fs *= style_grown(es, st);
    let m = style_is_mono(es, st);
    let ab = parent >= 0 && es.styles[parent].fabs;
    es.styles[st].fabs = ab;
    if m && !pm && !ab { fs = fs * 13.0 / 16.0; }
    if !m && pm && !ab { fs = fs * 16.0 / 13.0; }
    es.fs_base = fs;
    // The font size of a MathML element follows its script level.
    let n = es.styles[st].node;
    if es.has_math && parent >= 0 && es.styles[st].math_depth != es.styles[parent].math_depth && n >= 0 && es.nodes[n].ns == 2 { let k = math_scale(es, st); fs *= k; }
    es.cvals[es.styles[st].values + X_FONT_SIZE] = cv_px(fs);
}
fn css_has_url_fn(es: const Es&, s: i64) -> bool {
    let q = es.strs[s];
    let lo = q.start;
    let hi = q.start + q.len;
    for i in lo..hi {
        if es.units[i] as i64 != '(' { continue; }
        var j = i;
        while j > lo && (is_css_ident(es.units[j - 1] as i64) || es.units[j - 1] as i64 == '-') { j -= 1; }
        let n = i - j;
        if n == 3 {
            let a = ascii_lower(es.units[j] as i64); let b = ascii_lower(es.units[j + 1] as i64); let c = ascii_lower(es.units[j + 2] as i64);
            if (a == 'u' && b == 'r' && c == 'l') || (a == 's' && b == 'r' && c == 'c') { return true; }
        } else if n == 5 {
            if ascii_lower(es.units[j] as i64) == 'i' && ascii_lower(es.units[j + 1] as i64) == 'm' && ascii_lower(es.units[j + 2] as i64) == 'a' && ascii_lower(es.units[j + 3] as i64) == 'g' && ascii_lower(es.units[j + 4] as i64) == 'e' { return true; }
        } else if n == 9 || n == 17 {
            if ascii_lower(es.units[i - 3] as i64) == 's' && ascii_lower(es.units[i - 2] as i64) == 'e' && ascii_lower(es.units[i - 1] as i64) == 't' { return true; }
        }
    }
    return false;
}
fn css_url_has_scheme(es: const Es&, lo: i64, hi: i64) -> bool {
    if lo >= hi { return false; }
    let c0 = ascii_lower(es.units[lo] as i64);
    if c0 < 'a' || c0 > 'z' { return false; }
    for i in (lo + 1)..hi {
        let c = ascii_lower(es.units[i] as i64);
        if c == ':' { return true; }
        if !((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '+' || c == '-' || c == '.') { return false; }
    }
    return false;
}
fn css_resolve_urls(es: Es&, text: i64, base: i64) -> i64 {
    if base < 0 || !css_has_url_fn(es, text) { return text; }
    let q = es.strs[text];
    let lo = q.start; let hi = q.start + q.len;
    let bs = es.strs[base];
    let blo = bs.start; let bhi = bs.start + bs.len;
    // Find base origin end (after host) and directory end (last '/' before '?' or '#').
    var bpath_end = bhi;
    for i in blo..bhi { let c = es.units[i] as i64; if c == '?' || c == '#' { bpath_end = i; break; } }
    var bscheme_end = blo;
    for i in blo..bpath_end { if es.units[i] as i64 == ':' { bscheme_end = i + 1; break; } }
    var borigin_end = bpath_end;
    if bscheme_end + 2 <= bpath_end && es.units[bscheme_end] as i64 == '/' && es.units[bscheme_end + 1] as i64 == '/' {
        for i in (bscheme_end + 2)..bpath_end { if es.units[i] as i64 == '/' { borigin_end = i; break; } }
    }
    var bdir_end = borigin_end;
    for i in borigin_end..bpath_end { if es.units[i] as i64 == '/' { bdir_end = i + 1; } }
    var changed = false;
    var out_lo: i64 = -1;
    var last = lo;
    var i = lo;
    while i + 4 <= hi {
        if ascii_lower(es.units[i] as i64) == 'u' && ascii_lower(es.units[i + 1] as i64) == 'r' && ascii_lower(es.units[i + 2] as i64) == 'l' && es.units[i + 3] as i64 == '(' && (i == lo || !is_css_ident(es.units[i - 1] as i64)) {
            let close = css_scan(es, i + 4, hi, ')', -1, -1);
            if close < hi {
                var u0 = i + 4; var u1 = close;
                while u0 < u1 && is_css_space(es.units[u0] as i64) { u0 += 1; }
                while u1 > u0 && is_css_space(es.units[u1 - 1] as i64) { u1 -= 1; }
                if u1 - u0 >= 2 && ((es.units[u0] as i64 == '"' && es.units[u1 - 1] as i64 == '"') || (es.units[u0] as i64 == '\'' && es.units[u1 - 1] as i64 == '\'')) { u0 += 1; u1 -= 1; }
                if u0 < u1 && es.units[u0] as i64 != '#' && !css_url_has_scheme(es, u0, u1) {
                    if !changed { changed = true; out_lo = es.units.len; }
                    for k in last..i { es.units.push(es.units[k]); }
                    units_ascii(es, "url(\"");
                    if u0 + 1 < u1 && es.units[u0] as i64 == '/' && es.units[u0 + 1] as i64 == '/' {
                        for k in blo..bscheme_end { es.units.push(es.units[k]); }
                        for k in u0..u1 { es.units.push(es.units[k]); }
                    } else if es.units[u0] as i64 == '/' {
                        for k in blo..borigin_end { es.units.push(es.units[k]); }
                        for k in u0..u1 { es.units.push(es.units[k]); }
                    } else {
                        for k in blo..bdir_end { es.units.push(es.units[k]); }
                        if bdir_end == borigin_end { es.units.push('/' as u16); }
                        for k in u0..u1 { es.units.push(es.units[k]); }
                    }
                    units_ascii(es, "\")");
                    last = close + 1;
                    i = close + 1;
                    continue;
                }
            }
        }
        i += 1;
    }
    if !changed { return text; }
    for k in last..hi { es.units.push(es.units[k]); }
    return str_from_tail(es, out_lo);
}
// Position options override ordinary author values but not !important
// declarations or sampled effects. Preserve their physical longhands
// until placement, where the winning option is determined.
fn position_priority(es: Es&, st: i64, p: i64) {
    if !es.has_position_tries || p < X_MARGIN_TOP || p > X_LEFT || p > X_MARGIN_LEFT && p < X_WIDTH { return; }
    let x = st_ext_at(es, st);
    es.style_ext[x].try_priority = es.style_ext[x].try_priority | (1 << (p - X_MARGIN_TOP)) as i32;
}
// Both direct and substituted declarations contribute the same physical
// longhands to the cascade. Record !important before sampling animations,
// including when an invalid computed value expanded to unset.
// The bit in Style.dressed of each of CSS UI's properties that disable native
// appearance, 0 for others. Their logical forms are already physical here.
fn dress_bit(p: i64) -> i32 {
    if p < X_BACKGROUND_COLOR || p > X_BORDER_IMAGE_REPEAT { return 0; }
    if p <= X_BORDER_BOTTOM_LEFT_RADIUS { return (1 << (p - X_BACKGROUND_COLOR)) as i32; }
    if p >= X_BORDER_IMAGE_SOURCE { return (1 << (17 + p - X_BORDER_IMAGE_SOURCE)) as i32; }
    let rest = [X_BACKGROUND_IMAGE, X_BACKGROUND_POSITION, X_BACKGROUND_SIZE, X_BACKGROUND_CLIP, X_BACKGROUND_ORIGIN, X_BACKGROUND_ATTACHMENT];
    for i in rest.len { if rest[i] == p { return (1 << (22 + i)) as i32; } }
    return 0;
}
// Whether p's value so far is the page's own.
fn style_dress(es: Es&, st: i64, p: i64, own: bool) {
    let bit = dress_bit(p);
    if bit == 0 { return; }
    let was = es.styles[st].dressed;
    es.styles[st].dressed = if own { was | bit } else { was & ~bit };
}
fn style_longhand(es: Es&, st: i64, d0: i64, d: CssDecl) {
    let p = decl_prop(es, st, d);
    if d.imp && es.css_motion { es.imp_props.push(p); }
    if d.imp || es.over_dn > 0 && d0 == es.over_d0 { position_priority(es, st, p); }
    // The page's own border or background turns off a control's native look.
    // Reverting it takes that back, unless style_revert finds an earlier one.
    if es.cur_key >= 0x400000000000000 { style_dress(es, st, p, !(d.v.k == CV_KW && css_reverts(d.v.s))); }
    style_set(es, st, p, d.v);
}
fn style_decls(es: Es&, st: i64, d0: i64, dn: i64, pass: i64, imp: bool) {
    for k in dn {
        let d = es.decls[d0 + k];
        if d.imp != imp { continue; }
        if d.prop == -2 {
            if pass == 0 {
                if imp && es.css_motion { es.imp_props.push(-1 - d.name); }
                var taint = false;
                var img_taint = false;
                if d0 == es.over_d0 && es.over_dn > 0 {
                    let old = css_var_at(es, es.styles[st].plain_vars, d.name);
                    if old >= 0 {
                        if es.cvars[old].how < 3 { css_var_resolve(es, old, es.styles[st].plain_vars); }
                        taint = es.cvars[old].taint;
                        img_taint = es.cvars[old].image_taint;
                    }
                }
                es.cvars.push(CssVar { name: d.name, val: d.v.s, next: es.styles[st].vars, taint: taint, image_taint: img_taint, lev: es.cur_key, scope: es.cur_root });
                es.styles[st].vars = (es.cvars.len - 1) as i32;
            }
            continue;
        }
        if pass == 0 { continue; }
        if d.prop == -4 {
            if pass >= 3 && pass == keep_pass(es, d.name) { style_keep(es, st, d.name, d.v.s, d.v.source); }
            else if pass == 1 && math_property(d.name) { style_math(es, st, d.name, d.v.s); }
            continue;
        }
        if d.prop == -3 {
            if !substitution_pass(es, d.name, pass) { continue; }
            // substitute var() and parse now
            es.sub_node = if es.cur_host >= 0 { es.cur_host as i64 } else { es.styles[st].node as i64 };
            es.fn_scope = if es.cur_root >= 0 { es.cur_root as i64 } else { node_root(es, es.styles[st].node) };
            var text = css_subst_decl(es, d, es.styles[st].vars);
            if text >= 0 && d.base >= 0 { text = css_resolve_urls(es, text, d.base); }
            let m = es.decls.len;
            if text >= 0 {
                let ts = es.strs[text];
                css_decl(es, d.name, ts.start, ts.start + ts.len, imp);
                if d.base >= 0 { css_image_sources(es, m, ts.start, d.base); }
            }
            if es.decls.len == m {
                // invalid now that it is known: as if unset
                let u0 = es.strs[W_UNSET].start;
                css_decl(es, d.name, u0, u0 + 5, imp);
            }
            for j in m..es.decls.len {
                let e = es.decls[j];
                if e.prop >= 0 && style_pass(e.prop) == pass { style_longhand(es, st, d0, e); }
                if e.prop == -4 && pass >= 3 && pass == keep_pass(es, e.name) { style_keep(es, st, e.name, e.v.s, e.v.source); }
                if e.prop == -4 && pass == 1 && math_property(e.name) { style_math(es, st, e.name, e.v.s); }
            }
            es.decls.resize(m);
            continue;
        }
        if style_pass(d.prop) == pass { style_longhand(es, st, d0, d); }
    }
}
// Lengths in units of the font need all that decides about it.
fn keep_pass(es: const Es&, name: i64) -> i64 { return if dict_or(es.keep_bits, name, 0) == KEEP_FONT_FEATURE { 3 } else { 4 }; }
// Keep a declaration that layout doesn't use, beside the custom properties.
fn style_keep(es: Es&, st: i64, name: i64, text: i64, source: i64 = -1) {
    // Layout reads the picture of a float's shape.
    if text >= 0 && str_eq_ascii(es, name, "shape-outside") { css_want(es, text, source); }
    es.cvars.push(CssVar { name: name as i32, val: text as i32, next: es.styles[st].vars, lev: es.cur_key, scope: es.cur_root });
    es.styles[st].vars = (es.cvars.len - 1) as i32;
    es.styles[st].has_own_kept = true;
    es.styles[st].kept_mask = es.styles[st].kept_mask | ((1 as u64) << ((name & 63) as u64));
    let hit = es.keep_bits.get(name);
    if hit {
        let bits: i64 = hit;
        if bits == KEEP_FONT_FEATURE {
            if text >= 0 && (name != W_FONT_PROP || es.styles[st].feat_owner >= 0 || font_says_more(es, text)) {
                es.styles[st].feat_owner = st as i32;
            }
            return;
        }
        if bits == 7 {
            if text >= 0 && !str_eq_ascii(es, text, "none") { es.has_emphasis = true; }
            return;
        }
        if bits == 9 {
            if text >= 0 && !str_eq_ascii(es, text, "none") { es.has_scroll_snap = true; }
            return;
        }
        if bits == 24 {
            if text >= 0 && !str_eq_ascii(es, text, "none") { es.has_scroll_start = true; }
            return;
        }
        if bits == 23 { es.has_interactivity = true; return; }
        if bits == 22 {
            if text >= 0 && !str_eq_ascii(es, text, "none") { es.any_parts = true; }
            return;
        }
        if bits == 10 {
            es.styles[st].has_intrinsic = true;
            return;
        }
        if bits == 6 {
            let align = if text >= 0 && str_eq_ascii(es, text, "text-top") { W_TEXT_TOP }
                else if text >= 0 && str_eq_ascii(es, text, "text-bottom") { W_TEXT_BOTTOM } else { -1 };
            if align < 0 && es.styles[st].extra < 0 { return; }
            let ext = st_ext_at(es, st);
            es.style_ext[ext].alignment = align as i32;
            return;
        }
        if bits == 12 {
            if text >= 0 && !str_eq_ascii(es, text, "auto") { es.styles[st].cols = true; }
            return;
        }
        if bits == KEEP_CLONE {
            if text >= 0 && !str_eq_ascii(es, text, "slice") { es.has_deco_clone = true; }
            return;
        }
        if bits == KEEP_MOTION {
            if text >= 0 && !str_eq_ascii(es, text, "none") { es.styles[st].parts = true; }
            return;
        }
        if bits == 11 { es.has_gap_rules = true; return; }
        if bits == 5 { es.has_text_trim = true; }
        if bits == 1 { es.styles[st].parts = true; } else if bits == 2 { es.styles[st].cols = true; } else if bits == 4 { es.styles[st].deep = true; } else { es.styles[st].broken = true; }
    }
}
// The last of the declarations named in `names` (a list) that were kept for
// style st, or, if `up`, for what it inherits from: the place in es.cvars, or
// -1; and the style that has it.
fn style_kept(es: const Es&, vs: const CssVar[:], ss: const Style[:], st0: i64, names: const i64[:], up: bool, plain: bool) -> i64, i64 {
    // Pass zero appends all custom properties, then pass four appends
    // ordinary declarations on top. Once we reach that boundary a query
    // for ordinary names can move straight to the parent style.
    var custom = false;
    var want: u64 = 0;
    for x in names {
        if x >= 0 {
            if str_starts_ascii(es, x, "--") { custom = true; break; }
            want = want | ((1 as u64) << ((x & 63) as u64));
        }
    }
    if !custom {
        if (ss[st0].kept_mask & want) == 0 { return -1, -1; }
        if !up && !ss[st0].has_own_kept { return -1, -1; }
    }
    var st = st0;
    while st >= 0 {
        let parent = ss[st].parent;
        if !custom {
            if (ss[st].kept_mask & want) == 0 { break; }
            if !ss[st].has_own_kept {
                if !up { break; }
                st = parent;
                continue;
            }
        }
        var stop: i64 = -1;
        if parent >= 0 { stop = ss[parent].vars; }
        var v = ss[st].vars;
        if plain && st == st0 && ss[st].plain_vars != -2 { v = ss[st].plain_vars; }
        while v >= 0 && v != stop {
            if !custom && vs[v].name >= 0 && str_starts_ascii(es, vs[v].name, "--") { break; }
            var reverted = false;
            for x in names {
                if vs[v].name != x { continue; }
                let w = css_var_back(es, vs, v, stop, names);
                if w >= 0 { return w, st; }
                reverted = true;
                break;
            }
            if reverted { break; }
            v = vs[v].next;
        }
        if !up { break; }
        st = parent;
    }
    return -1, -1;
}
// Where the property at v of es.cvars says to look for its value when that is
// a keyword to revert it: itself if not, or -1 if nowhere.
fn css_var_back(es: const Es&, vs: const CssVar[:], v0: i64, stop: i64, names: const i64[:]) -> i64 {
    var v = v0;
    loop {
        let c = vs[v];
        if c.val < 0 { return v; }
        var sp = es.strs[c.val].start;
        let end = sp + es.strs[c.val].len;
        while sp < end && is_css_space(es.units[sp] as i64) { sp += 1; }
        if sp >= end || (es.units[sp] as i64 != 'r' && es.units[sp] as i64 != 'R') { return v; }
        let kind = css_revert_word(es, sp, end);
        if kind == 0 { return v; }
        var w = c.next;
        while w >= 0 && w != stop {
            let d = vs[w];
            var same = false;
            for x in names { if x == d.name { same = true; } }
            if same {
                if kind == 3 { break; }
                if kind == 2 && d.lev / 0x200000000000 < c.lev / 0x200000000000 { break; }
                if kind == 1 && (d.lev + 0x400000000000000) / 0x800000000000000 < (c.lev + 0x400000000000000) / 0x800000000000000 { break; }
            }
            w = d.next;
        }
        if w < 0 || w == stop { return -1; }
        v = w;
    }
}
// 1: revert, 2: revert-layer, 3: revert-rule; 0: something else.
fn css_revert_word(es: const Es&, lo: i64, hi0: i64) -> i64 {
    var hi = hi0;
    while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
    let t: const u8[:] = "revert-layer";
    let u: const u8[:] = "revert-rule";
    let n = hi - lo;
    if n != 6 && n != 11 && n != 12 { return 0; }
    for i in n {
        var c = es.units[lo + i] as i64;
        if c >= 'A' && c <= 'Z' { c += 32; }
        if n == 11 { if c != u[i] as i64 { return 0; } }
        else if c != t[i] as i64 { return 0; }
    }
    if n == 6 { return 1; }
    if n == 12 { return 2; }
    return 3;
}
fn css_var_value(es: const Es&, head: i64, name: i64) -> i64 {
    let v = css_var_at(es, head, name);
    if v < 0 { return -1; }
    return es.cvars[v].val;
}
// The place of a custom property in es.cvars, or -1.
fn css_var_at(es: const Es&, head: i64, name: i64) -> i64 {
    var v = head;
    var reg: i64 = -1;
    var own = false; // not inherited
    if es.regs.len > 0 { reg = dict_or(es.reg_at, name, -1); if reg >= 0 { own = !es.regs[reg].inherits; } }
    while v >= 0 {
        if v == es.root_vars {
            let slot = dict_or(es.root_var_at, name, -1);
            if slot >= 0 { return slot; }
            break;
        }
        let x = es.cvars[v].name;
        if x == name { return v; }
        if own && x == -2 { break; }
        v = es.cvars[v].next;
    }
    if reg >= 0 { return es.regs[reg].slot; }
    return -1;
}
// Is es.units[at] inside something that is a URL?
fn in_url(es: const Es&, lo: i64, at: i64) -> bool {
    var kinds: i64[32] = [0; 32];
    var depth: i64 = 0;
    var i = lo;
    while i < at {
        let c = es.units[i] as i64;
        if c == '"' || c == '\'' {
            i += 1;
            while i < at && es.units[i] as i64 != c { if es.units[i] as i64 == '\\' { i += 1; } i += 1; }
        }
        else if c == '(' {
            var k = i;
            while k > lo && is_css_ident(es.units[k - 1] as i64) { k -= 1; }
            var u: i64 = 0;
            let n = i - k;
            if n >= 3 {
                let e = ascii_lower(es.units[i - 1] as i64);
                let d = ascii_lower(es.units[i - 2] as i64);
                let b = ascii_lower(es.units[i - 3] as i64);
                if b == 'u' && d == 'r' && e == 'l' { u = 1; }
                if b == 's' && d == 'r' && e == 'c' { u = 1; }
                if n >= 5 && d == 'g' && e == 'e' && ascii_lower(es.units[k] as i64) == 'i' { u = 1; }
                if n >= 9 && d == 'e' && e == 't' && b == 's' { u = 1; }
            }
            if depth < 32 { kinds[depth] = u; }
            depth += 1;
        }
        else if c == ')' && depth > 0 { depth -= 1; }
        i += 1;
    }
    for j in min(depth, 32) { if kinds[j] == 1 { return true; } }
    return false;
}
// The text attr(lo..hi) stands for, without what it falls back on; -1 for none.
// A part of an element has the attributes of that element.
fn attrs_of(es: const Es&, n: i64) -> i64 { return if es.nodes[n].ns <= NS_PICKER && es.nodes[n].ns >= NS_COLUMN { es.nodes[n].parent as i64 } else { n }; }
recursive fn css_attr(es: Es&, text: i64, vars: i64, known: bool, falls: bool) -> i64 {
    es.node_dependent = true;
    if es.sub_node < 0 || es.sub_deep > 24 { return -1; }
    var src = text;
    let s0 = es.strs[src];
    if var_next(es, s0.start, s0.start + s0.len) >= 0 {
        es.sub_deep += 1;
        src = css_subst(es, src, vars, known);
        es.sub_deep -= 1;
        if src < 0 { return -1; }
    }
    let s = es.strs[src];
    let end = s.start + s.len;
    var sp = SelP { pos: s.start, end: end };
    sp_ws(es, sp);
    let name = sp_ident(es, sp, es.nodes[es.sub_node].ns == 0);
    if name < 0 { return -1; }
    let gap = sp.pos;
    sp_ws(es, sp);
    // An attribute value can name another attribute, including the
    // original one. Only the outer reference may use its fallback. A
    // different custom property's raw value is a separate substitution.
    let key = (es.dep_stack.len << 32) | name;
    for active, i in es.attr_chain {
        if active == key { es.attr_cycle = i; return -1; }
    }
    let a = attr_get_ns0(es, attrs_of(es, es.sub_node), name);
    // what kind of thing it is
    var kind: i64 = 0;   // 0 a string, 1 a number, 2 one with a unit, 3 of some syntax
    var rest = sp.pos;
    if sp.pos < end {
        if sp.pos == gap && es.units[sp.pos] as i64 != '%' { return -1; }
        if es.units[sp.pos] as i64 == '%' { kind = 2; if css_skip(es, sp.pos + 1, end) < end { return -1; } }
        else {
            let w = sp_ident(es, sp, true);
            if w < 0 { return -1; }
            if sp.pos < end && es.units[sp.pos] as i64 == '(' {
                if !str_eq_ascii(es, w, "type") { return -1; }
                kind = 3;
                rest = sp.pos + 1;
                let close = css_scan(es, rest, end, ')', -1, -1);
                if css_skip(es, close + 1, end) < end { return -1; }
            } else {
                if css_skip(es, sp.pos, end) < end { return -1; }
                if str_eq_ascii(es, w, "raw-string") { kind = 0; }
                else if str_eq_ascii(es, w, "number") { kind = 1; }
                else {
                    let t = es.strs[w];
                    if css_unit(es, t.start, t.start + t.len) < 0 && !str_eq_ascii(es, w, "hz") && !str_eq_ascii(es, w, "khz") { return -1; }
                    kind = 2;
                }
            }
        }
        if a < 0 { return -1; }
    }
    if a < 0 && falls { return -1; }
    if kind == 0 {
        let u0 = es.units.len;
        es.units.push('"' as u16);
        if a >= 0 {
            let x = es.strs[a];
            for i in x.len {
                let c = es.units[x.start + i];
                if c as i64 == '"' || c as i64 == '\\' { es.units.push('\\' as u16); es.units.push(c); }
                else if c as i64 == 10 { units_ascii(es, "\\a "); }
                else { es.units.push(c); }
            }
        }
        es.units.push('"' as u16);
        return str_from_tail(es, u0);
    }
    var val = a;
    if kind == 3 {
        let x = es.strs[a];
        if var_next(es, x.start, x.start + x.len) >= 0 {
            es.sub_deep += 1;
            let at = es.attr_chain.len;
            es.attr_chain.push(key);
            val = css_subst(es, a, vars, known);
            es.attr_chain.resize(at);
            es.sub_deep -= 1;
            if es.attr_cycle == at { es.attr_cycle = -1; return -1; }
            if val < 0 { return -1; }
        }
    }
    return css_attr_as(es, val, kind, rest, end);
}
// The value of an attribute as a number, dimension or of a syntax.
fn css_attr_as(es: Es&, val: i64, kind: i64, lo: i64, hi: i64) -> i64 {
    let x = es.strs[val];
    if kind == 3 {
        let close = css_scan(es, lo, hi, ')', -1, -1);
        let from = css_skip(es, lo, close);
        if from + 1 == css_tail(es, from, close) && es.units[from] as i64 == '*' { return val; }
        let pick = syntax_take(es, from, close, x.start, x.start + x.len);
        if pick >= 0 && css_has_random(es, pick) {
            let base_p = if es.rand_prop >= 0 { es.rand_prop } else { atom(es, "all") };
            let ep = css_prefix_ascii(es, "early-", base_p);
            let canon, ok = css_random_canon(es, pick, ep, es.rand_early_idx);
            return if ok { canon } else { -1 };
        }
        return pick;
    }
    let mark = es.vt.len;
    css_tokens(es, x.start, x.start + x.len);
    let one = es.vt.len == mark + 1 && es.vt[mark].t == VT_NUM;
    es.vt.resize(mark);
    if !one { return -1; }
    let u0 = es.units.len;
    units_add(es, val);
    if kind == 2 { for i in lo..hi { let c = es.units[i]; if !is_css_space(c as i64) { es.units.push(c); } } }
    let r = str_from_tail(es, u0);
    return str_trim(es, r, true, true);
}
fn css_tail(es: const Es&, lo: i64, hi: i64) -> i64 {
    var i = hi;
    while i > lo && is_css_space(es.units[i - 1] as i64) { i -= 1; }
    return i;
}
// Is a token one of a type a syntax names?
fn syntax_one(es: Es&, t: VTok, lo: i64, hi: i64) -> bool {
    var b: u8[>..] = [];
    for i in lo..hi { b.push(ascii_lower(es.units[i] as i64) as! u8); }
    let w = b[..];
    let math = t.t == VT_FUNC && css_is_math(es, t.s);
    if w == "number" { return t.t == VT_NUM || math; }
    if w == "integer" { return (t.t == VT_NUM && floor(t.a) == t.a) || math; }
    if w == "percentage" { return (t.t == VT_DIM && t.s == U_PCT) || math; }
    if w == "length" || w == "length-percentage" {
        if t.t == VT_NUM { return t.a == 0.0; }
        if math {
            let dim = cq_dimension(es, t);
            return dim == CQ_LENGTH || w == "length-percentage" && (dim == CQ_PERCENT || dim < 0);
        }
        if t.t != VT_DIM { return false; }
        if t.s == U_PCT { return w == "length-percentage"; }
        return !css_angle(t.s) && t.s != U_S && t.s != U_MS;
    }
    if w == "angle" { return (t.t == VT_DIM && css_angle(t.s)) || math; }
    if w == "time" { return (t.t == VT_DIM && (t.s == U_S || t.s == U_MS)) || math; }
    if w == "string" { return t.t == VT_STR; }
    if w == "custom-ident" { return t.t == VT_IDENT && t.s != W_INHERIT && t.s != W_INITIAL && t.s != W_UNSET && !css_reverts(t.s) && !str_eq_ascii(es, t.s, "default"); }
    if w == "color" { let c = col_token(es, t); return c.ok; }
    if w == "image" || w == "transform-function" || w == "transform-list" { return t.t == VT_FUNC; }
    return false;
}
// What of x0..x1 matches the syntax in es.units[lo..hi]: its text, or -1.
fn syntax_take(es: Es&, lo: i64, hi: i64, x0: i64, x1: i64) -> i64 {
    var i = css_skip(es, lo, hi);
    var ok = true;
    var hit = false;
    let mark = es.vt.len;
    css_tokens(es, x0, x1);
    let n = es.vt.len - mark;
    while i < hi && ok {
        var e = i;
        var type_ = false;
        var a = i; var b = i;
        if es.units[i] as i64 == '<' {
            type_ = true;
            a = i + 1;
            while e < hi && es.units[e] as i64 != '>' { e += 1; }
            if e >= hi { ok = false; break; }
            b = e;
            e += 1;
        } else {
            while e < hi && is_css_ident(es.units[e] as i64) { e += 1; }
            b = e;
            if e == i { ok = false; break; }
        }
        var many: i64 = 0;
        if e < hi && (es.units[e] as i64 == '+' || es.units[e] as i64 == '#') { many = es.units[e] as i64; e += 1; }
        if type_ {
            // only those there are
            if !syntax_known(es, a, b) { ok = false; break; }
        }
        if !hit && n > 0 && (many != 0 || n == 1) {
            var all = true;
            for j in n {
                let t = es.vt[mark + j];
                if many == '#' && j % 2 == 1 { if t.t != VT_CHAR || t.s != ',' { all = false; } continue; }
                if type_ { if !syntax_one(es, t, a, b) { all = false; } }
                else { if t.t != VT_IDENT || !same_units(es, t.s, a, b) { all = false; } }
                if !all { break; }
            }
            if many == '#' && n % 2 == 0 { all = false; }
            hit = all;
        }
        e = css_skip(es, e, hi);
        if e < hi { if es.units[e] as i64 != '|' { ok = false; break; } e = css_skip(es, e + 1, hi); if e >= hi { ok = false; } }
        i = e;
    }
    var r: i64 = -1;
    if ok && hit {
        let u0 = es.units.len;
        if n == 1 && es.vt[mark].t == VT_DIM { for k in x0..x1 { let c = ascii_lower(es.units[k] as i64); es.units.push(c as! u16); } }
        else { for k in x0..x1 { let c = es.units[k]; es.units.push(c); } }
        r = str_trim(es, str_from_tail(es, u0), true, true);
    }
    es.vt.resize(mark);
    return r;
}
fn syntax_known(es: const Es&, lo: i64, hi: i64) -> bool {
    let t: const u8[:] = " number integer percentage length length-percentage angle time resolution string custom-ident color image transform-function transform-list ";
    let n = hi - lo;
    var i: i64 = 0;
    while i + n + 1 < t.len {
        if t[i] == ' ' && t[i + n + 1] == ' ' {
            var same = true;
            for k in n { if ascii_lower(es.units[lo + k] as i64) != t[i + 1 + k] as i64 { same = false; break; } }
            if same { return true; }
        }
        i += 1;
    }
    return false;
}
fn same_units(es: const Es&, s: i64, lo: i64, hi: i64) -> bool {
    let x = es.strs[s];
    if x.len != hi - lo { return false; }
    for i in x.len { if ascii_lower(es.units[x.start + i] as i64) != ascii_lower(es.units[lo + i] as i64) { return false; } }
    return true;
}
// Walk the branch delimiters without substituting unselected values.
// Looking up a variable in a skipped condition or value can itself
// create a cycle. Keep trailing spaces in custom property results.
recursive fn css_if(es: Es&, lo: i64, hi: i64, vars: i64, known: bool) -> i64 {
    var p = css_skip(es, lo, hi);
    var result: i64 = -1;
    let ctx = CssCond { inline_if: true, st: es.reg_st, vars: vars, known: known };
    while p < hi {
        let colon = css_scan(es, p, hi, ':', ';', -1);
        if colon == p || colon >= hi || es.units[colon] as i64 != ':' { return -1; }
        if css_scan(es, p, colon, '!', -1, -1) < colon { return -1; }
        let end = css_scan(es, colon + 1, hi, ';', '!', -1);
        if end < hi && es.units[end] as i64 == '!' { return -1; }
        if result < 0 {
            var cond = SelP { pos: p, end: colon };
            // A substitution at the start can supply the condition itself.
            if var_next(es, p, colon) == p {
                let v = css_subst(es, css_text(es, p, colon), vars, known);
                if v < 0 { return -1; }
                let s = es.strs[v];
                cond = SelP { pos: css_skip(es, s.start, s.start + s.len), end: s.start + s.len };
            }
            let start = cond.pos;
            let name = sp_ident(es, cond, true);
            sp_ws(es, cond);
            var ok: i64 = 1;
            if name < 0 || !str_eq_ascii(es, name, "else") || cond.pos < cond.end {
                cond.pos = start;
                ok = css_condition(es, cond, ctx);
                if es.attr_cycle >= 0 { return -1; }
                if ok < 0 { ok = 0; }
            }
            if ok == 1 {
                let text = css_text(es, css_skip(es, colon + 1, end), end);
                result = css_subst(es, text, vars, known);
                if result < 0 { return -1; }
            }
        }
        p = css_skip(es, min(end + 1, hi), hi);
    }
    return result;
}
fn push_hex_escape(es: Es&, ch: i64) {
    let hex: const u8[:] = "0123456789abcdef";
    es.units.push('\\' as u16);
    var buf: u8[6] = [0; 6];
    var n: i64 = 0;
    var v = ch;
    loop {
        buf[n] = hex[v & 15];
        n += 1;
        v = v >> 4;
        if v == 0 || n >= 6 { break; }
    }
    var i = n - 1;
    while i >= 0 { es.units.push(buf[i] as u16); i -= 1; }
    es.units.push(' ' as u16);
}
recursive fn css_ident_fn(es: Es&, open: i64, close: i64, vars: i64, known: bool) -> i64 {
    if es.sub_deep > 48 { return -1; }
    var lo = open;
    var hi = close;
    if var_next(es, open, close) >= 0 {
        es.sub_deep += 1;
        let sub = css_subst(es, css_text(es, open, close), vars, known);
        es.sub_deep -= 1;
        if sub < 0 { return -1; }
        lo = es.strs[sub].start;
        hi = lo + es.strs[sub].len;
    }
    var sp = SelP { pos: lo, end: hi };
    var raw: u16[>..] = [];
    var count: i64 = 0;
    loop {
        sp_ws(es, sp);
        if sp.pos >= sp.end { break; }
        let c = sp_unit(es, sp, 0);
        let c1 = sp_unit(es, sp, 1);
        let c2 = sp_unit(es, sp, 2);
        if c == '"' || c == '\'' {
            let s = sp_string(es, sp);
            let xs = es.strs[s];
            for k in xs.len { raw.push(es.units[xs.start + k]); }
            count += 1;
            continue;
        }
        let numeric = is_digit_unit(c) || (c == '.' && is_digit_unit(c1)) || ((c == '-' || c == '+') && (is_digit_unit(c1) || (c1 == '.' && is_digit_unit(c2))));
        if numeric {
            let st0 = sp.pos;
            sp.pos += 1;
            while is_digit_unit(sp_unit(es, sp, 0)) || (sp_unit(es, sp, 0) == '.' && is_digit_unit(sp_unit(es, sp, 1))) { sp.pos += 1; }
            let e = sp_unit(es, sp, 0);
            if (e == 'e' || e == 'E') && (is_digit_unit(sp_unit(es, sp, 1)) || ((sp_unit(es, sp, 1) == '-' || sp_unit(es, sp, 1) == '+') && is_digit_unit(sp_unit(es, sp, 2)))) {
                sp.pos += 2;
                while is_digit_unit(sp_unit(es, sp, 0)) { sp.pos += 1; }
            }
            if sp_unit(es, sp, 0) == '%' || is_css_ident(sp_unit(es, sp, 0)) { return -1; }
            let v = units_to_num(es.units[st0..sp.pos]);
            if v - v != 0.0 || floor(v) != v { return -1; }
            num_to_units(raw, v, es.buf);
            count += 1;
            continue;
        }
        if is_css_ident_start(c) || (c == '-' && (is_css_ident_start(c1) || c1 == '-')) {
            let st0 = sp.pos;
            let id = sp_ident(es, sp, false);
            if id < 0 { return -1; }
            if sp_unit(es, sp, 0) == '(' {
                let fn_lo = sp.pos + 1;
                let fn_end = css_scan(es, fn_lo, sp.end, ')', -1, -1);
                if fn_end >= sp.end { return -1; }
                let mark = es.vt.len;
                css_tokens(es, st0, fn_end + 1);
                if es.vt.len != mark + 1 || es.vt[mark].t != VT_FUNC || !css_is_math(es, es.vt[mark].s) {
                    es.vt.resize(mark);
                    return -1;
                }
                let t = es.vt[mark];
                let dim = cq_dimension(es, t);
                if dim != CQ_NUMBER { es.vt.resize(mark); return -1; }
                var fs = 16.0;
                es.cx_st = es.reg_st;
                es.cx_lh = es.reg_st;
                es.cx_zoom = 1.0;
                if es.reg_st >= 0 { es.cx_node = es.styles[es.reg_st].node; fs = s_fs(es, es.reg_st) / st_zoom(es, es.reg_st); }
                let val = css_calc_tok(es, t, fs, 0.0);
                es.vt.resize(mark);
                if val - val != 0.0 { return -1; }
                let iv = floor(val + 0.5);
                num_to_units(raw, iv, es.buf);
                sp.pos = fn_end + 1;
                count += 1;
                continue;
            }
            let xs = es.strs[id];
            for k in xs.len { raw.push(es.units[xs.start + k]); }
            count += 1;
            continue;
        }
        return -1;
    }
    if count == 0 || raw.len == 0 { return -1; }
    let u0 = es.units.len;
    for i in raw.len {
        let ch = raw[i] as i64;
        if ch == 0 { es.units.push(0xFFFD as u16); }
        else if (ch >= 1 && ch <= 31) || ch == 127 || (i == 0 && ch >= '0' && ch <= '9') || (i == 1 && ch >= '0' && ch <= '9' && raw[0] as i64 == '-') { push_hex_escape(es, ch); }
        else if i == 0 && ch == '-' && raw.len == 1 { units_ascii(es, "\\-"); }
        else if ch >= 128 || ch == '-' || ch == '_' || (ch >= '0' && ch <= '9') || (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') { es.units.push(ch as u16); }
        else { es.units.push('\\' as u16); es.units.push(ch as u16); }
    }
    return str_from_tail(es, u0);
}
const DEP_VAR: u8 = 0;
const DEP_LOCAL: u8 = 1;
const DEP_FUNC: u8 = 2;
fn css_dep_mark_cycle(es: Es&, kind: u8, id: i64) -> bool {
    var k = es.dep_stack.len - 1;
    while k >= 0 {
        let d = es.dep_stack[k];
        if d.kind == kind && d.id == id {
            for j in k..es.dep_stack.len {
                let e = es.dep_stack[j];
                if e.kind == DEP_VAR { es.cvars[e.id].how = 2; }
                else if e.kind == DEP_LOCAL { es.fn_locals[e.id].state = 2; }
                else if e.kind == DEP_FUNC { es.fn_frames[e.id].cyclic = true; }
            }
            return true;
        }
        k -= 1;
    }
    return false;
}
fn css_dep_find_func(es: const Es&, func_idx: i64, def_root: i64) -> i64 {
    var k = es.dep_stack.len - 1;
    while k >= 0 {
        let d = es.dep_stack[k];
        if d.kind == DEP_FUNC {
            let f = es.fn_frames[d.id];
            if f.func_idx == func_idx && f.def_root == def_root { return d.id; }
        }
        k -= 1;
    }
    return -1;
}
fn css_func_lookup(es: const Es&, name: i64, start_root: i64) -> i64, i64 {
    var r = if start_root >= 0 { start_root } else { es.doc };
    for _ in 64 {
        let fkey = (r + 1) * 0x100000000 + name;
        let idx = dict_or(es.funcs, fkey, -1);
        if idx >= 0 { return idx, r; }
        if r == es.doc || r < 0 { break; }
        let host = nd_host(es, r);
        if host < 0 { break; }
        r = node_root(es, host);
    }
    return -1, -1;
}
fn css_fn_find_local(es: const Es&, frame_idx: i64, name: i64) -> i64, i64 {
    var f = frame_idx;
    while f >= 0 {
        let fr = es.fn_frames[f];
        var j = fr.loc0 + fr.locn - 1;
        while j >= fr.loc0 {
            if es.fn_locals[j].name == name { return f, j; }
            j -= 1;
        }
        f = fr.parent_frame;
    }
    return -1, -1;
}
recursive fn css_fn_lookup_parent_var(es: Es&, parent_frame: i64, name: i64, vars: i64, known: bool) -> i64 {
    let fidx, lidx = css_fn_find_local(es, parent_frame, name);
    if lidx >= 0 {
        if es.fn_locals[lidx].state < 3 { css_fn_resolve_local(es, fidx, lidx, vars, known); }
        if es.fn_locals[lidx].state != 3 { return -1; }
        es.sub_units |= es.fn_locals[lidx].unit_deps;
        if es.fn_locals[lidx].taint { es.sub_taint = true; }
        if es.fn_locals[lidx].image_taint { es.sub_image = true; }
        return es.fn_locals[lidx].val;
    }
    let slot = css_var_at(es, vars, name);
    if slot < 0 { return -1; }
    if !known && es.cvars[slot].how < 3 { css_var_resolve(es, slot, vars); }
    css_unit_deps(es, slot);
    if es.cvars[slot].taint { es.sub_taint = true; }
    if es.cvars[slot].image_taint { es.sub_image = true; }
    if es.cvars[slot].how == 0 || es.cvars[slot].how == 3 { return es.cvars[slot].val; }
    return -1;
}
recursive fn css_fn_resolve_local(es: Es&, fidx: i64, lidx: i64, vars: i64, known: bool) {
    if es.fn_locals[lidx].state == 3 { return; }
    if es.fn_locals[lidx].state != 0 {
        css_dep_mark_cycle(es, DEP_LOCAL, lidx);
        return;
    }
    es.fn_locals[lidx].state = 1;
    es.dep_stack.push(CssDep { kind: DEP_LOCAL, id: lidx });
    let saved_frame = es.fn_frame;
    let saved_scope = es.fn_scope;
    let saved_taint = es.sub_taint;
    let saved_image = es.sub_image;
    let saved_units = es.sub_units;
    es.fn_frame = fidx;
    es.fn_scope = es.fn_frames[fidx].def_root;
    es.sub_taint = false;
    es.sub_image = false;
    es.sub_units = 0;
    let raw = es.fn_locals[lidx].raw;
    var val = raw;
    if val >= 0 {
        let s = es.strs[val];
        if var_next(es, s.start, s.start + s.len) >= 0 { val = css_subst(es, val, vars, known); }
    }
    es.dep_stack.resize(es.dep_stack.len - 1);
    let my_taint = es.sub_taint;
    let my_image = es.sub_image;
    let my_units = es.sub_units;
    if es.fn_locals[lidx].state == 2 {
        val = -1;
    } else if val >= 0 {
        let w = intern(es, str_trim(es, val, true, true));
        if w == W_INITIAL { val = es.fn_locals[lidx].init_val; }
        else if w == W_UNSET || css_reverts(w) { val = -1; }
        else if w == W_INHERIT { val = css_fn_lookup_parent_var(es, es.fn_frames[fidx].parent_frame, es.fn_locals[lidx].name, vars, known); }
        else if es.fn_locals[lidx].syntax >= 0 {
            val = css_fn_type_eval(es, fidx, es.fn_locals[lidx].name, val, es.fn_locals[lidx].syntax);
        }
    }
    es.fn_locals[lidx].taint = my_taint || es.sub_taint;
    es.fn_locals[lidx].image_taint = my_image || es.sub_image;
    es.fn_locals[lidx].unit_deps = my_units | es.sub_units;
    es.fn_locals[lidx].val = val;
    es.fn_locals[lidx].state = 3;
    es.fn_frame = saved_frame;
    es.fn_scope = saved_scope;
    es.sub_taint = saved_taint;
    es.sub_image = saved_image;
    es.sub_units = saved_units;
}
recursive fn css_fn_collect_body(es: Es&, fidx: i64, lo: i64, hi: i64, vars: i64, known: bool, res_raw: i64&) {
    var p = lo;
    loop {
        p = css_skip(es, p, hi);
        if p >= hi { break; }
        let c = es.units[p] as i64;
        if c == ';' || c == '}' { p += 1; continue; }
        if c == '@' {
            var sp = SelP { pos: p + 1, end: hi };
            let name = sp_ident(es, sp, true);
            let b = css_scan(es, sp.pos, hi, '{', ';', -1);
            if b >= hi || es.units[b] as i64 == ';' { p = b + 1; continue; }
            let e = css_scan(es, b + 1, hi, '}', -1, -1);
            if name >= 0 {
                let q = css_skip(es, sp.pos, b);
                var ok = false;
                if str_eq_ascii(es, name, "supports") {
                    ok = css_supports(es, q, b);
                } else if str_eq_ascii(es, name, "media") {
                    let saved_mq = es.mq_node;
                    es.mq_node = -1;
                    ok = css_media_list(es, q, b);
                    es.mq_node = saved_mq;
                } else if str_eq_ascii(es, name, "container") {
                    es.cq_used = true;
                    es.node_dependent = true;
                    let saved_frame = es.fn_frame;
                    es.fn_frame = -1;
                    var cp = q;
                    while cp < b {
                        let comma = css_scan(es, cp, b, ',', -1, -1);
                        let c0 = css_skip(es, cp, comma);
                        if c0 < comma && cq_one(es, es.sub_node, c0, comma, false, false) { ok = true; break; }
                        cp = comma + 1;
                    }
                    es.fn_frame = saved_frame;
                }
                if ok { css_fn_collect_body(es, fidx, b + 1, e, vars, known, res_raw); }
            }
            p = e + 1;
            continue;
        }
        let semi = css_scan(es, p, hi, ';', '{', -1);
        if semi < hi && es.units[semi] as i64 == '{' {
            let e = css_scan(es, semi + 1, hi, '}', -1, -1);
            p = e + 1;
            continue;
        }
        let colon = css_scan(es, p, semi, ':', -1, -1);
        if colon < semi {
            var nsp = SelP { pos: p, end: colon };
            sp_ws(es, nsp);
            let dname = sp_ident(es, nsp, false);
            sp_ws(es, nsp);
            if dname >= 0 && nsp.pos == colon {
                let v0 = css_skip(es, colon + 1, semi);
                var v1 = semi;
                while v1 > v0 && is_css_space(es.units[v1 - 1] as i64) { v1 -= 1; }
                let bang = css_scan(es, v0, v1, '!', -1, -1);
                if bang >= v1 && css_value_sound(es, v0, v1) {
                    let is_res = str_eq_ascii(es, str_lower_ascii(es, dname), "result");
                    let is_cp = str_starts_ascii(es, dname, "--") && es.strs[dname].len > 2;
                    if is_res {
                        res_raw = if v0 < v1 { css_text(es, v0, v1) } else { css_ascii(es, "") };
                    } else if is_cp {
                        let key = intern(es, dname);
                        let raw_val = if v0 < v1 { css_text(es, v0, v1) } else { css_ascii(es, "") };
                        let fr = es.fn_frames[fidx];
                        var found: i64 = -1;
                        for j in fr.loc0..(fr.loc0 + fr.locn) {
                            if es.fn_locals[j].name == key { found = j; break; }
                        }
                        if found >= 0 {
                            es.fn_locals[found].raw = raw_val;
                            es.fn_locals[found].has_local = true;
                            es.fn_locals[found].state = 0;
                        } else {
                            es.fn_locals.push(CssFnLocal { name: key, raw: raw_val, val: -1, syntax: -1, init_val: -1, state: 0, is_param: false, has_local: true });
                            es.fn_frames[fidx].locn += 1;
                        }
                    }
                }
            }
        }
        p = semi + 1;
    }
}
recursive fn css_dashed_fn(es: Es&, fn_name: i64, open: i64, close: i64, vars: i64, known: bool) -> i64 {
    let fn_idx, def_root = css_func_lookup(es, fn_name, es.fn_scope);
    if fn_idx < 0 || es.fn_frames.len >= 32 { return -1; }
    let fn_def = es.css_funcs[fn_idx];
    // Split arguments by top-level commas and unwrap single { ... } wrappers.
    var arg_raws: i64[32] = [-1; 32];
    var arg_empty: bool[32] = [false; 32];
    var argc: i64 = 0;
    let first_non_ws = css_skip(es, open, close);
    if first_non_ws < close {
        var ap = open;
        loop {
            if argc >= 32 { return -1; }
            let comma = css_scan(es, ap, close, ',', -1, -1);
            var a0 = css_skip(es, ap, comma);
            var a1 = comma;
            while a1 > a0 && is_css_space(es.units[a1 - 1] as i64) { a1 -= 1; }
            var braced = false;
            if a1 - a0 >= 2 && es.units[a0] as i64 == '{' && css_scan(es, a0 + 1, a1, '}', -1, -1) == a1 - 1 {
                a0 += 1;
                a1 -= 1;
                braced = true;
            }
            if !braced && a0 >= a1 {
                arg_raws[argc] = -1;
                arg_empty[argc] = true;
            } else {
                arg_raws[argc] = if a0 < a1 { css_text(es, a0, a1) } else { css_ascii(es, "") };
                arg_empty[argc] = false;
            }
            argc += 1;
            if comma >= close { break; }
            ap = comma + 1;
        }
    }
    if argc > fn_def.pn { return -1; }
    for i in fn_def.pn {
        let pm = es.css_fparams[fn_def.p0 + i];
        if (i >= argc || arg_empty[i]) && pm.def < 0 { return -1; }
    }
    // Evaluate arguments in the caller's scope BEFORE pushing DEP_FUNC.
    var arg_vals: i64[32] = [-2; 32];
    var arg_taints: bool[32] = [false; 32];
    var arg_imgs: bool[32] = [false; 32];
    var arg_units: u8[32] = [0; 32];
    for idx in argc {
        let raw = arg_raws[idx];
        if raw < 0 { continue; }
        let st_taint = es.sub_taint;
        let st_img = es.sub_image;
        let st_units = es.sub_units;
        es.sub_taint = false;
        es.sub_image = false;
        es.sub_units = 0;
        var av = raw;
        let s = es.strs[av];
        if var_next(es, s.start, s.start + s.len) >= 0 { av = css_subst(es, av, vars, known); }
        arg_vals[idx] = av;
        arg_taints[idx] = es.sub_taint;
        arg_imgs[idx] = es.sub_image;
        arg_units[idx] = es.sub_units;
        es.sub_taint = st_taint;
        es.sub_image = st_img;
        es.sub_units = st_units;
    }
    let active_f = css_dep_find_func(es, fn_idx, def_root);
    if active_f >= 0 {
        css_dep_mark_cycle(es, DEP_FUNC, active_f);
        return -1;
    }
    let frame_idx = es.fn_frames.len;
    let loc0 = es.fn_locals.len;
    es.rand_fn_seq += 1;
    let hyp_node = 0 - es.rand_fn_seq;
    es.fn_frames.push(CssFnFrame { func_idx: fn_idx, def_root: def_root, loc0: loc0, locn: 0, parent_frame: es.fn_frame, cyclic: false, hyp_node: hyp_node });
    es.dep_stack.push(CssDep { kind: DEP_FUNC, id: frame_idx });
    let saved_frame = es.fn_frame;
    let saved_scope = es.fn_scope;
    let saved_taint = es.sub_taint;
    let saved_image = es.sub_image;
    let saved_units = es.sub_units;
    es.fn_frame = frame_idx;
    es.fn_scope = def_root;
    var call_taint = false;
    var call_image = false;
    var call_units: u8 = 0;
    // Step 1: bind parameters (resolve defaults in definition scope before body locals).
    for i in fn_def.pn {
        let pm = es.css_fparams[fn_def.p0 + i];
        let lidx = es.fn_locals.len;
        es.fn_locals.push(CssFnLocal { name: pm.name, raw: -1, val: -1, syntax: pm.syntax, init_val: -1, state: 1, is_param: true, has_local: false });
        es.fn_frames[frame_idx].locn += 1;
        var pval: i64 = -1;
        var ptaint = false;
        var pimg = false;
        var punits: u8 = 0;
        let has_arg = i < argc && !arg_empty[i];
        if has_arg && arg_vals[i] >= 0 {
            es.sub_taint = arg_taints[i];
            es.sub_image = arg_imgs[i];
            es.sub_units = arg_units[i];
            let aw = intern(es, str_trim(es, arg_vals[i], true, true));
            if aw == W_INITIAL || aw == W_UNSET || css_reverts(aw) { pval = -1; }
            else if aw == W_INHERIT { pval = css_fn_lookup_parent_var(es, saved_frame, pm.name, vars, known); }
            else { pval = css_fn_type_eval(es, frame_idx, pm.name, arg_vals[i], pm.syntax); }
            ptaint = es.sub_taint;
            pimg = es.sub_image;
            punits = es.sub_units;
        }
        if pval < 0 && pm.def >= 0 {
            es.dep_stack.push(CssDep { kind: DEP_LOCAL, id: lidx });
            es.sub_taint = false;
            es.sub_image = false;
            es.sub_units = 0;
            var dv = pm.def;
            let ds = es.strs[dv];
            if var_next(es, ds.start, ds.start + ds.len) >= 0 { dv = css_subst(es, dv, vars, known); }
            es.dep_stack.resize(es.dep_stack.len - 1);
            if es.fn_locals[lidx].state == 2 { dv = -1; }
            if dv >= 0 {
                let dw = intern(es, str_trim(es, dv, true, true));
                if dw == W_INITIAL || dw == W_UNSET || css_reverts(dw) { dv = -1; }
                else if dw == W_INHERIT { dv = css_fn_lookup_parent_var(es, saved_frame, pm.name, vars, known); }
                else { dv = css_fn_type_eval(es, frame_idx, pm.name, dv, pm.syntax); }
            }
            pval = dv;
            ptaint = es.sub_taint;
            pimg = es.sub_image;
            punits = es.sub_units;
        }
        es.fn_locals[lidx].init_val = pval;
        es.fn_locals[lidx].val = pval;
        es.fn_locals[lidx].taint = ptaint;
        es.fn_locals[lidx].image_taint = pimg;
        es.fn_locals[lidx].unit_deps = punits;
        es.fn_locals[lidx].state = 3;
        call_units |= punits;
    }
    // Step 2: collect body locals and result descriptor.
    var res_raw: i64 = -1;
    let bs = es.strs[fn_def.body];
    css_fn_collect_body(es, frame_idx, bs.start, bs.start + bs.len, vars, known, res_raw);
    // Step 3: resolve all body locals (including unused ones for cycle detection).
    let total_loc = es.fn_frames[frame_idx].locn;
    for j in loc0..(loc0 + total_loc) {
        if es.fn_locals[j].has_local && es.fn_locals[j].state == 0 {
            css_fn_resolve_local(es, frame_idx, j, vars, known);
        }
        call_units |= es.fn_locals[j].unit_deps;
    }
    // Step 4: evaluate result.
    var out: i64 = -1;
    if !es.fn_frames[frame_idx].cyclic && res_raw >= 0 {
        es.sub_taint = false;
        es.sub_image = false;
        es.sub_units = 0;
        var rv = res_raw;
        let rs = es.strs[rv];
        if var_next(es, rs.start, rs.start + rs.len) >= 0 { rv = css_subst(es, rv, vars, known); }
        if es.fn_frames[frame_idx].cyclic { rv = -1; }
        if rv >= 0 && fn_def.ret_syntax >= 0 && !str_eq_ascii(es, fn_def.ret_syntax, "*") {
            let rw = intern(es, str_trim(es, rv, true, true));
            if rw == W_INITIAL || rw == W_INHERIT || rw == W_UNSET || css_reverts(rw) { rv = -1; }
            else { rv = css_fn_type_eval(es, frame_idx, atom(es, "result"), rv, fn_def.ret_syntax); }
        }
        out = rv;
        call_taint = es.sub_taint;
        call_image = es.sub_image;
        call_units |= es.sub_units;
    }
    es.dep_stack.resize(es.dep_stack.len - 1);
    es.fn_frame = saved_frame;
    es.fn_scope = saved_scope;
    es.fn_locals.resize(loc0);
    es.fn_frames.resize(frame_idx);
    es.sub_taint = saved_taint || call_taint;
    es.sub_image = saved_image || call_image;
    es.sub_units = saved_units | call_units;
    return out;
}
// Replace var(), attr(), if(), env(), ident(), inherit() and --dashed(), whose values are known when `known`.
// Returns -1 when one has none, nor a fallback.
recursive fn css_subst(es: Es&, text: i64, vars: i64, known: bool) -> i64 {
    var cur = text;
    var from: i64 = 0;
    for round in 512 {
        let st = es.strs[cur];
        let hi = st.start + st.len;
        let at = var_next(es, st.start + from, hi);
        if at < 0 { return cur; }
        let is_dashed = es.units[at] as i64 == '-' && at + 1 < hi && es.units[at + 1] as i64 == '-';
        let is_if = !is_dashed && es.units[at + 2] as i64 == '(';
        let is_var = !is_dashed && !is_if && es.units[at + 3] as i64 == '(' && ascii_lower(es.units[at] as i64) == 'v';
        let is_env = !is_dashed && !is_if && es.units[at + 3] as i64 == '(' && ascii_lower(es.units[at] as i64) == 'e';
        let is_attr = !is_dashed && !is_if && !is_var && !is_env && es.units[at + 4] as i64 == '(';
        let is_ident = !is_dashed && !is_if && !is_var && !is_env && !is_attr && at + 5 < hi && es.units[at + 5] as i64 == '(';
        let is_random_item = !is_dashed && !is_if && !is_var && !is_env && !is_attr && !is_ident && at + 11 < hi && es.units[at + 11] as i64 == '(' && css_is(es.units[at..(at + 11)], "random-item");
        let is_inherit = !is_dashed && !is_if && !is_var && !is_env && !is_attr && !is_ident && !is_random_item;
        var open = at + 4;
        var dashed_name: i64 = -1;
        if is_dashed {
            var dsp = SelP { pos: at, end: hi };
            dashed_name = intern(es, sp_ident(es, dsp, false));
            open = dsp.pos + 1;
        }
        else if is_if { open = at + 3; }
        else if is_attr { open = at + 5; }
        else if is_ident { open = at + 6; }
        else if is_random_item { open = at + 12; }
        else if is_inherit { open = at + 8; }
        let close = css_scan(es, open, hi, ')', -1, -1);
        var sp = SelP { pos: open, end: close };
        sp_ws(es, sp);
        var name: i64 = -1;
        var val: i64 = -1;
        let inside = in_url(es, st.start, at);
        if is_random_item {
            if es.sub_deep > 48 { return -1; }
            es.sub_deep += 1;
            val = css_random_item_eval(es, open, close, vars, known);
            es.sub_deep -= 1;
            sp.pos = close;
        }
        else if is_dashed {
            if es.sub_deep > 48 { return -1; }
            es.sub_deep += 1;
            let previous = es.sub_taint;
            es.sub_taint = false;
            val = css_dashed_fn(es, dashed_name, open, close, vars, known);
            es.sub_deep -= 1;
            let tainted = es.sub_taint;
            es.sub_taint = previous || tainted;
            if tainted && (inside || (val >= 0 && css_has_url_fn(es, val))) {
                if known { return -1; }
                es.sub_image = true;
            }
            sp.pos = close;
        }
        else if is_if {
            if es.sub_deep > 48 { return -1; }
            es.sub_deep += 1;
            let previous = es.sub_taint;
            let container = es.mq_node;
            es.sub_taint = false;
            es.mq_node = -1;
            val = css_if(es, open, close, vars, known);
            es.mq_node = container;
            es.sub_deep -= 1;
            // A condition as well as a selected branch may read attr().
            let tainted = es.sub_taint;
            es.sub_taint = previous || tainted;
            if tainted && (inside || (val >= 0 && css_has_url_fn(es, val))) {
                if known { return -1; }
                es.sub_image = true;
            }
            sp.pos = close;
        }
        else if is_ident {
            val = css_ident_fn(es, open, close, vars, known);
            sp.pos = close;
        }
        else if is_attr {
            sp.pos = css_scan(es, open, close, ',', -1, -1);
            es.sub_taint = true;
            if inside {
                if known { return -1; }
                es.sub_image = true;
            }
            let args = css_text(es, open, sp.pos);
            val = css_attr(es, args, vars, known, sp.pos < close);
            if es.attr_cycle >= 0 { return -1; }
            if val >= 0 && css_has_url_fn(es, val) {
                if known { return -1; }
                es.sub_image = true;
            }
        }
        else if is_env {
            let end = css_scan(es, open, close, ',', -1, -1);
            name = sp_ident(es, sp, false);
            sp_ws(es, sp);
            if name >= 0 && sp.pos == end {
                for j in CSS_ENV_NAMES.len {
                    if str_eq_ascii(es, name, CSS_ENV_NAMES[j]) { val = css_env_value(es, j); break; }
                }
            }
            sp.pos = end;
        }
        else {
            // var() or inherit()
            let comma = css_scan(es, open, close, ',', -1, -1);
            var nsp = SelP { pos: open, end: comma };
            if var_next(es, open, comma) >= 0 {
                es.sub_deep += 1;
                let nsub = css_subst(es, css_text(es, open, comma), vars, known);
                es.sub_deep -= 1;
                if nsub >= 0 {
                    let ns0 = es.strs[nsub];
                    nsp = SelP { pos: ns0.start, end: ns0.start + ns0.len };
                } else {
                    nsp = SelP { pos: comma, end: comma };
                }
            }
            sp_ws(es, nsp);
            let nstart = nsp.pos;
            name = sp_ident(es, nsp, false);
            sp_ws(es, nsp);
            let name_ok = name >= 0 && nsp.pos == nsp.end;
            let lookup_vars = if is_inherit { es.cvup } else { vars };
            if name_ok {
                let ns = es.strs[name];
                let valid_cp = ns.len > 2 && es.units[ns.start] as i64 == '-' && es.units[ns.start + 1] as i64 == '-';
                var handled_local = false;
                if valid_cp && !is_inherit && es.fn_frame >= 0 {
                    let fidx, lidx = css_fn_find_local(es, es.fn_frame, name);
                    if lidx >= 0 {
                        handled_local = true;
                        if es.fn_locals[lidx].state < 3 { css_fn_resolve_local(es, fidx, lidx, vars, known); }
                        if es.fn_locals[lidx].state == 3 {
                            val = es.fn_locals[lidx].val;
                            es.sub_units |= es.fn_locals[lidx].unit_deps;
                            if es.fn_locals[lidx].taint {
                                es.sub_taint = true;
                                if inside || es.fn_locals[lidx].image_taint {
                                    if known { return -1; }
                                    es.sub_image = true;
                                }
                            }
                        }
                    }
                }
                if !handled_local {
                    let v = if valid_cp { css_var_at(es, lookup_vars, name) } else { -1 };
                    if v >= 0 {
                        if !is_inherit && !known && es.cvars[v].how < 3 { css_var_resolve(es, v, vars); }
                        if !is_inherit { css_unit_deps(es, v); }
                        if es.cvars[v].how == 0 || es.cvars[v].how == 3 { val = es.cvars[v].val; }
                        if es.cvars[v].taint {
                            es.sub_taint = true;
                            // A custom property preserves tokens for serialization.
                            // Enforce URL restrictions when it supplies a declaration.
                            if inside || es.cvars[v].image_taint {
                                if known { return -1; }
                                es.sub_image = true;
                            }
                        }
                    }
                }
                sp.pos = comma;
            } else {
                // `--` or substituted non-custom ident uses fallback if present.
                if name < 0 && !(nstart + 2 <= nsp.end && es.units[nstart] as i64 == '-' && es.units[nstart + 1] as i64 == '-') { sp.pos = close; }
                else { sp.pos = comma; }
            }
        }
        // strings may have moved nothing: text positions are fixed
        let u0 = es.units.len;
        for k in st.start..at { es.units.push(es.units[k]); }
        // tokens must not run together
        if at > st.start && is_css_ident(es.units[at - 1] as i64) { units_ascii(es, "/**/"); }
        let n0 = es.units.len - u0;
        if val >= 0 { units_add(es, val); from = es.units.len - u0; }
        else if sp.pos < close && es.units[sp.pos] as i64 == ',' { for k in css_skip(es, sp.pos + 1, close)..close { es.units.push(es.units[k]); } from = n0; }
        else { es.units.resize(u0); return -1; }
        if close + 1 < hi {
            let c = es.units[close + 1] as i64;
            if is_css_ident(c) || c == '%' || c == '.' { units_ascii(es, "/**/"); }
            for k in (close + 1)..hi { es.units.push(es.units[k]); }
        }
        cur = str_from_tail(es, u0);
        if es.strs[cur].len > 200000 { return -1; }
    }
    return -1;
}
const DEP_FONT: u8 = 1;
const DEP_VIEW: u8 = 2;
const DEP_RFONT: u8 = 4;
fn css_unit_deps(es: Es&, slot: i64) {
    let v = es.cvars[slot];
    if v.unit_deps == 0 { return; }
    // An inherited length has already computed against its parent's font.
    if es.cvup >= 0 && css_var_at(es, es.cvup, v.name) == slot { return; }
    es.sub_units |= v.unit_deps;
}
recursive fn css_length_deps(es: Es&, lo: i64, hi: i64) -> u8 {
    let m = es.vt.len;
    css_tokens(es, lo, hi);
    var deps: u8 = 0;
    for i in m..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_DIM {
            if t.s == U_EM || t.s == U_EX || t.s == U_CH || t.s == U_LH || t.s == U_CAP || t.s == U_IC { deps |= DEP_FONT; }
            if t.s == U_REM || t.s == U_RLH || t.s == U_RCH || t.s == U_REX || t.s == U_RCAP || t.s == U_RIC { deps |= DEP_RFONT; }
            if (t.s >= U_VW && t.s <= U_VMAX) || t.s == U_VB || t.s == U_VI { deps |= DEP_VIEW; }
        }
        else if t.t == VT_FUNC { deps |= css_length_deps(es, t.lo, t.hi); }
    }
    es.vt.resize(m);
    return deps;
}
fn css_var_prev(es: const Es&, vs: const CssVar[:], v0: i64, stop: i64, name: i64, kind: i64) -> i64 {
    let c = vs[v0];
    var w = c.next;
    while w >= 0 && w != stop {
        let d = vs[w];
        if d.name == name {
            if kind == 3 { return w; }
            if kind == 2 && d.lev / 0x200000000000 < c.lev / 0x200000000000 { return w; }
            if kind == 1 && (d.lev + 0x400000000000000) / 0x800000000000000 < (c.lev + 0x400000000000000) / 0x800000000000000 { return w; }
        }
        w = d.next;
    }
    return -1;
}
// When a custom property already hit a cycle and bailed out early, walk any
// remaining var() references in its raw text so outer cycle participants are
// marked too.
recursive fn css_var_scan_cycle(es: Es&, text: i64, vars: i64) {
    let s = es.strs[text];
    var p = s.start;
    let hi = s.start + s.len;
    while p < hi {
        let at = var_next(es, p, hi);
        if at < 0 { break; }
        let is_var = es.units[at + 2] as i64 != '(' && es.units[at + 3] as i64 == '(' && ascii_lower(es.units[at] as i64) == 'v';
        if is_var {
            let close = css_scan(es, at + 4, hi, ')', -1, -1);
            let comma = css_scan(es, at + 4, close, ',', -1, -1);
            var sp = SelP { pos: at + 4, end: comma };
            sp_ws(es, sp);
            let name = sp_ident(es, sp, false);
            if name >= 0 && str_starts_ascii(es, name, "--") {
                let slot = css_var_at(es, vars, name);
                if slot >= 0 && es.cvars[slot].how < 3 {
                    css_var_resolve(es, slot, vars);
                }
            }
            p = close + 1;
        } else {
            p = at + 3;
        }
    }
}
// Work out custom property i of a style whose custom properties are `vars`.
recursive fn css_var_resolve(es: Es&, i: i64, vars: i64) {
    let up = es.cvup;
    if es.cvars[i].how == 3 { return; }
    let v = es.cvars[i];
    var reg: i64 = -1;
    if es.regs.len > 0 { reg = dict_or(es.reg_at, v.name, -1); }
    if v.how != 0 {
        // a cycle: all in it have no value
        css_dep_mark_cycle(es, DEP_VAR, i);
        return;
    }
    es.cvars[i].how = 1;
    es.dep_stack.push(CssDep { kind: DEP_VAR, id: i });
    let was_frame = es.fn_frame;
    let was_scope = es.fn_scope;
    es.fn_frame = -1;
    es.fn_scope = if v.scope >= 0 { v.scope as i64 } else if es.reg_st >= 0 { node_root(es, es.styles[es.reg_st].node) } else { es.doc };
    let was_image = es.sub_image;
    es.sub_image = false;
    let was_units = es.sub_units;
    es.sub_units = 0;
    let was_taint = es.sub_taint;
    es.sub_taint = false;
    var val: i64 = v.val;
    if val >= 0 {
        let s = es.strs[val];
        if var_next(es, s.start, s.start + s.len) >= 0 {
            let saved_rp = es.rand_prop;
            let saved_ri = es.rand_idx;
            let saved_re = es.rand_early_idx;
            let saved_rit = es.rand_item_idx;
            es.rand_prop = v.name;
            es.rand_idx = 0;
            es.rand_early_idx = 0;
            es.rand_item_idx = 0;
            val = css_subst(es, val, vars, false);
            es.rand_prop = saved_rp;
            es.rand_idx = saved_ri;
            es.rand_early_idx = saved_re;
            es.rand_item_idx = saved_rit;
        }
    }
    if val < 0 && v.val >= 0 && es.cvars[i].how == 2 {
        css_var_scan_cycle(es, v.val, vars);
    }
    es.dep_stack.resize(es.dep_stack.len - 1);
    es.fn_frame = was_frame;
    es.fn_scope = was_scope;
    if es.sub_taint { es.cvars[i].taint = true; }
    es.sub_taint = was_taint;
    if es.sub_image { es.cvars[i].image_taint = true; }
    es.sub_image = was_image;
    let deps = es.sub_units;
    es.cvars[i].unit_deps = deps;
    es.sub_units = was_units;
    if val >= 0 && es.cvars[i].how != 2 {
        let w = intern(es, str_trim(es, val, true, true));
        if w == W_INITIAL || w == W_UNSET && reg >= 0 && !es.regs[reg].inherits {
            val = -1;
            if reg >= 0 { val = if es.regs[reg].slot >= 0 { es.cvars[es.regs[reg].slot].val as i64 } else { es.regs[reg].initial }; }
        }
        else if css_reverts(w) {
            let kind = if w == W_REVERT { 1 } else if w == W_REVERT_LAYER { 2 } else { 3 };
            let prev = css_var_prev(es, es.cvars[..], i, up, v.name, kind);
            if prev >= 0 {
                es.dep_stack.push(CssDep { kind: DEP_VAR, id: i });
                css_var_resolve(es, prev, vars);
                es.dep_stack.resize(es.dep_stack.len - 1);
                if es.cvars[i].how == 2 { val = -1; }
                else {
                    val = es.cvars[prev].val;
                    if es.cvars[prev].taint { es.cvars[i].taint = true; }
                    if es.cvars[prev].image_taint { es.cvars[i].image_taint = true; }
                    es.cvars[i].unit_deps |= es.cvars[prev].unit_deps;
                }
            } else if reg >= 0 && !es.regs[reg].inherits {
                val = if es.regs[reg].slot >= 0 { es.cvars[es.regs[reg].slot].val as i64 } else { es.regs[reg].initial };
            } else {
                val = css_var_value(es, up, v.name);
            }
        }
        else if reg >= 0 && w != W_INHERIT && w != W_UNSET {
            let syntax = es.regs[reg].syntax;
            let was_u = es.sub_units;
            es.sub_units = 0;
            var cw: i64 = w;
            var ok_r = true;
            if css_has_random(es, cw) {
                var ridx: i64 = 0;
                let cn, cok = css_random_canon(es, cw, v.name, ridx);
                cw = cn;
                ok_r = cok;
            }
            val = if ok_r { reg_value(es, es.reg_st, cw, syntax) } else { -1 };
            es.cvars[i].unit_deps |= es.sub_units;
            es.sub_units = was_u;
        }
        else if w == W_INHERIT || w == W_UNSET { val = css_var_value(es, up, v.name); }
    }
    if !es.re_resolving_font_vars && v.val >= 0 {
        let is_root = es.reg_st >= 0 && es.styles[es.reg_st].parent < 0;
        let need_font = (es.cvars[i].unit_deps & DEP_FONT) != 0 || (is_root && (es.cvars[i].unit_deps & DEP_RFONT) != 0);
        if need_font { es.font_vars.push(i); es.font_vars.push(v.val); }
    }
    if es.cvars[i].how == 2 { val = -1; }
    if val < 0 && reg >= 0 {
        // not a value of its kind: as if unset
        if es.regs[reg].inherits { val = css_var_value(es, up, v.name); }
        else if es.regs[reg].slot >= 0 { let w = es.cvars[es.regs[reg].slot].val; val = w; }
    }
    es.cvars[i].val = val as i32;
    es.cvars[i].how = 3;
}
// Work out the custom properties style st has of its own.
fn css_vars_resolve(es: Es&, st: i64) {
    let parent = es.styles[st].parent;
    var stop: i64 = -1;
    if parent >= 0 { stop = es.styles[parent].vars; }
    let head = es.styles[st].vars;
    // Descendants share the tail of this list. Index its winning declarations
    // before resolving references so cycles still see the same live slots.
    if parent < 0 && head >= 0 {
        es.root_vars = head;
        es.root_var_at.clear();
        var i = head;
        while i >= 0 {
            let name = es.cvars[i].name;
            if name >= 0 && !es.root_var_at.contains(name) { es.root_var_at.insert(name, i); }
            i = es.cvars[i].next;
        }
    }
    es.sub_node = es.styles[st].node;
    es.cvup = stop;
    es.reg_st = st;
    var v = head;
    while v >= 0 && v != stop {
        let name = es.cvars[v].name;
        if name >= 0 && css_var_at(es, head, name) == v { css_var_resolve(es, v, head); }
        v = es.cvars[v].next;
    }
}
fn inline_alignment(es: const Es&, st: i64) -> i64 {
    let extra = es.styles[st].extra;
    if extra < 0 { return -1; }
    return es.style_ext[extra].alignment;
}
// Compute a specified value into the style.
// Calculations may come out beyond what a property allows.
recursive fn style_set(es: Es&, st: i64, p: i64, v: CVal) {
    if es.cq_self {
        if !highlight_property(p) { return; }
        if p == X_COLOR && !(v.k == CV_KW && (v.s == W_INHERIT || v.s == W_UNSET)) {
            es.hi_recolor = !(v.k == CV_KW && v.s == W_CURRENTCOLOR);
        }
    }
    // A later vertical-align resets a previous alignment-baseline.
    if p == X_VERTICAL_ALIGN && inline_alignment(es, st) >= 0 {
        style_keep(es, st, atom(es, "alignment-baseline"), W_BASELINE);
    }
    if es.track_inheritance {
        es.motion_inherits[p] = v.k == CV_KW && (v.s == W_INHERIT || v.s == W_UNSET && es.css_inh[p]);
    }
    style_put(es, st, p, v);
    if p == X_TEXT_INDENT && v.b >= 2.0 && (v.k == CV_DIM || v.k == CV_CALC) {
        let i = es.styles[st].values + p;
        let x = es.cvals[i];
        if x.k == CV_LEN { es.cvals[i].s = (if x.s == 1 { 1 } else { 0 }) + (v.b as! i32); }
        else if x.k == CV_CALC { es.cvals[i].b = 1.0 + v.b; }
    }
    if v.k != CV_CALC && p != X_OPACITY && p != X_FONT_WEIGHT { return; }
    let at = es.styles[st].values + p;
    var x = es.cvals[at];
    if x.k == CV_NUM {
        if css_whole(p) { x.a = floor(x.a + 0.5); }
        if x.a < css_least(p) { x.a = css_least(p); }
        if p == X_OPACITY && x.a > 1.0 { x.a = 1.0; }
        if p == X_FONT_WEIGHT && x.a > 1000.0 { x.a = 1000.0; }
        es.cvals[at] = x;
    }
    if x.k == CV_LEN && (x.b == 0.0 || x.a == 0.0) {
        let lo = css_least(p);
        if x.a < lo { x.a = lo; }
        if x.b < lo { x.b = lo; }
        es.cvals[at] = x;
    }
}
recursive fn style_put(es: Es&, st: i64, p: i64, v: CVal) {
    // An inline's specified color can equal its parent's normal color
    // and still override the first line's inherited color.
    if p == X_COLOR {
        es.styles[st].own_color = !(v.k == CV_KW && (v.s == W_INHERIT || v.s == W_UNSET || v.s == W_CURRENTCOLOR));
    }
    let at = es.styles[st].values + p;
    let parent = es.styles[st].parent;
    if p == X_FONT_SIZE {
        var ab = parent >= 0 && es.styles[parent].fabs;
        if v.k == CV_KW { if v.s != W_INHERIT && v.s != W_UNSET { ab = false; } }
        else if v.k != CV_DIM || v.s != U_PCT && v.s != U_EM && v.s != U_REM && v.s != U_CH && v.s != U_EX { ab = true; }
        es.styles[st].fabs = ab;
    }
    if v.k == CV_KW {
        let w = v.s;
        if w == W_INHERIT && p == X_DISPLAY && es.nodes[es.styles[st].node].ns == 0 && es.nodes[es.styles[st].node].parent >= 0 &&
           is_el(es, es.nodes[es.styles[st].node].parent, A_SELECT) {
            // What is in a select is slotted, and the slot has no box.
            es.cvals[at] = cv_kw(W_CONTENTS);
            return;
        }
        if w == W_INHERIT || (w == W_UNSET && es.css_inh[p]) {
            if w == W_INHERIT && !es.css_inh[p] {
                if p < 64 { es.inh_used0 = es.inh_used0 | ((1 as u64) << (p as u64)); }
                else if p < 128 { es.inh_used1 = es.inh_used1 | ((1 as u64) << ((p - 64) as u64)); }
                else if p < 192 { es.inh_used2 = es.inh_used2 | ((1 as u64) << ((p - 128) as u64)); }
                else if p < 256 { es.inh_used3 = es.inh_used3 | ((1 as u64) << ((p - 192) as u64)); }
            }
            if p >= X_MARGIN_TOP && p <= X_MAX_HEIGHT { es.box_inherited = true; }
            var k = style_grown(es, st);
            if parent >= 0 { es.cvals[at] = es.cvals[es.styles[parent].values + p]; } else { es.cvals[at] = es.css_init[p]; k = st_zoom(es, st); }
            if es.cvals[at].k == CV_LEN { es.cvals[at].a *= k; }
            return;
        }
        if w == W_INITIAL || w == W_UNSET { es.cvals[at] = es.css_init[p]; if es.cvals[at].k == CV_LEN { es.cvals[at].a *= st_zoom(es, st); } return; }
        if css_reverts(w) { style_revert(es, st, p, w); return; }
        if p == X_ZOOM { es.cvals[at] = CVal { k: CV_NUM as u8, a: 1.0 }; return; }
        if p == X_FONT_SIZE && w == W_MATH { let k = math_scale(es, st); es.cvals[at] = cv_px(es.fs_base * k); return; }
        if p == X_FONT_SIZE { var x = style_font_kw(es, w); if w != W_LARGER && w != W_SMALLER { x *= st_zoom(es, st); } es.cvals[at] = cv_px(x); return; }
        if p == X_FONT_WEIGHT {
            var pw = 400.0;
            if parent >= 0 { pw = s_num(es, parent, X_FONT_WEIGHT, 400.0); }
            if w == W_BOLDER { var x = 400.0; if pw >= 900.0 { x = pw; } else if pw >= 550.0 { x = 900.0; } else if pw >= 350.0 { x = 700.0; } es.cvals[at] = CVal { k: CV_NUM, a: x }; }
            else if w == W_LIGHTER { var x = 100.0; if pw >= 750.0 { x = 700.0; } else if pw >= 550.0 { x = 400.0; } else if pw < 100.0 { x = pw; } es.cvals[at] = CVal { k: CV_NUM, a: x }; }
            return;
        }
        if p == X_COLOR && w == W_CURRENTCOLOR {
            // Color 4 keeps currentcolor as the computed keyword. Keep
            // the inherited color alongside it for resolved style and paint.
            es.cvals[at] = if parent >= 0 { es.cvals[es.styles[parent].values + p] } else { es.css_init[p] };
            es.cvals[at].b = COLOR_CURRENT;
            return;
        }
        es.cvals[at] = v;
        return;
    }
    if p == X_ZOOM && v.k == CV_NUM && v.a <= 0.0 { if v.a == 0.0 { es.cvals[at] = CVal { k: CV_NUM, a: 1.0 }; } return; }
    var fs = es.fs_base;
    es.cx_zoom = st_zoom(es, st);
    es.cx_st = st;
    es.cx_lh = st;
    es.cx_node = es.styles[st].node;
    if p == X_FONT_SIZE { es.cx_st = parent; es.cx_lh = parent; } else { fs = s_fs(es, st); if p == X_LINE_HEIGHT { es.cx_lh = parent; } }
    if p == X_HYPHENATE_LIMIT_CHARS && v.k == CV_STR {
        // Resolve each integer in the list, retaining explicit auto values.
        let q = es.strs[v.s];
        let m = es.vt.len;
        css_tokens(es, q.start, q.start + q.len);
        var parts: i64[3] = [-1, -1, -1];
        var n = min(3, es.vt.len - m);
        for i in n {
            let t = es.vt[m + i];
            if t.t == VT_FUNC {
                let x = css_calc(es, css_tok_str(es, t), fs, 1.0);
                let u = es.units.len;
                units_num(es, max(1.0, floor(x + 0.5)));
                parts[i] = str_from_tail(es, u);
            } else if t.t == VT_IDENT { parts[i] = W_AUTO; }
            else { parts[i] = css_tok_str(es, t); }
        }
        es.vt.resize(m);
        if n == 3 && str_eq(es, parts[1], parts[2]) { n = 2; }
        if n == 2 && parts[1] == W_AUTO { n = 1; }
        let start = es.units.len;
        for i in n {
            if i > 0 { es.units.push(32); }
            units_add(es, parts[i]);
        }
        let value = str_from_tail(es, start);
        es.cvals[at] = CVal { k: CV_STR, s: value as i32 };
        return;
    }
    if v.k == CV_DIM {
        if v.s == U_PCT {
            if p == X_FONT_SIZE { es.cvals[at] = cv_px(v.a * fs / 100.0); return; }
            // Vertical alignment percentages resolve against the used line
            // height at layout, and remain percentages in the computed style.
            if p == X_LINE_HEIGHT { es.cvals[at] = cv_px(v.a * fs / 100.0); return; }
            es.cvals[at] = CVal { k: CV_LEN, b: v.a, s: 1 };
            return;
        }
        let x = css_abs_px(es, v.a, v.s, fs);
        es.cvals[at] = cv_px(x);
        return;
    }
    if v.k == CV_CALC {
        let ty = es.css_types[p];
        if ty == 'n' || (ty == 'h' && !css_calc_has_len(es, v.s)) { var x = css_calc(es, v.s, fs, if p == X_LINE_HEIGHT { fs } else { 1.0 }); if p == X_FLEX_GROW || p == X_FLEX_SHRINK { x = max(0.0, x); } es.cvals[at] = CVal { k: CV_NUM, a: x }; return; }
        // px + percent when linear; otherwise keep the expression
        if p == X_FONT_SIZE || p == X_LINE_HEIGHT { let x = css_calc(es, v.s, fs, fs); es.cvals[at] = cv_px(max(0.0, x)); return; }
        if css_calc_bends(es, v.s) {
            let sv_s = if css_has_random(es, v.s) { css_random_fix_expr(es, st, v.s) } else { v.s };
            es.cvals[at] = CVal { k: CV_CALC, a: fs, b: 1.0, s: sv_s as i32 };
            return;
        }
        let b = css_calc_raw(es, v.s, fs, 100.0);
        if b - b != 0.0 { es.cvals[at] = cv_px(css_finite(b)); return; }
        let a = css_calc_raw(es, v.s, fs, 0.0);
        let c = css_calc_raw(es, v.s, fs, 1000.0);
        if a == b && b == c { let pct = css_calc_percent(es, v.s); es.cvals[at] = CVal { k: CV_LEN, a: a, s: pct as i32 }; return; }
        let slope = (b - a) / 100.0;
        if abs_f(a + slope * 1000.0 - c) < 0.001 { es.cvals[at] = CVal { k: CV_LEN, a: a, b: slope * 100.0, s: 1 }; return; }
        let sv_s2 = if css_has_random(es, v.s) { css_random_fix_expr(es, st, v.s) } else { v.s };
        es.cvals[at] = CVal { k: CV_CALC, a: fs, b: 1.0, s: sv_s2 as i32 };
        return;
    }
    es.cvals[at] = v;
    if v.k == CV_LEN { es.cvals[at].a = v.a * st_zoom(es, st); }
    if v.k == CV_STR && (p == X_BACKGROUND_IMAGE || p == X_MASK_IMAGE || p == X_BORDER_IMAGE_SOURCE || p == X_LIST_STYLE_IMAGE || p == X_CONTENT) { css_want(es, v.s, v.source); }
    if v.k == CV_STR && (p == X_FILTER || p == X_BACKDROP_FILTER) { filter_want(es, v.s, v.source); }
}
// Compute net length/percentage dimension power of a calc token tree.
recursive fn css_calc_dim_tok(es: Es&, t: VTok) -> i64 {
    if t.t == VT_DIM {
        if css_angle(t.s) || t.s == U_DPI || t.s == U_DPCM || t.s == U_DPPX { return 0; }
        return 1;
    }
    if t.t != VT_FUNC { return 0; }
    let f = css_math_at(es, t.s);
    if f >= 8 && f <= 15 || f == 18 || f == 19 || f == 21 || f == 22 || f == 23 || f == 24 { return 0; }
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    var i = mark;
    if f == 5 && i < end && css_round_strategy(es, es.vt[i]) >= 0 { i += 2; }
    if f == 25 && i < end && css_random_is_opt_tok(es, es.vt[i]) {
        while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ',') { i += 1; }
        if i < end { i += 1; }
    }
    var d: i64 = 0;
    if i < end {
        let dd, _k = css_calc_dim_sum(es, i, end);
        d = dd;
        if f == 16 { d = d / 2; }
    }
    es.vt.resize(mark);
    return d;
}
recursive fn css_calc_dim_prod(es: Es&, lo: i64, hi: i64) -> i64, i64 {
    var i = lo;
    if i >= hi { return 0, i; }
    if es.vt[i].t == VT_CHAR && (es.vt[i].s == '+' || es.vt[i].s == '-') { i += 1; }
    var d = if i < hi { css_calc_dim_tok(es, es.vt[i]) } else { 0 };
    if i < hi { i += 1; }
    while i < hi {
        if es.vt[i].t != VT_CHAR || (es.vt[i].s != '*' && es.vt[i].s != '/') { break; }
        let op = es.vt[i].s;
        i += 1;
        if i < hi && es.vt[i].t == VT_CHAR && (es.vt[i].s == '+' || es.vt[i].s == '-') { i += 1; }
        if i >= hi { break; }
        let r = css_calc_dim_tok(es, es.vt[i]);
        i += 1;
        if op == '*' { d += r; } else { d -= r; }
    }
    return d, i;
}
recursive fn css_calc_dim_sum(es: Es&, lo: i64, hi: i64) -> i64, i64 {
    var d, i = css_calc_dim_prod(es, lo, hi);
    while i < hi {
        if es.vt[i].t != VT_CHAR || (es.vt[i].s != '+' && es.vt[i].s != '-') { break; }
        i += 1;
        let _r, k = css_calc_dim_prod(es, i, hi);
        i = k;
    }
    return d, i;
}
fn css_calc_has_len(es: Es&, s: i64) -> bool {
    let x = es.strs[s];
    let mark = es.vt.len;
    css_tokens(es, x.start, x.start + x.len);
    var d: i64 = 0;
    if es.vt.len > mark { d = css_calc_dim_tok(es, es.vt[mark]); }
    es.vt.resize(mark);
    return d != 0;
}
// Does the text of a calculation have numbers with units?
fn css_calc_units(es: const Es&, s: i64) -> bool {
    let x = es.strs[s];
    var inside: i64 = 0; // brackets of sign(), whose value is a number
    for i in 1..x.len {
        let c = es.units[x.start + i] as i64;
        let p = es.units[x.start + i - 1] as i64;
        if c == '(' && (inside > 0 || i >= 4 && ascii_lower(p) == 'n' && ascii_lower(es.units[x.start + i - 2] as i64) == 'g' && ascii_lower(es.units[x.start + i - 3] as i64) == 'i' && ascii_lower(es.units[x.start + i - 4] as i64) == 's') { inside += 1; continue; }
        if inside > 0 { if c == ')' { inside -= 1; } continue; }
        let letter = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '%';
        if letter && ((p >= '0' && p <= '9') || p == '.') { return true; }
    }
    return false;
}
// Does the text of a calculation take percentages to more than a sum?
fn css_calc_bends(es: Es&, s: i64) -> bool {
    if !css_calc_percent(es, s) { return false; }
    let x = es.strs[s];
    var w: i64 = 0;
    var found = false;
    let b = css_calc_raw(es, s, 16.0, 50.0);
    for i in x.len {
        let c = es.units[x.start + i] as i64;
        if c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' { w += 1; continue; }
        // a function other than calc()
        if c == '(' && w > 0 && !(w == 4 && (es.units[x.start + i - 1] as i64 | 32) == 'c') {
            if w == 6 && css_is(es.units[(x.start + i - 6)..(x.start + i)], "random") {
                let close = css_scan(es, x.start + i + 1, x.start + x.len, ')', -1, -1);
                for k in (x.start + i + 1)..close {
                    if es.units[k] as i64 == '%' { found = true; break; }
                }
            } else {
                found = true;
            }
        }
        w = 0;
    }
    return found && b - b == 0.0;
}
// Percentages in mix weights never depend on the containing block.
recursive fn css_percent_terms(es: Es&, lo: i64, hi: i64, mix: bool) -> bool {
    let m = es.vt.len;
    css_tokens(es, lo, hi);
    let end = es.vt.len;
    var start = m;
    var found = false;
    while start < end && !found {
        var stop = start;
        while stop < end && !(es.vt[stop].t == VT_CHAR && es.vt[stop].s == ',') { stop += 1; }
        let limit = if mix { css_mix_limit(es, start, stop) } else { stop };
        for i in start..limit {
            let t = es.vt[i];
            if t.t == VT_DIM && t.s == U_PCT || t.t == VT_FUNC && css_percent_terms(es, t.lo, t.hi, str_eq_ascii(es, t.s, "calc-mix")) { found = true; break; }
        }
        start = stop + 1;
    }
    es.vt.resize(m);
    return found;
}
fn css_calc_percent(es: Es&, s: i64) -> bool {
    let x = es.strs[s];
    for i in x.len {
        if es.units[x.start + i] as i64 == '%' {
            if str_holds(es, s, "calc-mix(") { return css_percent_terms(es, x.start, x.start + x.len, false); }
            return true;
        }
    }
    return false;
}
fn style_font_kw(es: const Es&, w: i64) -> f64 {
    if w == W_XX_SMALL { return 9.0; }
    if w == W_X_SMALL { return 10.0; }
    if w == W_SMALL { return 13.0; }
    if w == W_LARGE { return 18.0; }
    if w == W_X_LARGE { return 24.0; }
    if w == W_XX_LARGE { return 32.0; }
    if str_eq_ascii(es, w, "xxx-large") { return 48.0; }
    let fs = es.fs_base;
    if w == W_SMALLER { return fs / 1.2; }
    if w == W_LARGER { return fs * 1.2; }
    return 16.0;
}
fn math_property(name: i64) -> bool { return name == W_MATH_STYLE || name == W_MATH_DEPTH || name == W_MATH_SHIFT; }
// math-style, math-depth and math-shift, which the font size and the layout
// of formulas depend on. All three are inherited.
fn style_math(es: Es&, st: i64, name: i64, text: i64) {
    if text < 0 { return; }
    let parent = es.styles[st].parent;
    let up_flags: i64 = if parent >= 0 { es.styles[parent].math_flags as i64 } else { 0 };
    let up_depth: i64 = if parent >= 0 { es.styles[parent].math_depth as i64 } else { 0 };
    let up = str_eq_ascii(es, text, "inherit") || str_eq_ascii(es, text, "unset") || str_eq_ascii(es, text, "revert") || str_eq_ascii(es, text, "revert-layer");
    if name != W_MATH_DEPTH {
        let bit: i64 = if name == W_MATH_STYLE { MATH_COMPACT } else { MATH_LOW };
        let on = if up { (up_flags & bit) != 0 } else { str_eq_ascii(es, text, "compact") };
        let was = es.styles[st].math_flags as i64;
        es.styles[st].math_flags = (if on { was | bit } else { was & ~bit }) as! u8;
        return;
    }
    var depth: i64 = 0;
    if up { depth = up_depth; }
    else if str_eq_ascii(es, text, "auto-add") { depth = up_depth + (if (up_flags & MATH_COMPACT) != 0 { 1 } else { 0 }); }
    else {
        let q = es.strs[text];
        let mark = es.vt.len;
        css_tokens(es, q.start, q.start + q.len);
        if es.vt.len > mark {
            var t = es.vt[mark];
            if t.t == VT_FUNC && str_eq_ascii(es, t.s, "add") {
                depth = up_depth;
                let inner = es.vt.len;
                css_tokens(es, t.lo, t.hi);
                if es.vt.len > inner { t = es.vt[inner]; }
            }
            if t.t == VT_NUM { depth += min(30000.0, max(-30000.0, t.a)) as! i64; }
            else if t.t == VT_FUNC && css_is_math(es, t.s) {
                es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
                depth += min(30000.0, max(-30000.0, r0(css_calc_tok(es, t, 1.0, 1.0)))) as! i64;
            }
        }
        es.vt.resize(mark);
    }
    es.styles[st].math_depth = min(30000, max(-30000, depth)) as! i16;
}
// How much smaller text is at a style's script level than at its parent's.
fn math_scale(es: Es&, st: i64) -> f64 {
    let parent = es.styles[st].parent;
    if parent < 0 { return 1.0; }
    let face = style_face(es, parent);
    var from = es.styles[parent].math_depth as i64;
    var to = es.styles[st].math_depth as i64;
    if from == to { return 1.0; }
    let up = to < from;
    if up { let k = from; from = to; to = k; }
    var left = to - from;
    var one = math_constant(es, face, 0);
    var two = math_constant(es, face, 1);
    one = if one > 0.0 { one / 100.0 } else { 0.71 };
    two = if two > 0.0 { two / 100.0 } else { 0.5041 };
    var k = 1.0;
    if from <= 0 && to >= 2 { k = two; left -= 2; }
    else if from == 1 { k = two / one; left -= 1; }
    else if to == 1 { k = one; left -= 1; }
    k *= m_pow(0.71, left as f64);
    return if up { 1.0 / k } else { k };
}
// Adjustments after the cascade.
// What text-wrap-mode and white-space-collapse make of white-space.
fn style_spaces(es: Es&, st: i64) {
    let wrap = s_kw(es, st, X_WRAP);
    let fold = s_kw(es, st, X_COLLAPSE);
    if wrap == W_AUTO && fold == W_AUTO { return; }
    let ws = s_kw(es, st, X_WHITE_SPACE);
    var lines = ws != W_NOWRAP && ws != W_PRE && ws != W_BREAKS_NOWRAP && ws != W_SPACES_NOWRAP;
    if wrap != W_AUTO { lines = wrap != W_NOWRAP; }
    var kind: i64 = 0;    // 1 preserve, 2 line breaks, 3 break-spaces
    if ws == W_PRE || ws == W_PRE_WRAP { kind = 1; } else if ws == W_PRE_LINE || ws == W_BREAKS_NOWRAP { kind = 2; } else if ws == W_BREAK_SPACES || ws == W_SPACES_NOWRAP { kind = 3; }
    if fold != W_AUTO {
        kind = 0;
        if fold == W_BREAK_SPACES { kind = 3; }
        else if str_eq_ascii(es, fold, "preserve") { kind = 1; }
        else if str_eq_ascii(es, fold, "preserve-breaks") { kind = 2; }
    }
    var to = W_NORMAL;
    if kind == 0 { if !lines { to = W_NOWRAP; } }
    else if kind == 2 { to = if lines { W_PRE_LINE } else { W_BREAKS_NOWRAP }; }
    else if kind == 3 { to = if lines { W_BREAK_SPACES } else { W_SPACES_NOWRAP }; }
    else if !lines { to = W_PRE; }
    else { to = W_PRE_WRAP; }
    es.cvals[es.styles[st].values + X_WHITE_SPACE] = cv_kw(to);
    es.cvals[es.styles[st].values + X_WRAP] = cv_kw(W_AUTO);
    es.cvals[es.styles[st].values + X_COLLAPSE] = cv_kw(W_AUTO);
}
// These controls display a browser-owned label. Apply the bounds after
// resolving inherited values and relative units, before layout and paint.
fn permission_style(es: Es&, st: i64) {
    let at = es.styles[st].values;
    let fs = s_fs(es, st);
    if s_num(es, st, X_FONT_WEIGHT, 400.0) < 200.0 {
        es.cvals[at + X_FONT_WEIGHT] = CVal { k: CV_NUM, a: 200.0 };
    }
    if s_kw(es, st, X_FONT_STYLE) != W_ITALIC { es.cvals[at + X_FONT_STYLE] = cv_kw(W_NORMAL); }
    let letter = sv(es, st, X_LETTER_SPACING);
    if letter.k == CV_LEN { es.cvals[at + X_LETTER_SPACING] = cv_px(min(0.2 * fs, max(-0.05 * fs, letter.a))); }
    let word = s_len(es, st, X_WORD_SPACING, 0.0);
    es.cvals[at + X_WORD_SPACING] = cv_px(min(0.5 * fs, max(0.0, word)));
    let shadow = sv(es, st, X_BOX_SHADOW);
    if shadow.k == CV_STR {
        let q = es.strs[shadow.s];
        let start = es.vt.len;
        css_tokens(es, q.start, q.start + q.len);
        for i in start..es.vt.len {
            if es.vt[i].t == VT_IDENT && es.vt[i].s == W_INSET { es.cvals[at + X_BOX_SHADOW] = cv_kw(W_NONE); break; }
        }
        es.vt.resize(start);
    }
    for p in [X_BACKGROUND_IMAGE, X_FILTER, X_BACKDROP_FILTER, X_CLIP_PATH, X_TRANSFORM,
              X_CONTENT_VISIBILITY, X_POINTER_EVENTS, X_OPACITY, X_CONTAIN, X_CONTAINER_NAME, X_CONTAINER_TYPE, X_CONTENT] {
        es.cvals[at + p] = es.css_init[p];
    }
    for p in X_MASK_IMAGE..X_MASK_MODE + 1 { es.cvals[at + p] = es.css_init[p]; }
    for p in X_CORNER_TOP_LEFT_SHAPE..X_CORNER_BOTTOM_LEFT_SHAPE + 1 { es.cvals[at + p] = es.css_init[p]; }
    for p in X_BORDER_IMAGE_SOURCE..X_BORDER_IMAGE_REPEAT + 1 { es.cvals[at + p] = es.css_init[p]; }
    es.cvals[at + X_CURSOR] = cv_kw(atom(es, "pointer"));
    // Mirror padding from the start side. An explicit size replaces padding
    // on that axis, so it cannot hide or displace the label.
    let x = if s_auto(es, st, X_WIDTH) { min(fs * 5.0, s_len(es, st, X_PADDING_LEFT, 0.0)) } else { 0.0 };
    let y = if s_auto(es, st, X_HEIGHT) { min(fs, s_len(es, st, X_PADDING_TOP, 0.0)) } else { 0.0 };
    es.cvals[at + X_PADDING_LEFT] = cv_px(x);
    es.cvals[at + X_PADDING_RIGHT] = cv_px(x);
    es.cvals[at + X_PADDING_TOP] = cv_px(y);
    es.cvals[at + X_PADDING_BOTTOM] = cv_px(y);
    for p in [X_MIN_HEIGHT, X_MAX_HEIGHT] {
        let v = sv(es, st, p);
        let h = if v.k == CV_LEN { v.a } else if p == X_MIN_HEIGHT { fs } else { fs * 3.0 };
        // Preserve the calculated form of an author-provided limit in CSSOM.
        let limit = cv_px(min(3.0 * fs, max(fs, h)));
        es.cvals[at + p] = limit;
        if v.k == CV_LEN { es.cvals[at + p].s = 2; }
    }
}
fn resolve_parent_alignment(es: Es&, st: i64, prop: i64) {
    // Resolve match-parent against the parent's direction and alignment.
    let ta = s_kw(es, st, prop);
    if ta >= 0 && ta != W_AUTO && ta != W_START && (str_eq_ascii(es, ta, "match-parent") || str_eq_ascii(es, ta, "-webkit-match-parent")) {
        let pst = es.styles[st].parent;
        if pst < 0 {
            es.cvals[es.styles[st].values + prop] = cv_kw(W_START);
        } else {
            let pa = s_kw(es, pst, prop);
            // An automatic last line follows the parent's ordinary alignment.
            // Retain match-parent through computed style when the inherited
            // last alignment is itself automatic, until line layout.
            if prop == X_TEXT_ALIGN_LAST && pa == W_AUTO { return; }
            let prtl = s_kw(es, pst, X_DIRECTION) == W_RTL;
            let resolved = if pa == W_START { if prtl { W_RIGHT } else { W_LEFT } }
                else if pa == W_END { if prtl { W_LEFT } else { W_RIGHT } }
                else { pa };
            es.cvals[es.styles[st].values + prop] = cv_kw(resolved);
        }
    }
}
// Only a box out of the flow has anchors. Others use what anchor() falls
// back to, or the initial value.
fn anchor_drop(es: Es&, st: i64) {
    for p in X_MARGIN_TOP..X_LEFT + 1 {
        let v = es.cvals[es.styles[st].values + p];
        if v.k != CV_ANCHOR { continue; }
        let s = es.strs[v.s];
        let text, ok = anchor_subst_str(es, -1, -1, st, p, s.start, s.start + s.len, 0.0, 0.0, 0.0, 0.0);
        var plain = cv_kw(W_INITIAL);
        if ok && text >= 0 {
            let z = es.strs[text];
            let mark = es.vt.len;
            css_tokens(es, z.start, z.start + z.len);
            if es.vt.len == mark + 1 {
                let cv = css_value(es, es.vt[mark], 'l');
                if cv.k != 0 { plain = cv; }
            }
            es.vt.resize(mark);
        }
        style_put(es, st, p, plain);
    }
}
fn style_fix(es: Es&, st: i64, n: i64) {
    if es.nodes[n].ns == 0 && permission_control(es.nodes[n].name) { permission_style(es, st); }
    let at = es.styles[st].values;
    let shown = es.cvals[at + X_DISPLAY].s;
    if es.nodes[n].ns == NS_MARKERS {
        // Its size doesn't depend on its markers, whatever a page asks for.
        let pos = s_kw(es, st, X_POSITION);
        let hold = atom(es, if pos == W_ABSOLUTE || pos == W_FIXED { "layout" } else { "size layout" });
        es.cvals[at + X_CONTAIN] = CVal { k: CV_STR, s: hold as i32 };
    }
    if shown == W_MATH || shown == W_BLOCK_MATH {
        // Math layout is only for MathML elements.
        let up = es.styles[st].parent;
        if es.nodes[n].ns != 2 || up >= 0 && es.styles[up].node == n { es.cvals[at + X_DISPLAY] = cv_kw(if shown == W_MATH { W_INLINE } else { W_BLOCK }); }
    }
    if es.has_math && es.nodes[n].ns == 2 {
        es.cvals[at + X_WRITING_MODE] = cv_kw(W_HORIZONTAL_TB);
        if shown == W_CONTENTS { es.cvals[at + X_DISPLAY] = cv_kw(W_NONE); }
    }
    // Only the two-keyword legacy value propagates through the initial
    // justify-items value. Ordinary alignment stays non-inherited.
    if s_kw(es, st, X_JUSTIFY_ITEMS) == W_LEGACY {
        let parent = es.styles[st].parent;
        var v = cv_kw(W_NORMAL);
        if parent >= 0 {
            let up = sv(es, parent, X_JUSTIFY_ITEMS);
            if up.k == CV_KW && up.a == 3.0 { v = up; }
        }
        es.cvals[at + X_JUSTIFY_ITEMS] = v;
    }
    for i in 4 {
        let p = at + X_BORDER_TOP_WIDTH + i;
        let line = at + X_BORDER_TOP_STYLE + i;
        // A nonzero line snaps to at least one device pixel.
        var width = es.cvals[p].a;
        let w = width * es.dpr;
        if w > 0.0 && w != floor(w) {
            let whole = if w < 1.0 { 1.0 } else { floor(w + 0.0001) };
            width = whole / es.dpr;
        }
        let s = es.cvals[line].s;
        if s == W_NONE || s == W_HIDDEN {
            // Typed OM exposes the computed width even when layout uses
            // zero. The style keyword has room for this extra dimension.
            es.cvals[line].a = width;
            es.cvals[p] = cv_px(0.0);
        } else if width != es.cvals[p].a { es.cvals[p] = cv_px(width); }
    }
    style_spaces(es, st);
    if s_kw(es, st, X_OUTLINE_COLOR) == W_AUTO && s_kw(es, st, X_OUTLINE_STYLE) != W_AUTO {
        es.cvals[at + X_OUTLINE_COLOR] = cv_kw(W_CURRENTCOLOR);
    }
    if es.col_any { style_colors(es, st); }
    // The intrinsic lengths on an embedded SVG root inform the parent
    // document's sizing. Its own viewport is the resulting object size.
    if es.nodes[n].ns == 1 && es.nodes[n].name == A_SVG && es.nodes[n].parent == es.doc &&
       es.doc >= 0 && (es.nodes[es.doc].state & NS_DOM_IMAGE) != 0 && es.nodes[n].style == st {
        es.cvals[at + X_WIDTH] = cv_px(es.vw);
        es.cvals[at + X_HEIGHT] = cv_px(es.vh);
    }
    if es.nodes[n].style == st { for t in es.tops { if t == n {
        let p = s_kw(es, st, X_POSITION);
        if p != W_ABSOLUTE && p != W_FIXED { es.cvals[at + X_POSITION] = cv_kw(W_ABSOLUTE); }
        if s_kw(es, st, X_DISPLAY) == W_CONTENTS { es.cvals[at + X_DISPLAY] = cv_kw(W_BLOCK); }
    } } }
    if es.nodes[n].ns == 0 && es.nodes[n].name == A_INPUT_TAG && s_kw(es, st, X_DISPLAY) == W_CONTENTS {
        es.cvals[at + X_DISPLAY] = cv_kw(W_NONE);
    }
    let pos = s_kw(es, st, X_POSITION);
    if pos == W_ABSOLUTE || pos == W_FIXED {
        es.cvals[at + X_FLOAT] = cv_kw(W_NONE);
        let was = s_kw(es, st, X_DISPLAY);
        es.styles[st].was_inline = was == W_INLINE || was == W_INLINE_LIST || was == W_INLINE_ROOT_LIST || was == W_RUBY || was == W_MATH || was == W_INLINE_BLOCK || was == W_INLINE_FLEX || was == W_INLINE_GRID || was == W_INLINE_TABLE || was == W_INLINE_WEBKIT_BOX;
        style_blockify(es, st);
    }
    else {
        if es.anchor_vals { anchor_drop(es, st); }
        if s_kw(es, st, X_FLOAT) != W_NONE { style_blockify(es, st); }
    }
    es.styles[st].ruby_flow = false;
    if es.styles[st].parent < 0 {
        style_blockify(es, st);
        if s_kw(es, st, X_DISPLAY) == W_CONTENTS { es.cvals[at + X_DISPLAY] = cv_kw(W_BLOCK); }
    }
    else {
        var up = es.styles[st].parent;
        if is_part(es, n) && es.nodes[n].style == st { up = part_layout_parent(es, n, up) as i32; }
        while es.styles[up].parent >= 0 && s_kw(es, up, X_DISPLAY) == W_CONTENTS { up = es.styles[up].parent; }
        let pd = s_kw(es, up, X_DISPLAY);
        if pd == W_MATH || pd == W_BLOCK_MATH { es.cvals[at + X_FLOAT] = cv_kw(W_NONE); }
        if pd == W_MATH || pd == W_BLOCK_MATH || pd == W_FLEX || pd == W_INLINE_FLEX || pd == W_GRID || pd == W_INLINE_GRID || pd == W_GRID_LANES || pd == W_INLINE_GRID_LANES { style_blockify(es, st); }
        // An inline that changes writing mode establishes a formatting
        // context of its own. Its contents cannot share the parent's line.
        else if es.cvals[at + X_DISPLAY].s == W_INLINE &&
            es.cvals[at + X_WRITING_MODE].s != s_kw(es, up, X_WRITING_MODE) {
            es.cvals[at + X_DISPLAY] = cv_kw(W_INLINE_BLOCK);
        }
        // A ruby formatting context inlinifies in-flow children. Continue
        // through ordinary inlines, but stop at independent formatting
        // contexts, including blocks converted to inline-blocks here.
        if es.styles[up].ruby_flow && pos != W_ABSOLUTE && pos != W_FIXED && s_kw(es, st, X_FLOAT) == W_NONE {
            let d = s_kw(es, st, X_DISPLAY);
            let to = inline_display(d);
            if to != d { es.cvals[at + X_DISPLAY] = cv_kw(to); }
            es.styles[st].ruby_flow = to == W_INLINE || to == W_INLINE_LIST;
        }
    }
    // the flexible boxes of old, as those of today
    let disp = s_kw(es, st, X_DISPLAY);
    if disp == W_RUBY || disp == W_BLOCK_RUBY || disp == W_RUBY_BASE || disp == W_RUBY_TEXT ||
       disp == W_RUBY_BASE_CONTAINER || disp == W_RUBY_TEXT_CONTAINER { es.styles[st].ruby_flow = true; }
    if disp == W_WEBKIT_BOX || disp == W_INLINE_WEBKIT_BOX {
        let bdir = s_kw(es, st, X_BOX_DIRECTION);
        let back = bdir >= 0 && str_eq_ascii(es, bdir, "reverse");
        var dir = W_ROW;
        if box_vertical(es, st) { dir = W_COLUMN; if back { dir = W_COLUMN_REVERSE; } } else if back { dir = W_ROW_REVERSE; }
        es.cvals[at + X_FLEX_DIRECTION] = cv_kw(dir);
        es.cvals[at + X_FLEX_WRAP] = cv_kw(W_NOWRAP);
        let pk = s_kw(es, st, X_BOX_PACK);
        var how = W_FLEX_START;
        if pk == W_END { how = W_FLEX_END; } else if pk == W_CENTER { how = W_CENTER; } else if pk == W_JUSTIFY { how = W_SPACE_BETWEEN; }
        es.cvals[at + X_JUSTIFY_CONTENT] = cv_kw(how);
        let al = s_kw(es, st, X_BOX_ALIGN);
        how = W_STRETCH;
        if al == W_START { how = W_FLEX_START; } else if al == W_END { how = W_FLEX_END; } else if al == W_CENTER || al == W_BASELINE { how = al; }
        es.cvals[at + X_ALIGN_ITEMS] = cv_kw(how);
    }
    // Single-row selects clip even when an author requests overflow.
    // List boxes use overridable defaults on their logical axes.
    if es.nodes[n].name == A_SELECT && es.nodes[n].ns == 0 && list_rows(es, n) <= 1 && !base_control(es, n) {
        es.cvals[at + X_OVERFLOW_X] = cv_kw(W_CLIP);
        es.cvals[at + X_OVERFLOW_Y] = cv_kw(W_CLIP);
    }
    // visible next to a scrolling axis computes to auto
    let ox = s_kw(es, st, X_OVERFLOW_X);
    let oy = s_kw(es, st, X_OVERFLOW_Y);
    if ox == W_VISIBLE && oy != W_VISIBLE && oy != W_CLIP { es.cvals[at + X_OVERFLOW_X] = cv_kw(W_AUTO); }
    if oy == W_VISIBLE && ox != W_VISIBLE && ox != W_CLIP { es.cvals[at + X_OVERFLOW_Y] = cv_kw(W_AUTO); }
    resolve_parent_alignment(es, st, X_TEXT_ALIGN);
    resolve_parent_alignment(es, st, X_TEXT_ALIGN_LAST);
    let _n = n;
}
fn box_vertical(es: const Es&, st: i64) -> bool { let o = s_kw(es, st, X_BOX_ORIENT); return o >= 0 && (str_eq_ascii(es, o, "vertical") || str_eq_ascii(es, o, "block-axis")); }
// A positive limit counts lines. Auto (-1) uses the available block
// size instead. Zero disables clamping for this formatting context.
fn line_clamp(es: Es&, st: i64) -> i64 {
    let cont = s_kw(es, st, X_CONTINUE);
    if cont == W_NORMAL { return 0; }
    let d = s_kw(es, st, X_DISPLAY);
    if d == W_WEBKIT_BOX || d == W_INLINE_WEBKIT_BOX {
        if !box_vertical(es, st) { return 0; }
    } else if str_eq_ascii(es, cont, "-webkit-legacy") { return 0; }
    if sv(es, st, X_MAX_LINES).k != CV_NUM { return -1; }
    return min(s_num(es, st, X_MAX_LINES, 0.0), 1.0e9) as! i64;
}
fn inline_display(d: i64) -> i64 {
    if d == W_BLOCK || d == W_FLOW_ROOT { return W_INLINE_BLOCK; }
    if d == W_FLEX { return W_INLINE_FLEX; }
    if d == W_GRID { return W_INLINE_GRID; }
    if d == W_GRID_LANES { return W_INLINE_GRID_LANES; }
    if d == W_TABLE { return W_INLINE_TABLE; }
    if d == W_BLOCK_RUBY { return W_RUBY; }
    if d == W_BLOCK_MATH { return W_MATH; }
    if d == W_LIST_ITEM { return W_INLINE_LIST; }
    if d == W_ROOT_LIST { return W_INLINE_ROOT_LIST; }
    return d;
}
fn style_blockify(es: Es&, st: i64) {
    let d = s_kw(es, st, X_DISPLAY);
    var to = d;
    if d == W_INLINE || d == W_RUBY_BASE || d == W_RUBY_TEXT || d == W_INLINE_BLOCK || d == W_TABLE_CELL || d == W_TABLE_ROW || d == W_TABLE_CAPTION || d == W_TABLE_ROW_GROUP || d == W_TABLE_HEADER_GROUP || d == W_TABLE_FOOTER_GROUP || d == W_TABLE_COLUMN || d == W_TABLE_COLUMN_GROUP { to = W_BLOCK; }
    else if d == W_RUBY { to = W_BLOCK_RUBY; }
    else if d == W_MATH { to = W_BLOCK_MATH; }
    else if d == W_INLINE_LIST { to = W_LIST_ITEM; }
    else if d == W_INLINE_ROOT_LIST { to = W_ROOT_LIST; }
    else if d == W_INLINE_FLEX { to = W_FLEX; }
    else if d == W_INLINE_GRID { to = W_GRID; }
    else if d == W_INLINE_GRID_LANES { to = W_GRID_LANES; }
    else if d == W_INLINE_WEBKIT_BOX { to = W_WEBKIT_BOX; }
    else if d == W_INLINE_TABLE { to = W_TABLE; }
    if to != d { es.cvals[es.styles[st].values + X_DISPLAY] = cv_kw(to); }
}
// What open-quote and the like are: -1 for nothing.
fn css_quote(es: Es&, st: i64, w: i64) -> i64 {
    let open = str_eq_ascii(es, w, "open-quote");
    let close = str_eq_ascii(es, w, "close-quote");
    if str_eq_ascii(es, w, "no-open-quote") { es.quote_at += 1; return -1; }
    if str_eq_ascii(es, w, "no-close-quote") { es.quote_at = max(0, es.quote_at - 1); return -1; }
    if !open && !close { return -1; }
    if close { if es.quote_at == 0 { return -1; } es.quote_at -= 1; }
    let at = es.quote_at;
    if open { es.quote_at += 1; }
    let v = sv(es, st, X_QUOTES);
    if v.k == CV_KW && v.s == W_NONE { return -1; }
    if v.k == CV_STR {
        let s = es.strs[v.s];
        let m = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        let n = (es.vt.len - m) / 2;
        var r: i64 = -1;
        if n > 0 {
            var k = min(at, n - 1) * 2;
            if close { k += 1; }
            if es.vt[m + k].t == VT_STR { r = es.vt[m + k].s; }
        }
        es.vt.resize(m);
        return r;
    }
    var c: i64 = 0x201C;
    if at > 0 { c = 0x2018; }
    if close { c += 1; }
    let u0 = es.units.len;
    es.units.push(c as! u16);
    return str_from_tail(es, u0);
}
// A `content` value as text: strings and attr(), concatenated. -1 for none.
fn css_content(es: Es&, st: i64, n: i64) -> i64 {
    let v = sv(es, st, X_CONTENT);
    if v.k == CV_KW { return css_quote(es, st, v.s); }
    if v.k != CV_STR { return -1; }
    let mark = es.vt.len;
    let s = es.strs[v.s];
    css_tokens(es, s.start, s.start + s.len);
    let u0 = es.units.len;
    var parts: i64[>..] = [];
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_STR { parts.push(t.s); }
        else if t.t == VT_FUNC && str_eq_ascii(es, t.s, "attr") {
            var sp = SelP { pos: t.lo, end: t.hi };
            sp_ws(es, sp);
            let a = sp_ident(es, sp, true);
            if a >= 0 { let x = attr_get_ns0(es, attrs_of(es, n), a); if x >= 0 { parts.push(x); } }
        }
        else if t.t == VT_FUNC && (str_eq_ascii(es, t.s, "counter") || str_eq_ascii(es, t.s, "counters")) { let x = cnt_text(es, t); parts.push(x); }
        else if t.t == VT_IDENT { let x = css_quote(es, st, t.s); if x >= 0 { parts.push(x); } }
        else if t.t == VT_CHAR && t.s == '/' { break; }
    }
    es.vt.resize(mark);
    let _u = u0;
    let u1 = es.units.len;
    for p in parts { units_add(es, p); }
    return str_from_tail(es, u1);
}

// ------------------------------------------------------------ serialization
fn units_num(es: Es&, x: f64) {
    // Use six significant digits. Round exact
    // midpoints to even, independent of the sign of the coordinate.
    let m = abs_f(x);
    if m < 1000000.0 && m == floor(m) { num_to_units(es.units, x, es.buf); return; }
    if m - m != 0.0 { num_to_units(es.units, x, es.buf); return; }
    if m < 0.0001 || m >= 999999.5 {
        var digs: u8[>..] = [];
        let e = rounded_digits(m, 6, digs, true);
        if x < 0.0 { es.units.push(45); }
        if e == -4 { units_ascii(es, "0.0001"); return; }
        while digs.len > 1 && digs[digs.len - 1] == 48 { digs.pop(); }
        es.units.push(digs[0] as u16);
        if digs.len > 1 {
            es.units.push(46);
            for i in 1..digs.len { es.units.push(digs[i] as u16); }
        }
        units_ascii(es, if e < 0 { "e-" } else { "e+" });
        let exp = if e < 0 { -e } else { e };
        if exp < 10 { es.units.push(48); }
        num_to_units(es.units, exp as f64, es.buf);
        return;
    }
    var k = 1000000.0;
    if m < 0.001 { k = 1000000000.0; }
    else if m < 0.01 { k = 100000000.0; }
    else if m < 0.1 { k = 10000000.0; }
    else if m >= 1.0 {
        if m < 10.0 { k = 100000.0; }
        else if m < 100.0 { k = 10000.0; }
        else if m < 1000.0 { k = 1000.0; }
        else if m < 10000.0 { k = 100.0; }
        else if m < 100000.0 { k = 10.0; }
        else { k = 1.0; }
    }
    let scaled = m * k;
    let low = floor(scaled);
    let part = scaled - low;
    var up = part > 0.5;
    if part == 0.5 {
        // Multiplication can itself round to a midpoint. Split the mantissa
        // so each product by k (at most 21 significant bits) is exact, then compare the
        // remaining digits. An actual tie goes to the even integer.
        let hi = f64_from((f64_bits(m) >> 27) << 27);
        let tail = (m - hi) * k;
        let need = scaled - hi * k;
        up = tail > need || (tail == need && ((low as! i64) & 1) != 0);
    }
    let r = (if x < 0.0 { -1.0 } else { 1.0 }) * (if up { low + 1.0 } else { low }) / k;
    num_to_units(es.units, r, es.buf);
}
fn css_units_color(es: Es&, c: i64) {
    let a = c & 255;
    if a == 255 { units_ascii(es, "rgb("); } else { units_ascii(es, "rgba("); }
    units_num(es, ((c >> 24) & 255) as f64); units_ascii(es, ", ");
    units_num(es, ((c >> 16) & 255) as f64); units_ascii(es, ", ");
    units_num(es, ((c >> 8) & 255) as f64);
    if a != 255 { units_ascii(es, ", "); 
        var x = floor((a as f64) / 255.0 * 100.0 + 0.5) / 100.0;
        if css_byte(x * 255.0) != a { x = floor((a as f64) / 255.0 * 1000.0 + 0.5) / 1000.0; }
        units_num(es, x);
    }
    units_ascii(es, ")");
}
// Text of a computed value.
fn css_motion_text(es: Es&, st: i64, p: i64) -> i64 {
    if p == X_LINE_HEIGHT && sv(es, st, p).k == CV_NUM {
        let start = es.units.len;
        units_num(es, sv(es, st, p).a);
        return str_from_tail(es, start);
    }
    return css_value_text(es, st, p);
}
fn css_value_text(es: Es&, st: i64, p: i64) -> i64 {
    return css_longhand_text(es, st, p, sv(es, st, p));
}
fn css_longhand_text(es: Es&, st: i64, p: i64, value: CVal) -> i64 {
    var v = value;
    // Both CSSOM and animation sampling need the computed path below
    // any animation overlay. Keep the attribute raw until a read.
    if p == X_D && v.k == CV_STR && v.a == 1.0 {
        let s = es.strs[v.s];
        let u = es.units.len;
        units_ascii(es, "path(\"");
        let mark = es.units.len;
        path_data(es, s.start, s.start + s.len, false, true);
        if es.units.len == mark { es.units.resize(u); return W_NONE; }
        units_ascii(es, "\")");
        return str_from_tail(es, u);
    }
    if v.k == CV_STR { return v.s; }
    let z = st_zoom(es, st);
    if v.k == CV_LEN { if p == X_FONT_SIZE { v.a = min(10000.0, v.a); } v.a = v.a / z; }
    let indent = if p == X_TEXT_INDENT { indent_flags(v) } else { 0 };
    if indent != 0 && v.k == CV_LEN { v.s = v.s & 1; }
    if p == X_BORDER_SPACING {
        var y = sv(es, st, X_BORDER_SPACING_Y);
        y.a = y.a / z;
        let u0 = es.units.len;
        units_num(es, v.a); units_ascii(es, "px");
        if y.a != v.a { units_ascii(es, " "); units_num(es, y.a); units_ascii(es, "px"); }
        return str_from_tail(es, u0);
    }
    if v.k == CV_KW && css_aligns(p) {
        if v.s == W_FLEX_START { v.s = W_FLOW_START as i32; }
        else if v.s == W_FLEX_END { v.s = W_FLOW_END as i32; }
        if v.a == 0.0 { return v.s; }
        let u0 = es.units.len;
        if v.a == 1.0 { units_ascii(es, "safe "); } else if v.a == 2.0 { units_ascii(es, "unsafe "); } else { units_ascii(es, "legacy "); }
        let w = es.strs[v.s];
        for i in w.len { es.units.push(es.units[w.start + i]); }
        return str_from_tail(es, u0);
    }
    if p == X_TEXT_DECORATION_LINE && v.k == CV_KW && v.a > 0.0 {
        let u0 = es.units.len;
        let l = v.a as! i64;
        for i in 6 {
            if (l & (1 << i)) == 0 { continue; }
            if es.units.len > u0 { units_ascii(es, " "); }
            if i == 0 { units_ascii(es, "underline"); } else if i == 1 { units_ascii(es, "overline"); } else if i == 2 { units_ascii(es, "line-through"); } else if i == 3 { units_ascii(es, "blink"); } else if i == 4 { units_ascii(es, "spelling-error"); } else { units_ascii(es, "grammar-error"); }
        }
        return str_from_tail(es, u0);
    }
    if v.k == CV_KW && !(v.s == W_CURRENTCOLOR) { return v.s; }
    let u0 = es.units.len;
    if v.k == CV_COLOR { css_units_color(es, cv_rgba(v)); }
    else if v.k == CV_KW { css_units_color(es, if p == X_COLOR { 0 } else { s_color_own(es, st) }); }
    else if v.k == CV_NUM {
        if p == X_LINE_HEIGHT { units_num(es, v.a * s_fs(es, st) / z); units_ascii(es, "px"); }
        else if p == X_MAX_LINES && v.b == 1.0 { units_num(es, v.a); units_ascii(es, " auto"); }
        else if css_whole(p) { num_to_units(es.units, v.a, es.buf); }
        else if p == X_OPACITY { units_num(es, (v.a as f32) as f64); }
        else { units_num(es, v.a); }
    }
    else if v.k == CV_LEN {
        if v.b == 0.0 && v.s == 1 && v.a == 0.0 { units_ascii(es, "0%"); }
        else if v.b == 0.0 && (v.s != 1 || p != X_VERTICAL_ALIGN && p != X_FLEX_BASIS && p != X_TEXT_INDENT) { units_num(es, css_finite(v.a)); units_ascii(es, "px"); }
        else if v.a == 0.0 { units_num(es, (v.b as f32) as f64); units_ascii(es, "%"); }
        else { units_ascii(es, "calc("); units_num(es, v.b); if v.a < 0.0 { units_ascii(es, "% - "); units_num(es, 0.0 - v.a); } else { units_ascii(es, "% + "); units_num(es, v.a); } units_ascii(es, "px)"); }
    }
    else if v.k == CV_CALC || v.k == CV_SIZE || v.k == CV_ANCHOR {
        if indent == 0 { return v.s; }
        units_add(es, v.s);
    }
    if (indent & INDENT_HANGING) != 0 { units_ascii(es, " hanging"); }
    if (indent & INDENT_EACH_LINE) != 0 { units_ascii(es, " each-line"); }
    return str_from_tail(es, u0);
}

// ------------------------------------------------ CSS random() & random-item()
const MAX_RANDOM_BASE: f64 = 0.999999;

fn css_span_has_random(es: const Es&, lo: i64, hi: i64) -> bool {
    return units_have(es, lo, hi, "random(");
}
fn css_has_random(es: const Es&, s: i64) -> bool {
    if s < 0 { return false; }
    let x = es.strs[s];
    return units_have(es, x.start, x.start + x.len, "random(");
}
fn css_has_random_any(es: const Es&, s: i64) -> bool {
    if s < 0 { return false; }
    let x = es.strs[s];
    return units_have(es, x.start, x.start + x.len, "random(") || units_have(es, x.start, x.start + x.len, "random-item(");
}
fn css_prefix_ascii(es: Es&, pfx: const u8[:], s: i64) -> i64 {
    let u0 = es.units.len;
    units_ascii(es, pfx);
    units_add(es, s);
    return intern(es, str_from_tail(es, u0));
}
fn css_units_ident(es: Es&, s: i64) {
    let x = es.strs[s];
    for i in x.len {
        let c = es.units[x.start + i] as i64;
        if c == 0 { es.units.push(0xFFFD); continue; }
        if (c >= 1 && c <= 31) || c == 127 || (i == 0 && c >= '0' && c <= '9') || (i == 1 && c >= '0' && c <= '9' && es.units[x.start] as i64 == '-') {
            es.units.push('\\' as u16);
            var h: u8[8] = [0; 8];
            var hn: i64 = 0;
            var v = c;
            if v == 0 { h[0] = '0' as u8; hn = 1; }
            while v > 0 && hn < 8 {
                let d = v & 15;
                h[hn] = (if d < 10 { '0' + d } else { 'a' + d - 10 }) as u8;
                hn += 1;
                v = v >> 4;
            }
            for k in hn { es.units.push(h[hn - 1 - k] as u16); }
            es.units.push(' ' as u16);
            continue;
        }
        if i == 0 && c == '-' && x.len == 1 { es.units.push('\\' as u16); es.units.push('-' as u16); continue; }
        if c >= 128 || c == '-' || c == '_' || (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') {
            es.units.push(c as u16);
        } else {
            es.units.push('\\' as u16);
            es.units.push(c as u16);
        }
    }
}
fn units_rand_fixed(es: Es&, b0: f64) {
    if b0 != b0 { units_ascii(es, "0"); return; }
    var b = b0;
    if b < 0.0 { b = 0.0; }
    if b > MAX_RANDOM_BASE { b = MAX_RANDOM_BASE; }
    if b == 0.0 { units_ascii(es, "0"); return; }
    if b < 0.0001 {
        let micro = floor(b * 1000000.0 + 0.5) as! i64;
        if micro <= 0 { units_ascii(es, "0"); return; }
        units_ascii(es, "0.");
        var digs: u16[6] = [48; 6];
        var v = micro;
        for i in 6 { digs[5 - i] = (48 + (v % 10)) as u16; v = v / 10; }
        var last: i64 = 5;
        while last > 0 && digs[last] == 48 { last -= 1; }
        for i in (last + 1) { es.units.push(digs[i]); }
        return;
    }
    units_num(es, b);
}
fn css_random_canon_prop(es: Es&, name: i64) -> i64 {
    if name < 0 { return atom(es, "all"); }
    let x = es.strs[name];
    if x.len >= 2 && es.units[x.start] as i64 == '-' && es.units[x.start + 1] as i64 == '-' { return name; }
    let lo = intern(es, str_lower_ascii(es, name));
    if str_eq_ascii(es, lo, "word-wrap") { return atom(es, "overflow-wrap"); }
    if str_eq_ascii(es, lo, "grid-row-gap") { return atom(es, "row-gap"); }
    if str_eq_ascii(es, lo, "grid-column-gap") { return atom(es, "column-gap"); }
    if str_eq_ascii(es, lo, "grid-gap") { return atom(es, "gap"); }
    if str_eq_ascii(es, lo, "font-stretch") { return atom(es, "font-width"); }
    if str_eq_ascii(es, lo, "-webkit-logical-height") { return atom(es, "block-size"); }
    if str_eq_ascii(es, lo, "-webkit-logical-width") { return atom(es, "inline-size"); }
    if str_eq_ascii(es, lo, "-webkit-min-logical-height") { return atom(es, "min-block-size"); }
    if str_eq_ascii(es, lo, "-webkit-min-logical-width") { return atom(es, "min-inline-size"); }
    if str_eq_ascii(es, lo, "-webkit-max-logical-height") { return atom(es, "max-block-size"); }
    if str_eq_ascii(es, lo, "-webkit-max-logical-width") { return atom(es, "max-inline-size"); }
    if str_eq_ascii(es, lo, "-webkit-margin-before") { return atom(es, "margin-block-start"); }
    if str_eq_ascii(es, lo, "-webkit-margin-after") { return atom(es, "margin-block-end"); }
    if str_eq_ascii(es, lo, "-webkit-margin-start") { return atom(es, "margin-inline-start"); }
    if str_eq_ascii(es, lo, "-webkit-margin-end") { return atom(es, "margin-inline-end"); }
    if str_eq_ascii(es, lo, "-webkit-padding-before") { return atom(es, "padding-block-start"); }
    if str_eq_ascii(es, lo, "-webkit-padding-after") { return atom(es, "padding-block-end"); }
    if str_eq_ascii(es, lo, "-webkit-padding-start") { return atom(es, "padding-inline-start"); }
    if str_eq_ascii(es, lo, "-webkit-padding-end") { return atom(es, "padding-inline-end"); }
    if str_eq_ascii(es, lo, "-webkit-text-combine") { return atom(es, "text-combine-upright"); }
    if str_eq_ascii(es, lo, "-webkit-column-break-after") { return atom(es, "break-after"); }
    if str_eq_ascii(es, lo, "-webkit-column-break-before") { return atom(es, "break-before"); }
    if str_eq_ascii(es, lo, "-webkit-column-break-inside") { return atom(es, "break-inside"); }
    if str_starts_ascii(es, lo, "-webkit-") {
        let sx = es.strs[lo];
        if sx.len > 8 {
            let un = intern(es, css_text(es, sx.start + 8, sx.start + sx.len));
            if dict_or(es.css_ids, un, -1) >= 0 || dict_or(es.css_short, un, 0) > 0 || str_starts_ascii(es, un, "animation") || str_starts_ascii(es, un, "transition") || str_starts_ascii(es, un, "mask") || str_starts_ascii(es, un, "column") || str_starts_ascii(es, un, "flex") || str_starts_ascii(es, un, "align") || str_starts_ascii(es, un, "justify") || str_starts_ascii(es, un, "border") || str_starts_ascii(es, un, "background") || str_starts_ascii(es, un, "transform") || str_starts_ascii(es, un, "perspective") || str_starts_ascii(es, un, "shape") || str_starts_ascii(es, un, "text-emphasis") || str_starts_ascii(es, un, "backface") || str_starts_ascii(es, un, "box-") || str_starts_ascii(es, un, "clip-") || str_starts_ascii(es, un, "filter") || str_starts_ascii(es, un, "font-feature") || str_starts_ascii(es, un, "hyphenate") || str_starts_ascii(es, un, "line-break") || str_starts_ascii(es, un, "opacity") || str_starts_ascii(es, un, "order") || str_starts_ascii(es, un, "print-") || str_starts_ascii(es, un, "ruby-") || str_starts_ascii(es, un, "user-") || str_starts_ascii(es, un, "writing-") || str_starts_ascii(es, un, "appearance") {
                return un;
            }
        }
    }
    if str_starts_ascii(es, lo, "-epub-") {
        let sx = es.strs[lo];
        if sx.len > 6 { return intern(es, css_text(es, sx.start + 6, sx.start + sx.len)); }
    }
    return lo;
}
fn css_tok_raw_ident(es: Es&, t: VTok) -> i64 {
    var sp = SelP { pos: t.lo, end: t.hi };
    return sp_ident(es, sp, false);
}
fn css_is_dashed_tok(es: Es&, t: VTok) -> bool {
    if t.t != VT_IDENT { return false; }
    let s = css_tok_raw_ident(es, t);
    if s < 0 { return false; }
    let x = es.strs[s];
    return x.len >= 2 && es.units[x.start] as i64 == '-' && es.units[x.start + 1] as i64 == '-';
}
fn css_is_ua_tok(es: Es&, t: VTok) -> bool {
    if t.t != VT_IDENT { return false; }
    let s = css_tok_raw_ident(es, t);
    if s < 0 { return false; }
    let x = es.strs[s];
    return x.len > 3 && es.units[x.start] as i64 == 'u' && es.units[x.start + 1] as i64 == 'a' && es.units[x.start + 2] as i64 == '-';
}
fn css_random_is_opt_tok(es: Es&, t: VTok) -> bool {
    if t.t != VT_IDENT { return false; }
    if str_eq_ascii(es, t.s, "auto") || str_eq_ascii(es, t.s, "fixed") || str_eq_ascii(es, t.s, "element-scoped") || str_eq_ascii(es, t.s, "property-scoped") || str_eq_ascii(es, t.s, "property-index-scoped") { return true; }
    return css_is_dashed_tok(es, t) || css_is_ua_tok(es, t);
}
recursive fn css_random_opts_valid(es: Es&, lo: i64, hi: i64) -> bool {
    let n = hi - lo;
    if n <= 0 { return false; }
    let t0 = es.vt[lo];
    if t0.t != VT_IDENT { return false; }
    if str_eq_ascii(es, t0.s, "auto") { return n == 1; }
    if str_eq_ascii(es, t0.s, "fixed") {
        if n != 2 { return false; }
        let t1 = es.vt[lo + 1];
        if t1.t == VT_NUM { return t1.a >= 0.0 && t1.a <= 1.0; }
        if t1.t == VT_FUNC && css_is_math(es, t1.s) { return cq_dimension(es, t1) == CQ_NUMBER; }
        return false;
    }
    if n > 3 { return false; }
    var has_dash = false;
    var has_elem = false;
    var has_prop = false;
    for i in lo..hi {
        let t = es.vt[i];
        if t.t != VT_IDENT { return false; }
        if str_eq_ascii(es, t.s, "element-scoped") {
            if has_elem { return false; }
            has_elem = true;
        } else if str_eq_ascii(es, t.s, "property-scoped") || str_eq_ascii(es, t.s, "property-index-scoped") || css_is_ua_tok(es, t) {
            if has_prop { return false; }
            has_prop = true;
        } else if css_is_dashed_tok(es, t) {
            if has_dash { return false; }
            has_dash = true;
        } else {
            return false;
        }
    }
    return has_dash || has_elem || has_prop;
}
fn css_random_base(es: Es&, node0: i64, pe0: i64, elem_scoped: bool, dashed: i64, ua: i64) -> f64 {
    if elem_scoped { es.node_dependent = true; }
    let node = if es.rand_hyp_node < 0 { es.rand_hyp_node } else { node0 };
    let pe = if es.rand_hyp_node < 0 { 0 } else { pe0 };
    let doc = if node >= 0 && node < es.nodes.len { node_outer_root(es, node) } else { es.doc };
    let elem = if elem_scoped { node } else { -1 };
    let pe_k = if elem_scoped { pe } else { 0 };
    let u0 = es.units.len;
    num_to_units(es.units, doc as f64, es.buf);
    es.units.push(0);
    num_to_units(es.units, elem as f64, es.buf);
    es.units.push(0);
    num_to_units(es.units, pe_k as f64, es.buf);
    es.units.push(0);
    if dashed >= 0 { units_add(es, dashed); }
    es.units.push(0);
    if ua >= 0 { units_add(es, ua); }
    let key = intern(es, str_from_tail(es, u0));
    let hit = es.rand_cache.get(key);
    if hit { return hit; }
    var b = xorshift(es);
    if b < 0.0 { b = 0.0; }
    if b > MAX_RANDOM_BASE { b = MAX_RANDOM_BASE; }
    es.rand_cache.insert(key, b);
    return b;
}
fn css_random_eval_num(b0: f64, mn: f64, mx: f64, step: f64, has_step: bool) -> f64 {
    let nan = 0.0 / 0.0;
    if b0 != b0 || mn != mn || mx != mx || (has_step && step != step) { return nan; }
    var b = b0;
    if b < 0.0 { b = 0.0; }
    if b > MAX_RANDOM_BASE { b = MAX_RANDOM_BASE; }
    if mx <= mn { return mn; }
    let span = mx - mn;
    if !num_is_finite(span) { return nan; }
    if !has_step || step <= 0.0 { return mn + b * span; }
    let n = floor(span / step);
    if n <= 0.0 { return mn; }
    if !num_is_finite(n) { return mn + b * span; }
    var k = floor(b * (n + 1.0));
    if k > n { k = n; }
    if k < 0.0 { k = 0.0; }
    return mn + k * step;
}
recursive fn css_random_eval_tok(es: Es&, t: VTok, fs: f64, base: f64) -> f64 {
    let turn = es.calc_turn;
    es.calc_turn = false;
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    var s0: i64[5] = [0; 5];
    var s1: i64[5] = [0; 5];
    var segs: i64 = 0;
    var cur = mark;
    for i in mark..end {
        if es.vt[i].t == VT_CHAR && es.vt[i].s == ',' {
            if segs < 5 { s0[segs] = cur; s1[segs] = i; }
            segs += 1;
            cur = i + 1;
        }
    }
    if segs < 5 { s0[segs] = cur; s1[segs] = end; }
    segs += 1;
    var arg0: i64 = 0;
    var is_fixed = false;
    var b = 0.0;
    var elem_scoped = false;
    var dashed: i64 = -1;
    var ua: i64 = -1;
    if segs >= 3 && s0[0] < s1[0] && css_random_is_opt_tok(es, es.vt[s0[0]]) {
        arg0 = 1;
        let t0 = es.vt[s0[0]];
        if str_eq_ascii(es, t0.s, "fixed") {
            is_fixed = true;
            if s0[0] + 1 < s1[0] {
                let ft = es.vt[s0[0] + 1];
                let saved_turn = es.calc_turn;
                b = css_calc_tok(es, ft, fs, 1.0);
                es.calc_turn = saved_turn;
            }
        } else if str_eq_ascii(es, t0.s, "auto") {
            elem_scoped = true;
        } else {
            for k in s0[0]..s1[0] {
                let tk = es.vt[k];
                if str_eq_ascii(es, tk.s, "element-scoped") { elem_scoped = true; }
                else if css_is_ua_tok(es, tk) { ua = css_tok_raw_ident(es, tk); }
                else if css_is_dashed_tok(es, tk) { dashed = css_tok_raw_ident(es, tk); }
            }
        }
    } else {
        elem_scoped = true;
    }
    if !is_fixed {
        let nd = if es.rand_hyp_node < 0 { es.rand_hyp_node } else if es.cx_node >= 0 { es.cx_node } else { es.sub_node };
        b = css_random_base(es, nd, es.rand_pe, elem_scoped, dashed, ua);
    }
    let nargs = segs - arg0;
    var mn = 0.0;
    var mx = 0.0;
    var step = 0.0;
    let has_step = nargs >= 3;
    if nargs >= 2 {
        let v0, _k0 = css_calc_sum(es, s0[arg0], s1[arg0], fs, base);
        let v1, _k1 = css_calc_sum(es, s0[arg0 + 1], s1[arg0 + 1], fs, base);
        mn = v0;
        mx = v1;
        if has_step {
            let v2, _k2 = css_calc_sum(es, s0[arg0 + 2], s1[arg0 + 2], fs, base);
            step = v2;
        }
    }
    es.vt.resize(mark);
    let angle = es.calc_turn;
    es.calc_turn = turn || angle;
    return css_random_eval_num(b, mn, mx, step, has_step);
}
fn css_find_random(es: const Es&, lo: i64, hi: i64) -> i64 {
    var i = lo;
    while i < hi {
        let c = es.units[i] as i64;
        if c == '"' || c == '\'' {
            i += 1;
            while i < hi && es.units[i] as i64 != c {
                if es.units[i] as i64 == '\\' { i += 1; }
                i += 1;
            }
            i += 1;
            continue;
        }
        if c == '/' && i + 1 < hi && es.units[i + 1] as i64 == '*' {
            i += 2;
            while i + 1 < hi && !(es.units[i] as i64 == '*' && es.units[i + 1] as i64 == '/') { i += 1; }
            i += 2;
            continue;
        }
        if (c == 'r' || c == 'R') && i + 7 <= hi && es.units[i + 6] as i64 == '(' && css_is(es.units[i..(i + 6)], "random") {
            let prev = if i > lo { es.units[i - 1] as i64 } else { 0 };
            if i == lo || !is_css_ident(prev) { return i; }
        }
        i += 1;
    }
    return -1;
}
fn css_random_canon(es: Es&, s0: i64, prop: i64, idx: i64&) -> i64, bool {
    var cur = s0;
    var pos: i64 = 0;
    for iter in 256 {
        let st = es.strs[cur];
        let hi = st.start + st.len;
        let at = css_find_random(es, st.start + pos, hi);
        if at < 0 { return cur, true; }
        let open = at + 7;
        let close = css_scan(es, open, hi, ')', -1, -1);
        if close >= hi { return -1, false; }
        var c0: i64[5] = [0; 5];
        var c1: i64[5] = [0; 5];
        var segs: i64 = 0;
        var p = open;
        var depth: i64 = 0;
        var i = open;
        while i < close {
            let ch = es.units[i] as i64;
            if ch == '"' || ch == '\'' {
                i += 1;
                while i < close && es.units[i] as i64 != ch {
                    if es.units[i] as i64 == '\\' { i += 1; }
                    i += 1;
                }
                i += 1;
                continue;
            }
            if ch == '(' || ch == '[' || ch == '{' { depth += 1; }
            else if (ch == ')' || ch == ']' || ch == '}') && depth > 0 { depth -= 1; }
            else if ch == ',' && depth == 0 {
                if segs < 5 { c0[segs] = p; c1[segs] = i; }
                segs += 1;
                p = i + 1;
            }
            i += 1;
        }
        if segs < 5 { c0[segs] = p; c1[segs] = close; }
        segs += 1;
        if segs < 2 || segs > 4 { return -1, false; }
        for j in segs {
            if css_skip(es, c0[j], c1[j]) >= c1[j] { return -1, false; }
        }
        let mark = es.vt.len;
        css_tokens(es, c0[0], c1[0]);
        let end = es.vt.len;
        let has_opt = end > mark && css_random_is_opt_tok(es, es.vt[mark]);
        if has_opt {
            if segs < 3 || segs > 4 || !css_random_opts_valid(es, mark, end) {
                es.vt.resize(mark);
                return -1, false;
            }
        } else {
            if segs < 2 || segs > 3 {
                es.vt.resize(mark);
                return -1, false;
            }
        }
        idx += 1;
        let my_idx = idx;
        if has_opt && str_eq_ascii(es, es.vt[mark].s, "fixed") {
            es.vt.resize(mark);
            pos = open - st.start;
            continue;
        }
        var elem_scoped = false;
        var dashed: i64 = -1;
        var ua_mode: i64 = 0; // 0 none, 1 prop, 2 prop-idx, 3 explicit ua
        var ua_explicit: i64 = -1;
        if !has_opt || str_eq_ascii(es, es.vt[mark].s, "auto") {
            elem_scoped = true;
            ua_mode = 2;
        } else {
            for k in mark..end {
                let tk = es.vt[k];
                if str_eq_ascii(es, tk.s, "element-scoped") { elem_scoped = true; }
                else if str_eq_ascii(es, tk.s, "property-scoped") { ua_mode = 1; }
                else if str_eq_ascii(es, tk.s, "property-index-scoped") { ua_mode = 2; }
                else if css_is_ua_tok(es, tk) { ua_mode = 3; ua_explicit = css_tok_raw_ident(es, tk); }
                else if css_is_dashed_tok(es, tk) { dashed = css_tok_raw_ident(es, tk); }
            }
        }
        es.vt.resize(mark);
        let u0 = es.units.len;
        for k in st.start..open { es.units.push(es.units[k]); }
        var wrote = false;
        if dashed >= 0 {
            css_units_ident(es, dashed);
            wrote = true;
        }
        if elem_scoped {
            if wrote { es.units.push(' ' as u16); }
            units_ascii(es, "element-scoped");
            wrote = true;
        }
        if ua_mode == 1 {
            if wrote { es.units.push(' ' as u16); }
            units_ascii(es, "ua-");
            css_units_ident(es, prop);
            wrote = true;
        } else if ua_mode == 2 {
            if wrote { es.units.push(' ' as u16); }
            units_ascii(es, "ua-");
            css_units_ident(es, prop);
            es.units.push('-' as u16);
            num_to_units(es.units, my_idx as f64, es.buf);
            wrote = true;
        } else if ua_mode == 3 && ua_explicit >= 0 {
            if wrote { es.units.push(' ' as u16); }
            css_units_ident(es, ua_explicit);
            wrote = true;
        }
        let next_pos = es.units.len - u0;
        if !has_opt {
            units_ascii(es, ", ");
            for k in open..hi { es.units.push(es.units[k]); }
        } else {
            for k in c1[0]..hi { es.units.push(es.units[k]); }
        }
        cur = str_from_tail(es, u0);
        pos = next_pos;
    }
    return cur, true;
}
fn css_random_fix_expr(es: Es&, st: i64, s0: i64) -> i64 {
    let prev_node = es.cx_node;
    let prev_st = es.cx_st;
    let prev_lh = es.cx_lh;
    let prev_zoom = es.cx_zoom;
    var fs = 16.0;
    es.cx_st = st;
    es.cx_lh = st;
    es.cx_zoom = 1.0;
    if st >= 0 {
        es.cx_node = es.styles[st].node;
        fs = s_fs(es, st) / st_zoom(es, st);
    }
    var cur = s0;
    var pos: i64 = 0;
    for iter in 256 {
        let sx = es.strs[cur];
        let hi = sx.start + sx.len;
        let at = css_find_random(es, sx.start + pos, hi);
        if at < 0 { break; }
        let open = at + 7;
        let close = css_scan(es, open, hi, ')', -1, -1);
        if close >= hi { break; }
        var has_pct = false;
        for k in open..close { if es.units[k] as i64 == '%' { has_pct = true; break; } }
        let rtok = VTok { t: VT_FUNC, s: atom(es, "random"), lo: open, hi: close };
        if !has_pct {
            let dim = cq_dimension(es, rtok);
            let val = css_random_eval_tok(es, rtok, fs, 0.0);
            if dim == CQ_NUMBER || dim == CQ_LENGTH || dim == CQ_ANGLE || dim == CQ_TIME {
                let u0 = es.units.len;
                for k in sx.start..at { es.units.push(es.units[k]); }
                units_num(es, if dim == CQ_LENGTH { css_finite(val) } else { css_finite_num(val) });
                if dim == CQ_LENGTH { units_ascii(es, "px"); }
                else if dim == CQ_ANGLE { units_ascii(es, "deg"); }
                else if dim == CQ_TIME { units_ascii(es, "s"); }
                let next_pos = es.units.len - u0;
                for k in (close + 1)..hi { es.units.push(es.units[k]); }
                cur = str_from_tail(es, u0);
                pos = next_pos;
                continue;
            }
        }
        // Has unresolvable %: find segment 0 and rewrite option to `fixed <b_clamped>`.
        var comma = open;
        var depth: i64 = 0;
        while comma < close {
            let ch = es.units[comma] as i64;
            if ch == '(' || ch == '[' || ch == '{' { depth += 1; }
            else if (ch == ')' || ch == ']' || ch == '}') && depth > 0 { depth -= 1; }
            else if ch == ',' && depth == 0 { break; }
            comma += 1;
        }
        let mark = es.vt.len;
        css_tokens(es, open, comma);
        let end = es.vt.len;
        var is_opt = end > mark && css_random_is_opt_tok(es, es.vt[mark]);
        var b = 0.0;
        if is_opt && str_eq_ascii(es, es.vt[mark].s, "fixed") {
            if mark + 1 < end { b = css_calc_tok(es, es.vt[mark + 1], fs, 1.0); }
        } else {
            var elem_scoped = !is_opt;
            var dashed: i64 = -1;
            var ua: i64 = -1;
            if is_opt {
                if str_eq_ascii(es, es.vt[mark].s, "auto") { elem_scoped = true; }
                else {
                    for k in mark..end {
                        let tk = es.vt[k];
                        if str_eq_ascii(es, tk.s, "element-scoped") { elem_scoped = true; }
                        else if css_is_ua_tok(es, tk) { ua = css_tok_raw_ident(es, tk); }
                        else if css_is_dashed_tok(es, tk) { dashed = css_tok_raw_ident(es, tk); }
                    }
                }
            }
            let nd = if es.rand_hyp_node < 0 { es.rand_hyp_node } else if es.cx_node >= 0 { es.cx_node } else { es.sub_node };
            b = css_random_base(es, nd, es.rand_pe, elem_scoped, dashed, ua);
        }
        es.vt.resize(mark);
        let u0 = es.units.len;
        for k in sx.start..open { es.units.push(es.units[k]); }
        units_ascii(es, "fixed ");
        units_rand_fixed(es, b);
        let next_pos = es.units.len - u0;
        if !is_opt {
            units_ascii(es, ", ");
            for k in open..hi { es.units.push(es.units[k]); }
        } else {
            for k in comma..hi { es.units.push(es.units[k]); }
        }
        cur = str_from_tail(es, u0);
        pos = next_pos;
    }
    es.cx_node = prev_node;
    es.cx_st = prev_st;
    es.cx_lh = prev_lh;
    es.cx_zoom = prev_zoom;
    return cur;
}
fn css_fn_type_eval(es: Es&, fidx: i64, label: i64, val: i64, syntax: i64) -> i64 {
    if val < 0 { return -1; }
    if syntax < 0 || str_eq_ascii(es, syntax, "*") { return val; }
    let fn_name = es.css_funcs[es.fn_frames[fidx].func_idx].name;
    let u0 = es.units.len;
    units_add(es, fn_name);
    es.units.push(':' as u16);
    units_add(es, label);
    let synth_prop = intern(es, str_from_tail(es, u0));
    let saved_hyp = es.rand_hyp_node;
    let saved_rp = es.rand_prop;
    let saved_ri = es.rand_idx;
    es.rand_hyp_node = es.fn_frames[fidx].hyp_node;
    es.rand_prop = synth_prop;
    es.rand_idx = 0;
    var cw = val;
    var ok = true;
    if css_has_random(es, cw) {
        var ridx: i64 = 0;
        let cn, cok = css_random_canon(es, cw, synth_prop, ridx);
        cw = cn;
        ok = cok;
    }
    let out = if ok { css_type_value(es, es.reg_st, cw, syntax) } else { -1 };
    es.rand_hyp_node = saved_hyp;
    es.rand_prop = saved_rp;
    es.rand_idx = saved_ri;
    return out;
}
fn css_random_item_sound(es: const Es&, open: i64, hi: i64) -> bool {
    let close = css_scan(es, open, hi, ')', -1, -1);
    if close >= hi { return false; }
    var segs: i64 = 0;
    var p = open;
    var depth: i64 = 0;
    var i = open;
    var seg0_lo = open;
    var seg0_hi = close;
    while i < close {
        let ch = es.units[i] as i64;
        if ch == '"' || ch == '\'' {
            i += 1;
            while i < close && es.units[i] as i64 != ch {
                if es.units[i] as i64 == '\\' { i += 1; }
                i += 1;
            }
            i += 1;
            continue;
        }
        if ch == '(' || ch == '[' || ch == '{' { depth += 1; }
        else if (ch == ')' || ch == ']' || ch == '}') && depth > 0 { depth -= 1; }
        else if depth == 0 && (ch == '!' || ch == ';') { return false; }
        else if depth == 0 && ch == ',' {
            if segs == 0 { seg0_lo = p; seg0_hi = i; }
            else {
                let s = css_skip(es, p, i);
                let e = css_tail(es, s, i);
                if s < e && es.units[s] as i64 == '{' {
                    let b = css_scan(es, s + 1, e, '}', -1, -1);
                    if css_skip(es, b + 1, e) < e { return false; }
                } else if s < e {
                    var q = s;
                    var bd: i64 = 0;
                    while q < e {
                        let c2 = es.units[q] as i64;
                        if c2 == '(' || c2 == '[' { bd += 1; }
                        else if (c2 == ')' || c2 == ']') && bd > 0 { bd -= 1; }
                        else if c2 == '{' && bd == 0 { return false; }
                        q += 1;
                    }
                }
            }
            segs += 1;
            p = i + 1;
        }
        i += 1;
    }
    if segs < 1 { return false; }
    // Check last item segment for brace-only rule.
    let ls = css_skip(es, p, close);
    let le = css_tail(es, ls, close);
    if ls < le && es.units[ls] as i64 == '{' {
        let b = css_scan(es, ls + 1, le, '}', -1, -1);
        if css_skip(es, b + 1, le) < le { return false; }
    } else if ls < le {
        var q = ls;
        var bd: i64 = 0;
        while q < le {
            let c2 = es.units[q] as i64;
            if c2 == '(' || c2 == '[' { bd += 1; }
            else if (c2 == ')' || c2 == ']') && bd > 0 { bd -= 1; }
            else if c2 == '{' && bd == 0 { return false; }
            q += 1;
        }
    }
    let k0 = css_skip(es, seg0_lo, seg0_hi);
    let k1 = css_tail(es, k0, seg0_hi);
    if k0 >= k1 { return false; }
    return true;
}
recursive fn css_random_item_eval(es: Es&, open: i64, close: i64, vars: i64, known: bool) -> i64 {
    if close <= open { return -1; }
    var s0: i64[64] = [0; 64];
    var s1: i64[64] = [0; 64];
    var segs: i64 = 0;
    var p = open;
    var depth: i64 = 0;
    var i = open;
    while i < close {
        let ch = es.units[i] as i64;
        if ch == '"' || ch == '\'' {
            i += 1;
            while i < close && es.units[i] as i64 != ch {
                if es.units[i] as i64 == '\\' { i += 1; }
                i += 1;
            }
            i += 1;
            continue;
        }
        if ch == '(' || ch == '[' || ch == '{' { depth += 1; }
        else if (ch == ')' || ch == ']' || ch == '}') && depth > 0 { depth -= 1; }
        else if depth == 0 && ch == ',' {
            if segs < 64 { s0[segs] = p; s1[segs] = i; }
            segs += 1;
            p = i + 1;
        }
        i += 1;
    }
    if segs < 64 { s0[segs] = p; s1[segs] = close; }
    segs += 1;
    if segs < 2 || segs > 64 { return -1; }
    var key_s = css_text(es, s0[0], s1[0]);
    let ks = es.strs[key_s];
    if var_next(es, ks.start, ks.start + ks.len) >= 0 {
        key_s = css_subst(es, key_s, vars, known);
        if key_s < 0 { return -1; }
    }
    let kstr = es.strs[key_s];
    let mark = es.vt.len;
    css_tokens(es, kstr.start, kstr.start + kstr.len);
    let end = es.vt.len;
    let kn = end - mark;
    if kn <= 0 || es.vt[mark].t != VT_IDENT { es.vt.resize(mark); return -1; }
    var is_fixed = false;
    var b = 0.0;
    var elem_scoped = false;
    var dashed: i64 = -1;
    var ua: i64 = -1;
    let t0 = es.vt[mark];
    if str_eq_ascii(es, t0.s, "auto") {
        if kn != 1 { es.vt.resize(mark); return -1; }
        elem_scoped = true;
        es.rand_item_idx += 1;
        let u0 = es.units.len;
        units_ascii(es, "ua-item-");
        let bp = if es.rand_prop >= 0 { es.rand_prop } else { atom(es, "all") };
        css_units_ident(es, bp);
        es.units.push('-' as u16);
        num_to_units(es.units, es.rand_item_idx as f64, es.buf);
        ua = intern(es, str_from_tail(es, u0));
    } else if str_eq_ascii(es, t0.s, "fixed") {
        if kn != 2 { es.vt.resize(mark); return -1; }
        is_fixed = true;
        let t1 = es.vt[mark + 1];
        if t1.t == VT_NUM {
            if t1.a < 0.0 || t1.a > 1.0 { es.vt.resize(mark); return -1; }
            b = t1.a;
        } else if t1.t == VT_FUNC && css_is_math(es, t1.s) && cq_dimension(es, t1) == CQ_NUMBER {
            var fs = 16.0;
            let prev_node = es.cx_node; let prev_st = es.cx_st; let prev_lh = es.cx_lh; let prev_zoom = es.cx_zoom;
            es.cx_st = es.reg_st; es.cx_lh = es.reg_st; es.cx_zoom = 1.0;
            if es.reg_st >= 0 { es.cx_node = es.styles[es.reg_st].node; fs = s_fs(es, es.reg_st) / st_zoom(es, es.reg_st); }
            else { es.cx_node = es.sub_node; }
            b = css_calc_tok(es, t1, fs, 1.0);
            es.cx_node = prev_node; es.cx_st = prev_st; es.cx_lh = prev_lh; es.cx_zoom = prev_zoom;
            if b != b { es.vt.resize(mark); return -1; }
        } else {
            es.vt.resize(mark);
            return -1;
        }
    } else {
        if kn > 2 { es.vt.resize(mark); return -1; }
        var has_dash = false;
        var has_elem = false;
        for k in mark..end {
            let tk = es.vt[k];
            if tk.t != VT_IDENT { es.vt.resize(mark); return -1; }
            if str_eq_ascii(es, tk.s, "element-scoped") {
                if has_elem { es.vt.resize(mark); return -1; }
                has_elem = true;
                elem_scoped = true;
            } else if css_is_dashed_tok(es, tk) {
                if has_dash { es.vt.resize(mark); return -1; }
                has_dash = true;
                dashed = css_tok_raw_ident(es, tk);
            } else {
                es.vt.resize(mark);
                return -1;
            }
        }
        if !has_dash && !has_elem { es.vt.resize(mark); return -1; }
    }
    es.vt.resize(mark);
    if !is_fixed {
        let nd = if es.rand_hyp_node < 0 { es.rand_hyp_node } else { es.sub_node };
        b = css_random_base(es, nd, es.rand_pe, elem_scoped, dashed, ua);
    }
    if b < 0.0 { b = 0.0; }
    if b > MAX_RANDOM_BASE { b = MAX_RANDOM_BASE; }
    let count = segs - 1;
    var pick = floor(b * (count as f64)) as! i64;
    if pick >= count { pick = count - 1; }
    if pick < 0 { pick = 0; }
    var ilo = css_skip(es, s0[1 + pick], s1[1 + pick]);
    var ihi = css_tail(es, ilo, s1[1 + pick]);
    if ilo < ihi && es.units[ilo] as i64 == '{' {
        let bend = css_scan(es, ilo + 1, ihi, '}', -1, -1);
        if css_skip(es, bend + 1, ihi) >= ihi {
            ilo = css_skip(es, ilo + 1, bend);
            ihi = css_tail(es, ilo, bend);
        } else {
            return -1;
        }
    }
    if ilo >= ihi { return -1; }
    let chosen = css_text(es, ilo, ihi);
    let cs = es.strs[chosen];
    if var_next(es, cs.start, cs.start + cs.len) >= 0 {
        return css_subst(es, chosen, vars, known);
    }
    return chosen;
}
