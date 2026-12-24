// ------------------------------------------------------- CSS properties
// What each property may be set to, what it starts as and whether children
// inherit it; how shorthands come apart into longhands and back together.
const CSSP = (() => {
const { tokenize, some, low, join, rawText, SYNTAX, SERIAL, PROPS, WIDE, LEAF } = CSSV;
const lines = (text, f) => { for (const l of text.split('\n')) { const s = l.trim(); if (s) f(s); } };

lines(`
lp = <length-percentage>
lp0 = <length-percentage [0,∞]>
np = <number> | <percentage>
np0 = <number [0,∞]> | <percentage [0,∞]>
angle0 = <angle> | <az>
size-word = <plain-size> | <anchor-size()>
plain-size = min-content | max-content | fit-content | stretch | -webkit-fill-available | -webkit-min-content | -webkit-max-content | -webkit-fit-content | -moz-available | fit-content( <lp0> ) | <calc-size()>
calc-size() = calc-size( <any> )
anchor() = anchor( [ <dashed-ident>? && <anchor-side> ] [ , <inset-value> ]? )
anchor-side = inside | outside | top | left | right | bottom | start | end | self-start | self-end | center | <percentage>
anchor-size() = anchor-size( [ <dashed-ident> || [ width | height | block | inline | self-block | self-inline ] ]? )  | anchor-size( [ [ <dashed-ident> || [ width | height | block | inline | self-block | self-inline ] ] , ]? [ <lp> | <anchor-size()> | <anchor()> ] )
inset-value = <lp> | <anchor()> | <anchor-size()>
line-width = <length [0,∞]> | thin | medium | thick | hairline
line-style = none | hidden | dotted | dashed | solid | double | groove | ridge | inset | outset
gap-width-repeat = repeat( <integer [1,∞]> , <line-width># )
gap-width-auto = repeat( auto , <line-width># )
gap-width-list = [ <line-width> | <gap-width-repeat> ]# | [ [ <line-width> | <gap-width-repeat> ]# , ]? <gap-width-auto> [ , [ <line-width> | <gap-width-repeat> ]# ]?
gap-style-repeat = repeat( <integer [1,∞]> , <line-style># )
gap-style-auto = repeat( auto , <line-style># )
gap-style-list = [ <line-style> | <gap-style-repeat> ]# | [ [ <line-style> | <gap-style-repeat> ]# , ]? <gap-style-auto> [ , [ <line-style> | <gap-style-repeat> ]# ]?
gap-color-repeat = repeat( <integer [1,∞]> , <color># )
gap-color-auto = repeat( auto , <color># )
gap-color-list = [ <color> | <gap-color-repeat> ]# | [ [ <color> | <gap-color-repeat> ]# , ]? <gap-color-auto> [ , [ <color> | <gap-color-repeat> ]# ]?
image = <url> | <gradient> | image( <color> ) | <image-set()> | <cross-fade()> | <element()> | <paint()> | <light-dark-image>
light-dark-image = light-dark( [ <image> | none ] , [ <image> | none ] )
gradient = <linear-gradient()> | <repeating-linear-gradient()> | <radial-gradient()> | <repeating-radial-gradient()> | <conic-gradient()> | <repeating-conic-gradient()> | <legacy-gradient>
legacy-gradient = -webkit-linear-gradient( [ [ <az> | <angle> | [ left | right ] || [ top | bottom ] ] , ]? <color-stops> ) | -webkit-repeating-linear-gradient( [ [ <az> | <angle> | [ left | right ] || [ top | bottom ] ] , ]? <color-stops> ) | -webkit-radial-gradient( [ <position> , ]? [ [ [ circle | ellipse ] || [ <radial-extent> | cover | contain ] | <lp>{2} ] , ]? <color-stops> ) | -webkit-repeating-radial-gradient( [ <position> , ]? [ [ [ circle | ellipse ] || [ <radial-extent> | cover | contain ] | <lp>{2} ] , ]? <color-stops> ) | -webkit-gradient( <any> )
interpolation = in <interpolation-space>
interpolation-space = [ srgb | srgb-linear | display-p3 | display-p3-linear | a98-rgb | prophoto-rgb | rec2020 | lab | oklab | xyz | xyz-d50 | xyz-d65 ] | [ hsl | hwb | lch | oklch ] [ [ shorter | longer | increasing | decreasing ] hue ]?
linear-gradient() = linear-gradient( [ <linear-head> , ]? <color-stops> )
repeating-linear-gradient() = repeating-linear-gradient( [ <linear-head> , ]? <color-stops> )
linear-head = <linear-dir> || <interpolation>
linear-dir = <az> | <angle> | to [ [ left | right ] || [ top | bottom ] ]
radial-gradient() = radial-gradient( [ <radial-head> , ]? <color-stops> )
repeating-radial-gradient() = repeating-radial-gradient( [ <radial-head> , ]? <color-stops> )
radial-head = [ [ <radial-shape> ]? [ at <position> ]? ]! || <interpolation>
radial-shape = circle || [ <radial-extent> | <length [0,∞]> ] | ellipse || [ <radial-extent> | <lp0>{2} ] | <radial-extent>
radial-extent = closest-side | closest-corner | farthest-side | farthest-corner
conic-gradient() = conic-gradient( [ <conic-head> , ]? <angular-stops> )
repeating-conic-gradient() = repeating-conic-gradient( [ <conic-head> , ]? <angular-stops> )
conic-head = [ [ from <angle0> ]? [ at <position> ]? ]! || <interpolation>
color-stops = <color-stop> [ , [ <lp> , ]? <color-stop> ]*
color-stop = <color> && <lp>{0,2}
angular-stops = <angular-stop> [ , [ <angle-pct> , ]? <angular-stop> ]*
angular-stop = <color> && <angle-pct>{0,2}
angle-pct = <az> | <angle-percentage>
image-set() = image-set( <image-set-option># ) | -webkit-image-set( <image-set-option># )
image-set-option = [ <image-set-image> | <string-url> ] [ <resolution> || type( <string> ) ]?
image-set-image = <url> | <gradient> | <cross-fade()>
cross-fade() = cross-fade( [ [ <image> | <color> ] && <percentage [0,100]>? ]# ) | -webkit-cross-fade( <image> , <image> , <np> )
element() = element( <hash> )
paint() = paint( <ident> [ , <any> ]? )
position = [ left | center | right | x-start | x-end ] || [ top | center | bottom | y-start | y-end ] | [ x-start | x-end | left | right | center | <lp> ] [ y-start | y-end | top | center | bottom | <lp> ]? | [ [ left | right | x-start | x-end ] <lp> ] && [ [ top | bottom | y-start | y-end ] <lp> ]
bg-position = [ left | center | right ] || [ top | center | bottom ] | [ left | center | right | <lp> ] [ top | center | bottom | <lp> ]? | [ center | [ left | right ] <lp>? ] && [ center | [ top | bottom ] <lp>? ]
bg-size = [ <lp0> | auto ]{1,2} | cover | contain
repeat-style = repeat-x | repeat-y | [ repeat | space | round | no-repeat ]{1,2}
attachment = scroll | fixed | local
visual-box = border-box | padding-box | content-box
coord-box = border-box | padding-box | content-box | fill-box | stroke-box | view-box
mask-box = border-box | padding-box | content-box | fill-box | stroke-box | view-box
geometry-box = border-box | padding-box | content-box | margin-box | fill-box | stroke-box | view-box
border-shape-box = border-box | padding-box | content-box | margin-box | fill-box | stroke-box | view-box | half-border-box
shape-box = border-box | padding-box | content-box | margin-box
shadow = <color>? && <shadow-lengths> && inset?
shadow-lengths = <length>{2} [ <length [0,∞]> <length>? ]?
text-shadow-one = <color>? && [ <length>{2} <length [0,∞]>? ]
ratio = <number [0,∞]> [ / <number [0,∞]> ]?
basic-shape = <inset()> | <xywh()> | <rect()> | <circle()> | <ellipse()> | <polygon()> | <path()> | <shape()>
shape-basic-shape = <inset()> | <xywh()> | <rect()> | <circle()> | <ellipse1()> | <polygon()> | <path()> | <shape()>
inset() = inset( <lp>{1,4} [ round <radius> ]? )
xywh() = xywh( <lp>{2} <lp0>{2} [ round <radius> ]? )
rect() = rect( [ <lp> | auto ]{4} [ round <radius> ]? )
radius = <lp0>{1,4} [ / <lp0>{1,4} ]?
circle() = circle( [ <radial-extent> | <lp0> ]? [ at <position> ]? )
ellipse() = ellipse( [ [ <radial-extent> | <lp0> ]{1,2} ]? [ at <position> ]? )
ellipse1() = ellipse( [ [ <radial-extent> | <lp0> ]{2} ]? [ at <position> ]? )
polygon() = polygon( [ [ [ nonzero | evenodd ] [ round <length [0,∞]> ]? | round <length [0,∞]> ] , ]? [ <lp> <lp> ]# )
path() = path( [ [ nonzero | evenodd ] , ]? <path-string> )
shape() = shape( [ nonzero | evenodd ]? from <shape-point> , <shape-command># )
shape-point = <position>
shape-command = [ move | line ] [ to <position> | by <lp>{2} ] | hline [ to [ <lp> | left | center | right | x-start | x-end ] | by <lp> ] | vline [ to [ <lp> | top | center | bottom | y-start | y-end ] | by <lp> ] | curve [ to <position> with <to-control> [ / <to-control> ]? | by <lp>{2} with <by-control> [ / <by-control> ]? ] | smooth [ to <position> [ with <to-control> ]? | by <lp>{2} [ with <by-control> ]? ] | arc [ to <position> | by <lp>{2} ] <arc-end> | close
arc-end = of <lp>{1,2} && [ cw | ccw ]? && [ large | small ]? && [ rotate <angle> ]?
to-control = <shape-control>
by-control = <shape-control>
shape-control = <position> | <lp>{2} [ from [ start | end | origin ] ]?
filter-list = [ <filter-fn> | <url> ]+
filter-fn = blur( <length [0,∞]>? ) | brightness( <np-filter>? ) | contrast( <np-filter>? ) | grayscale( <np-filter>? ) | invert( <np-filter>? ) | opacity( <np-filter>? ) | saturate( <np-filter>? ) | sepia( <np-filter>? ) | hue-rotate( [ <angle0> ]? ) | drop-shadow( <color>? && [ <length>{2} <length [0,∞]>? ] )
np-filter = <number [0,∞]> | <percentage [0,∞]>
transform-fn = matrix( <number>#{6} ) | matrix3d( <number>#{16} ) | translate( <lp> [ , <lp> ]? ) | translateX( <lp> ) | translateY( <lp> ) | translateZ( <length> ) | translate3d( <lp> , <lp> , <length> ) | scale( <np> [ , <np> ]? ) | scalex( <np> ) | scaley( <np> ) | scalez( <np> ) | scale3d( <np> , <np> , <np> ) | rotate( <angle0> ) | rotateX( <angle0> ) | rotateY( <angle0> ) | rotateZ( <angle0> ) | rotate3d( <number> , <number> , <number> , <angle0> ) | skew( <angle0> [ , <angle0> ]? ) | skewx( <angle0> ) | skewy( <angle0> ) | perspective( [ <length [0,∞]> | none ] )
easing = linear | ease | ease-in | ease-out | ease-in-out | step-start | step-end | cubic-bezier( <number [0,1]> , <number> , <number [0,1]> , <number> ) | steps( <integer [1,∞]> [ , [ jump-start | jump-end | jump-none | jump-both | start | end ] ]? ) | linear( [ <number> && <percentage>{0,2} ]# )
line-names = ⟦ <custom-ident^span,auto>* ⟧
track-breadth = <lp0> | <flex [0,∞]> | min-content | max-content | auto
inflexible-breadth = <lp0> | min-content | max-content | auto
track-size = <track-breadth> | minmax( <inflexible-breadth> , <track-breadth> ) | fit-content( <lp0> )
fixed-size = <lp0> | minmax( <lp0> , <track-breadth> ) | minmax( <inflexible-breadth> , <lp0> )
track-repeat = repeat( <integer [1,∞]> , [ <line-names>? <track-size> ]+ <line-names>? )
fixed-repeat = repeat( <integer [1,∞]> , [ <line-names>? <fixed-size> ]+ <line-names>? )
auto-repeat-size = <fixed-size> | min-content | max-content | auto | fit-content( <lp0> ) | minmax( [ min-content | max-content | auto ] , [ min-content | max-content | auto ] )
auto-repeat = repeat( [ auto-fill | auto-fit ] , [ <line-names>? <auto-repeat-size> ]+ <line-names>? )
track-list = [ <line-names>? [ <track-size> | <track-repeat> ] ]+ <line-names>?
auto-track-list = [ <line-names>? [ <fixed-size> | <fixed-repeat> ] ]* <line-names>? <auto-repeat> [ <line-names>? [ <fixed-size> | <fixed-repeat> ] ]* <line-names>?
explicit-track-list = [ <line-names>? <track-size> ]+ <line-names>?
name-repeat = repeat( [ <integer [1,∞]> | auto-fill ] , <sub-names>+ )
template = none | <track-list> | <auto-track-list> | subgrid <sub-list>?
grid-line = auto | span && [ <integer [1,∞]> || <custom-ident^span,auto> ] | <grid-int> && <custom-ident^span,auto>? | <custom-ident^span,auto>
baseline-position = [ first | last ]? baseline
content-distribution = space-between | space-around | space-evenly | stretch
overflow-position = unsafe | safe
content-position = center | start | end | flex-start | flex-end | flow-start | flow-end
self-position = center | start | end | self-start | self-end | flex-start | flex-end | flow-start | flow-end
counter = counter( <custom-ident^none> [ , <counter-style> ]? ) | counters( <custom-ident^none> , <string> [ , <counter-style> ]? )
counter-style = <counter-name> | <symbols()>
symbols() = symbols( [ cyclic | symbolic | fixed ]? <string>+ ) | symbols( [ numeric | alphabetic ] <string>{2,} )
family = <family-string> | <generic-family> | <family-idents> | generic( <ident> )
family-idents = <ident>+
generic-family = serif | sans-serif | system-ui | cursive | fantasy | math | monospace | ui-serif | ui-sans-serif | ui-monospace | ui-rounded | emoji | fangsong
feature-tag = <tag-string> [ <integer [0,∞]> | on | off ]?
corner = round | scoop | bevel | notch | square | squircle | superellipse( [ <number> | infinity | -infinity ] )
time0 = <time [0,∞]>
range-edge = normal | <lp> | <range-name> <lp>?
trigger-range-edge = auto | <range-edge>
range-name = cover | contain | entry | exit | entry-crossing | exit-crossing | scroll
timeline = auto | none | <dashed-ident> | scroll( [ root | nearest | self ] || [ block | inline | x | y ] ) | scroll() | view( [ block | inline | x | y ] || [ [ auto | <lp> ]{1,2} ] ) | view()
area = [ left | center | right | span-left | span-right | x-start | x-end | span-x-start | span-x-end | self-x-start | self-x-end | span-self-x-start | span-self-x-end | span-all ] || [ top | center | bottom | span-top | span-bottom | y-start | y-end | span-y-start | span-y-end | self-y-start | self-y-end | span-self-y-start | span-self-y-end | span-all ] | [ block-start | center | block-end | span-block-start | span-block-end | span-all ] || [ inline-start | center | inline-end | span-inline-start | span-inline-end | span-all ] | [ self-block-start | center | self-block-end | span-self-block-start | span-self-block-end | span-all ] || [ self-inline-start | center | self-inline-end | span-self-inline-start | span-self-inline-end | span-all ] | [ start | center | end | span-start | span-end | span-all ]{1,2} | [ self-start | center | self-end | span-self-start | span-self-end | span-all ]{1,2}
paint-value = none | context-fill | context-stroke | <color> | <url> [ none | <color> ]?
offset-path-fn = ray( <ray-args> ) | <url> | <offset-shape>
offset-shape = <inset()> | <xywh()> | <rect()> | <circle()> | <ellipse()> | <polygon()> | path( <path-string> ) | <shape()>
ray-args = <angle> && [ closest-side | closest-corner | farthest-side | farthest-corner | sides ]? && contain? && [ at <position> ]?
animation-one = <time [0,∞]> || <easing> || <time> || [ infinite | <number [0,∞]> ] || [ normal | reverse | alternate | alternate-reverse ] || [ none | forwards | backwards | both ] || [ running | paused ] || [ none | <string> | <custom-ident> ]
`, l => { const i = l.indexOf(' = '); SYNTAX[l.slice(0, i)] = l.slice(i + 3); });

// name ~ syntax ~ initial ~ i when inherited
lines(`
accent-color ~ auto | <color> ~ auto ~ i
align-content ~ normal | <baseline-position> | <content-distribution> | <overflow-position>? <content-position> ~ normal
align-items ~ [ <overflow-position>? normal ] | stretch | <baseline-position> | <overflow-position>? <self-position> ~ normal
align-self ~ auto | [ <overflow-position>? normal ] | stretch | <baseline-position> | <overflow-position>? <self-position> | anchor-center ~ auto
alignment-baseline ~ baseline | auto | alphabetic | ideographic | middle | central | mathematical | text-before-edge | text-after-edge | before-edge | after-edge | hanging | text-top | text-bottom ~ baseline
anchor-name ~ none | <dashed-ident># ~ none
anchor-scope ~ none | all | <dashed-ident># ~ none
animation-composition ~ [ replace | add | accumulate ]# ~ replace
animation-delay ~ <time># ~ 0s
animation-direction ~ [ normal | reverse | alternate | alternate-reverse ]# ~ normal
animation-duration ~ [ auto | <time [0,∞]> ]# ~ auto
animation-fill-mode ~ [ none | forwards | backwards | both ]# ~ none
animation-iteration-count ~ [ infinite | <number [0,∞]> ]# ~ 1
animation-name ~ [ none | <name-string> | <custom-ident> ]# ~ none
animation-play-state ~ [ running | paused ]# ~ running
animation-range-start ~ <range-edge># ~ normal
animation-range-end ~ <range-edge># ~ normal
timeline-trigger-active-range-start ~ <trigger-range-edge># ~ auto
timeline-trigger-active-range-end ~ <trigger-range-edge># ~ auto
animation-timeline ~ <timeline># ~ auto
animation-timing-function ~ <easing># ~ ease
app-region ~ none | drag | no-drag ~ none
appearance ~ none | auto | base-select | searchfield | textarea | checkbox | radio | menulist | listbox | meter | progress-bar | button | textfield | menulist-button ~ none
aspect-ratio ~ auto || <ratio> ~ auto
backdrop-filter ~ none | <filter-list> ~ none
backface-visibility ~ visible | hidden ~ visible
background-attachment ~ <attachment># ~ scroll
background-blend-mode ~ [ normal | multiply | screen | overlay | darken | lighten | color-dodge | color-burn | hard-light | soft-light | difference | exclusion | hue | saturation | color | luminosity ]# ~ normal
background-clip ~ [ <visual-box> | text | border-area | [ border-area && text ] ]# ~ border-box
background-color ~ <color> ~ transparent
background-image ~ [ none | <image> ]# ~ none
background-origin ~ <visual-box># ~ padding-box
background-position-x ~ [ center | [ left | right | x-start | x-end ] <lp>? | <lp> ]# ~ 0%
background-position-y ~ [ center | [ top | bottom | y-start | y-end ] <lp>? | <lp> ]# ~ 0%
background-repeat ~ <repeat-style># ~ repeat
background-size ~ <bg-size># ~ auto
baseline-shift ~ <lp> | sub | super | baseline | top | center | bottom ~ baseline
baseline-source ~ auto | first | last ~ auto
border-top-color ~ <color> ~ currentcolor
border-right-color ~ <color> ~ currentcolor
border-bottom-color ~ <color> ~ currentcolor
border-left-color ~ <color> ~ currentcolor
border-top-style ~ <line-style> ~ none
border-right-style ~ <line-style> ~ none
border-bottom-style ~ <line-style> ~ none
border-left-style ~ <line-style> ~ none
border-top-width ~ <line-width> ~ medium
border-right-width ~ <line-width> ~ medium
border-bottom-width ~ <line-width> ~ medium
border-left-width ~ <line-width> ~ medium
border-block-start-color ~ <color> ~ currentcolor
border-block-end-color ~ <color> ~ currentcolor
border-inline-start-color ~ <color> ~ currentcolor
border-inline-end-color ~ <color> ~ currentcolor
border-block-start-style ~ <line-style> ~ none
border-block-end-style ~ <line-style> ~ none
border-inline-start-style ~ <line-style> ~ none
border-inline-end-style ~ <line-style> ~ none
border-block-start-width ~ <line-width> ~ medium
border-block-end-width ~ <line-width> ~ medium
border-inline-start-width ~ <line-width> ~ medium
border-inline-end-width ~ <line-width> ~ medium
border-top-left-radius ~ <lp0>{1,2} ~ 0px
border-top-right-radius ~ <lp0>{1,2} ~ 0px
border-bottom-right-radius ~ <lp0>{1,2} ~ 0px
border-bottom-left-radius ~ <lp0>{1,2} ~ 0px
border-start-start-radius ~ <lp0>{1,2} ~ 0px
border-start-end-radius ~ <lp0>{1,2} ~ 0px
border-end-start-radius ~ <lp0>{1,2} ~ 0px
border-end-end-radius ~ <lp0>{1,2} ~ 0px
block-ellipsis ~ no-ellipsis | ellipsis | <string> ~ no-ellipsis ~ i
border-clip ~ normal | [ <zero> | <lp0> | <flex [0,∞]> ]+ ~ normal
border-collapse ~ separate | collapse ~ separate ~ i
border-image-outset ~ [ <number [0,∞]> | <length [0,∞]> ]{1,4} ~ 0
border-image-repeat ~ [ stretch | repeat | round | space ]{1,2} ~ stretch
border-image-slice ~ [ <number [0,∞]> | <percentage [0,∞]> ]{1,4} && fill? ~ 100%
border-image-source ~ none | <image> ~ none
border-image-width ~ [ <number [0,∞]> | <lp0> | auto ]{1,4} ~ 1
border-shape ~ none | [ <basic-shape> <border-shape-box>? ]{1,2} ~ none
border-spacing ~ <length [0,∞]>{1,2} ~ 0px ~ i
bookmark-label ~ content() | <string> ~ content()
bookmark-level ~ none | <integer [1,∞]> ~ none
bookmark-state ~ open | closed ~ open
bottom ~ auto | <inset-value> ~ auto
box-decoration-break ~ slice | clone ~ slice
box-shadow ~ none | <shadow># ~ none
box-shadow-blur ~ [ <zero> | <length [0,∞]> ]# ~ 0px
box-shadow-color ~ <color># ~ currentcolor
box-shadow-offset ~ [ none | [ <zero> | <length> ]{1,2} ]# ~ none
box-shadow-position ~ [ outset | inset ]# ~ outset
box-shadow-spread ~ [ <zero> | <length> ]# ~ 0px
box-sizing ~ content-box | border-box ~ content-box
break-after ~ auto | avoid | avoid-page | page | left | right | recto | verso | avoid-column | column | avoid-region | region ~ auto
break-before ~ auto | avoid | avoid-page | page | left | right | recto | verso | avoid-column | column | avoid-region | region ~ auto
break-inside ~ auto | avoid | avoid-page | avoid-column | avoid-region ~ auto
buffered-rendering ~ auto | dynamic | static ~ auto
caption-side ~ top | bottom ~ top ~ i
caret-animation ~ auto | manual ~ auto ~ i
caret-color ~ auto | <color> [ auto | <color> ]? ~ auto ~ i
caret-shape ~ auto | bar | block | underscore ~ auto ~ i
clear ~ none | left | right | both | inline-start | inline-end ~ none
clip ~ auto | <clip-rect> ~ auto
clip-path ~ none | <url> | <basic-shape> || <geometry-box> ~ none
clip-rule ~ nonzero | evenodd ~ nonzero ~ i
color ~ <color> ~ canvastext ~ i
color-interpolation ~ auto | srgb | linearrgb ~ srgb ~ i
color-interpolation-filters ~ auto | srgb | linearrgb ~ linearrgb ~ i
color-rendering ~ auto | optimizespeed | optimizequality ~ auto ~ i
color-scheme ~ normal | [ light | dark | <custom-ident^only,normal> ]+ && only? ~ normal ~ i
column-count ~ auto | <integer [1,∞]> ~ auto
column-fill ~ auto | balance | balance-all ~ balance
column-gap ~ normal | <lp0> ~ normal
column-height ~ auto | <length [0,∞]> ~ auto
column-rule-inset-cap-start ~ <length-percentage> | overlap-join ~ 0px
column-rule-inset-cap-end ~ <length-percentage> | overlap-join ~ 0px
column-rule-inset-junction-start ~ <length-percentage> | overlap-join ~ 0px
column-rule-inset-junction-end ~ <length-percentage> | overlap-join ~ 0px
column-rule-break ~ none | normal | intersection ~ normal
column-rule-color ~ <gap-color-list> ~ currentcolor
column-rule-style ~ <gap-style-list> ~ none
continue ~ normal | discard | collapse | -webkit-legacy ~ normal
column-rule-visibility-items ~ all | around | between | normal ~ normal
column-rule-width ~ <gap-width-list> ~ medium
column-span ~ none | all | auto ~ none
column-width ~ auto | <length [0,∞]> ~ auto
column-wrap ~ auto | nowrap | wrap ~ auto
contain ~ none | strict | content | [ size | inline-size ] || layout || style || paint ~ none
contain-intrinsic-block-size ~ auto? [ none | <length [0,∞]> ] ~ none
contain-intrinsic-height ~ auto? [ none | <length [0,∞]> ] ~ none
contain-intrinsic-inline-size ~ auto? [ none | <length [0,∞]> ] ~ none
contain-intrinsic-width ~ auto? [ none | <length [0,∞]> ] ~ none
block-size ~ auto | <lp0> | <size-word> ~ auto
container-name ~ none | <custom-ident^none,and,or,not>+ ~ none
container-type ~ normal | [ size | inline-size ] || scroll-state || anchored ~ normal
content ~ normal | none | [ <image> | [ <string> | <image> | <counter> | open-quote | close-quote | no-open-quote | no-close-quote | <target> | <attr()> ]+ ] [ / [ <string> | <counter> | <attr()> ]+ ]? ~ normal
content-visibility ~ visible | auto | hidden ~ visible
corner-top-left-shape ~ <corner> ~ round
corner-top-right-shape ~ <corner> ~ round
corner-bottom-right-shape ~ <corner> ~ round
corner-bottom-left-shape ~ <corner> ~ round
corner-start-start-shape ~ <corner> ~ round
corner-start-end-shape ~ <corner> ~ round
corner-end-start-shape ~ <corner> ~ round
corner-end-end-shape ~ <corner> ~ round
counter-increment ~ none | [ <custom-ident^none> <integer>? ]+ ~ none
counter-reset ~ none | [ [ <custom-ident^none> | reversed( <custom-ident^none> ) ] <integer>? ]+ ~ none
counter-set ~ none | [ <custom-ident^none> <integer>? ]+ ~ none
cursor ~ [ [ <url> | <cursor-set> | <cursor-ld> ] [ <number>{2} ]? , ]* [ auto | default | none | context-menu | help | pointer | progress | wait | cell | crosshair | text | vertical-text | alias | copy | move | no-drop | not-allowed | e-resize | n-resize | ne-resize | nw-resize | s-resize | se-resize | sw-resize | w-resize | ew-resize | ns-resize | nesw-resize | nwse-resize | col-resize | row-resize | all-scroll | zoom-in | zoom-out | grab | grabbing | -webkit-grab | -webkit-grabbing | -webkit-zoom-in | -webkit-zoom-out ] ~ auto ~ i
cx ~ <lp> ~ 0px
cy ~ <lp> ~ 0px
d ~ none | path( <path-string> ) ~ none
direction ~ ltr | rtl ~ ltr ~ i
display ~ <display-value> ~ inline
dominant-baseline ~ auto | alphabetic | ideographic | middle | central | mathematical | hanging | text-top | text-bottom | use-script | no-change | reset-size | text-after-edge | text-before-edge ~ auto ~ i
dynamic-range-limit ~ <dynamic-range> ~ no-limit ~ i
empty-cells ~ show | hide ~ show ~ i
field-sizing ~ fixed | content ~ fixed
fill ~ <paint-value> ~ black ~ i
fill-opacity ~ <alpha> ~ 1 ~ i
fill-rule ~ nonzero | evenodd ~ nonzero ~ i
filter ~ none | <filter-list> ~ none
flex-basis ~ content | auto | <lp0> | <plain-size> ~ auto
flex-direction ~ row | row-reverse | column | column-reverse ~ row
flex-grow ~ <number [0,∞]> ~ 0
flex-shrink ~ <number [0,∞]> ~ 1
flex-wrap ~ nowrap | [ wrap | wrap-reverse ] || balance ~ nowrap
flex-line-count ~ <integer [1,∞]> ~ 1
float ~ none | left | right | inline-start | inline-end ~ none
flood-color ~ <color> ~ black
flood-opacity ~ <alpha> ~ 1
font-family ~ <family># ~ serif ~ i
font-feature-settings ~ normal | <feature-tag># ~ normal ~ i
font-kerning ~ auto | normal | none ~ auto ~ i
font-language-override ~ normal | <lang-string> ~ normal ~ i
font-optical-sizing ~ auto | none ~ auto ~ i
font-palette ~ normal | light | dark | <palette> ~ normal ~ i
font-size ~ xx-small | x-small | small | medium | large | x-large | xx-large | xxx-large | larger | smaller | math | -webkit-xxx-large | <lp0> ~ medium ~ i
font-size-adjust ~ none | [ ex-height | cap-height | ch-width | ic-width | ic-height ]? [ from-font | <number [0,∞]> ] ~ none ~ i
font-style ~ normal | italic | oblique <angle0>? ~ normal ~ i
font-synthesis-position ~ auto | none ~ auto ~ i
font-synthesis-small-caps ~ auto | none ~ auto ~ i
font-synthesis-style ~ auto | none | oblique-only ~ auto ~ i
font-synthesis-weight ~ auto | none ~ auto ~ i
font-variant-alternates ~ normal | stylistic( <custom-ident> ) || historical-forms || styleset( <custom-ident># ) || character-variant( <custom-ident># ) || swash( <custom-ident> ) || ornaments( <custom-ident> ) || annotation( <custom-ident> ) ~ normal ~ i
font-variant-caps ~ normal | small-caps | all-small-caps | petite-caps | all-petite-caps | unicase | titling-caps ~ normal ~ i
font-variant-east-asian ~ normal | [ jis78 | jis83 | jis90 | jis04 | simplified | traditional ] || [ full-width | proportional-width ] || ruby ~ normal ~ i
font-variant-emoji ~ normal | text | emoji | unicode ~ normal ~ i
font-variant-ligatures ~ normal | none | [ common-ligatures | no-common-ligatures ] || [ discretionary-ligatures | no-discretionary-ligatures ] || [ historical-ligatures | no-historical-ligatures ] || [ contextual | no-contextual ] ~ normal ~ i
font-variant-numeric ~ normal | [ lining-nums | oldstyle-nums ] || [ proportional-nums | tabular-nums ] || [ diagonal-fractions | stacked-fractions ] || ordinal || slashed-zero ~ normal ~ i
font-variant-position ~ normal | sub | super ~ normal ~ i
font-variation-settings ~ normal | [ <tag-string> <number> ]# ~ normal ~ i
font-weight ~ normal | bold | bolder | lighter | <number [1,1000]> ~ normal ~ i
font-width ~ normal | ultra-condensed | extra-condensed | condensed | semi-condensed | semi-expanded | expanded | extra-expanded | ultra-expanded | <percentage [0,∞]> ~ normal ~ i
forced-color-adjust ~ auto | none | preserve-parent-color ~ auto ~ i
fit-tolerance ~ normal | infinite | <lp0> ~ normal
grid-auto-columns ~ <track-size>+ ~ auto
grid-auto-flow ~ [ row | column ] || dense ~ row
grid-auto-rows ~ <track-size>+ ~ auto
grid-column-end ~ <grid-line> ~ auto
grid-column-start ~ <grid-line> ~ auto
grid-lanes-direction ~ <grid-lanes-dir> ~ normal
grid-lanes-pack ~ normal | dense ~ normal
grid-row-end ~ <grid-line> ~ auto
grid-row-start ~ <grid-line> ~ auto
grid-template-areas ~ none | <area-strings> ~ none
grid-template-columns ~ <template> ~ none
grid-template-rows ~ <template> ~ none
hanging-punctuation ~ <hanging-punc> ~ none ~ i
height ~ auto | <lp0> | <size-word> ~ auto
hyphenate-character ~ auto | <string> ~ auto ~ i
hyphenate-limit-chars ~ [ auto | <integer [1,∞]> ]{1,3} ~ auto ~ i
hyphenate-limit-lines ~ no-limit | <integer [0,∞]> ~ no-limit ~ i
hyphens ~ none | manual | auto ~ manual ~ i
image-orientation ~ from-image | none ~ from-image ~ i
image-rendering ~ auto | smooth | high-quality | pixelated | crisp-edges | -webkit-optimize-contrast ~ auto ~ i
image-resolution ~ [ from-image || <resolution> ] && snap? ~ 1dppx ~ i
initial-letter ~ normal | <number [1,∞]> [ <integer [1,∞]> | drop | raise ]? ~ normal
inline-size ~ auto | <lp0> | <size-word> ~ auto
inset-block-end ~ auto | <inset-value> ~ auto
inset-block-start ~ auto | <inset-value> ~ auto
inset-inline-end ~ auto | <inset-value> ~ auto
inset-inline-start ~ auto | <inset-value> ~ auto
interactivity ~ auto | inert ~ auto ~ i
interest-delay-start ~ normal | <time0> ~ normal ~ i
interest-delay-end ~ normal | <time0> ~ normal ~ i
interpolate-size ~ numeric-only | allow-keywords ~ numeric-only ~ i
isolation ~ auto | isolate ~ auto
justify-content ~ normal | <content-distribution> | <overflow-position>? [ <content-position> | left | right ] ~ normal
justify-items ~ [ <overflow-position>? normal ] | stretch | <baseline-position> | <overflow-position>? [ <self-position> | left | right ] | legacy || [ left | right | center ] ~ legacy
justify-self ~ auto | [ <overflow-position>? normal ] | stretch | <baseline-position> | <overflow-position>? [ <self-position> | left | right ] | anchor-center ~ auto
left ~ auto | <inset-value> ~ auto
letter-spacing ~ normal | <lp> ~ normal ~ i
lighting-color ~ <color> ~ white
line-break ~ auto | loose | normal | strict | anywhere ~ auto ~ i
line-height ~ normal | <lh-number [0,∞]> | <lp0> ~ normal ~ i
list-style-image ~ none | <image> ~ none ~ i
list-style-position ~ inside | outside ~ outside ~ i
list-style-type ~ none | <string> | <counter-style> ~ disc ~ i
margin-top ~ auto | <lp> | <anchor-size()> ~ 0px
margin-right ~ auto | <lp> | <anchor-size()> ~ 0px
margin-bottom ~ auto | <lp> | <anchor-size()> ~ 0px
margin-left ~ auto | <lp> | <anchor-size()> ~ 0px
margin-block-start ~ auto | <lp> | <anchor-size()> ~ 0px
margin-block-end ~ auto | <lp> | <anchor-size()> ~ 0px
margin-inline-start ~ auto | <lp> | <anchor-size()> ~ 0px
margin-inline-end ~ auto | <lp> | <anchor-size()> ~ 0px
margin-trim ~ none | block | [ block-start || block-end ] ~ none
marker-end ~ none | <url> ~ none ~ i
marker-mid ~ none | <url> ~ none ~ i
marker-start ~ none | <url> ~ none ~ i
mask-clip ~ [ <mask-box> | no-clip | text ]# ~ border-box
mask-composite ~ [ add | subtract | intersect | exclude ]# ~ add
mask-image ~ [ none | <image> ]# ~ none
mask-mode ~ [ alpha | luminance | match-source ]# ~ match-source
mask-origin ~ <mask-box># ~ border-box
mask-position ~ <position># ~ 0% 0%
mask-repeat ~ <repeat-style># ~ repeat
mask-size ~ <bg-size># ~ auto
mask-type ~ luminance | alpha ~ luminance
mask-border-source ~ none | <image> ~ none
mask-border-slice ~ [ <number [0,∞]> | <percentage [0,∞]> ]{1,4} && fill? ~ 0
mask-border-width ~ [ <number [0,∞]> | <lp0> | auto ]{1,4} ~ auto
mask-border-outset ~ [ <number [0,∞]> | <length [0,∞]> ]{1,4} ~ 0
mask-border-repeat ~ [ stretch | repeat | round | space ]{1,2} ~ stretch
mask-border-mode ~ luminance | alpha ~ alpha
math-depth ~ auto-add | add( <integer> ) | <integer> ~ 0 ~ i
math-shift ~ normal | compact ~ normal ~ i
math-style ~ normal | compact ~ normal ~ i
max-block-size ~ none | <lp0> | <size-word> ~ none
max-height ~ none | <lp0> | <size-word> ~ none
max-inline-size ~ none | <lp0> | <size-word> ~ none
max-lines ~ auto | [ <integer [1,∞]> || auto ] ~ auto
nav-down ~ auto | <hash> [ current | root | <string> ]? ~ auto
nav-left ~ auto | <hash> [ current | root | <string> ]? ~ auto
nav-right ~ auto | <hash> [ current | root | <string> ]? ~ auto
nav-up ~ auto | <hash> [ current | root | <string> ]? ~ auto
max-width ~ none | <lp0> | <size-word> ~ none
min-block-size ~ auto | <lp0> | <size-word> ~ auto
min-height ~ auto | <lp0> | <size-word> ~ auto
min-inline-size ~ auto | <lp0> | <size-word> ~ auto
min-width ~ auto | <lp0> | <size-word> ~ auto
mix-blend-mode ~ normal | multiply | screen | overlay | darken | lighten | color-dodge | color-burn | hard-light | soft-light | difference | exclusion | hue | saturation | color | luminosity | plus-lighter ~ normal
object-fit ~ fill | none | [ contain | cover ] || scale-down ~ fill
object-position ~ <position> ~ 50% 50%
object-view-box ~ none | <inset()> | <xywh()> | <rect()> ~ none
offset-anchor ~ auto | <position> ~ auto
offset-distance ~ <lp> ~ 0px
offset-path ~ none | <offset-path-fn> || <coord-box> ~ none
offset-position ~ normal | auto | <position> ~ normal
offset-rotate ~ [ auto | reverse ] || <angle> ~ auto
opacity ~ <alpha> ~ 1
order ~ <integer> ~ 0
orphans ~ <integer [1,∞]> ~ 2 ~ i
outline-color ~ auto | <color> ~ auto
outline-offset ~ inset | <length> ~ 0px
outline-style ~ auto | none | dotted | dashed | solid | double | groove | ridge | inset | outset ~ none
outline-width ~ <line-width> ~ medium
overflow-anchor ~ auto | none ~ auto
overflow-block ~ visible | hidden | clip | scroll | auto ~ visible
overflow-clip-margin ~ <visual-box> || <length> ~ 0px
overflow-inline ~ visible | hidden | clip | scroll | auto ~ visible
overflow-wrap ~ normal | break-word | anywhere ~ normal ~ i
overflow-x ~ visible | hidden | clip | scroll | auto | overlay | -webkit-paged-x ~ visible
overflow-y ~ visible | hidden | clip | scroll | auto | overlay ~ visible
overlay ~ none | auto ~ none
overscroll-behavior-block ~ contain | none | auto | chain ~ auto
overscroll-behavior-inline ~ contain | none | auto | chain ~ auto
overscroll-behavior-x ~ contain | none | auto | chain ~ auto
overscroll-behavior-y ~ contain | none | auto | chain ~ auto
padding-top ~ <lp0> ~ 0px
padding-right ~ <lp0> ~ 0px
padding-bottom ~ <lp0> ~ 0px
padding-left ~ <lp0> ~ 0px
padding-block-start ~ <lp0> ~ 0px
padding-block-end ~ <lp0> ~ 0px
padding-inline-start ~ <lp0> ~ 0px
padding-inline-end ~ <lp0> ~ 0px
page ~ auto | <custom-ident> ~ auto
paint-order ~ normal | [fill | stroke | markers]{1,3} ~ normal ~ i
perspective ~ none | <length [0,∞]> ~ none
perspective-origin ~ <position> ~ 50% 50%
pointer-events ~ auto | none | visiblepainted | visiblefill | visiblestroke | visible | painted | fill | stroke | all | bounding-box ~ auto ~ i
position ~ static | relative | absolute | sticky | fixed | -webkit-sticky ~ static
position-anchor ~ auto | none | normal | <dashed-ident> ~ normal
position-area ~ none | <area> ~ none
position-try-fallbacks ~ none | [ <dashed-ident> || <try-tactic> | <area> ]# ~ none
position-try-order ~ normal | most-width | most-height | most-block-size | most-inline-size ~ normal
position-visibility ~ always | anchor-valid || [ anchor-visible | anchors-visible ] || no-overflow ~ anchor-visible
print-color-adjust ~ economy | exact ~ economy ~ i
quotes ~ auto | none | [ <string> <string> ]+ ~ auto ~ i
r ~ <lp0> ~ 0px
reading-flow ~ normal | source-order | flex-visual | flex-flow | grid-rows | grid-columns | grid-order ~ normal
reading-order ~ <integer> ~ 0
resize ~ none | both | horizontal | vertical | block | inline ~ none
right ~ auto | <inset-value> ~ auto
rotate ~ none | <angle> | [ x | y | z | <number>{3} ] && <angle> ~ none
row-gap ~ normal | <lp0> ~ normal
row-rule-inset-cap-start ~ <length-percentage> | overlap-join ~ 0px
row-rule-inset-cap-end ~ <length-percentage> | overlap-join ~ 0px
row-rule-inset-junction-start ~ <length-percentage> | overlap-join ~ 0px
row-rule-inset-junction-end ~ <length-percentage> | overlap-join ~ 0px
row-rule-break ~ none | normal | intersection ~ normal
row-rule-color ~ <gap-color-list> ~ currentcolor
row-rule-style ~ <gap-style-list> ~ none
row-rule-visibility-items ~ all | around | between | normal ~ normal
row-rule-width ~ <gap-width-list> ~ medium
rule-overlap ~ row-over-column | column-over-row ~ row-over-column
ruby-align ~ start | center | space-between | space-around ~ space-around ~ i
ruby-merge ~ separate | merge | auto ~ separate ~ i
ruby-overhang ~ auto | spaces | none ~ auto ~ i
ruby-position ~ [ alternate || [ over | under ] ] | inter-character ~ alternate ~ i
rx ~ auto | <lp0> ~ auto
ry ~ auto | <lp0> ~ auto
scale ~ none | <np>{1,3} ~ none
scroll-behavior ~ auto | smooth | instant ~ auto
scroll-initial-target ~ none | nearest ~ none
scroll-margin-top ~ <length> ~ 0px
scroll-margin-right ~ <length> ~ 0px
scroll-margin-bottom ~ <length> ~ 0px
scroll-margin-left ~ <length> ~ 0px
scroll-margin-block-start ~ <length> ~ 0px
scroll-margin-block-end ~ <length> ~ 0px
scroll-margin-inline-start ~ <length> ~ 0px
scroll-margin-inline-end ~ <length> ~ 0px
scroll-marker-group ~ none | [ before | after ] [ tabs | links ]? ~ none
scroll-padding-top ~ auto | <lp0> ~ auto
scroll-padding-right ~ auto | <lp0> ~ auto
scroll-padding-bottom ~ auto | <lp0> ~ auto
scroll-padding-left ~ auto | <lp0> ~ auto
scroll-padding-block-start ~ auto | <lp0> ~ auto
scroll-padding-block-end ~ auto | <lp0> ~ auto
scroll-padding-inline-start ~ auto | <lp0> ~ auto
scroll-padding-inline-end ~ auto | <lp0> ~ auto
scroll-snap-align ~ [ none | start | end | center ]{1,2} ~ none
scroll-snap-stop ~ normal | always ~ normal
scroll-snap-type ~ none | [ x | y | block | inline | both ] [ mandatory | proximity ]? ~ none
scroll-target-group ~ none | auto ~ none
scroll-timeline-axis ~ [ block | inline | x | y ]# ~ block
scroll-timeline-name ~ [ none | <dashed-ident> ]# ~ none
scrollbar-color ~ auto | <color>{2} ~ auto ~ i
scrollbar-gutter ~ auto | stable && both-edges? ~ auto
scrollbar-width ~ auto | thin | none ~ auto
shape-image-threshold ~ <alpha> ~ 0
shape-margin ~ <lp0> ~ 0px
shape-outside ~ none | <shape-basic-shape> || <shape-box> | <image> ~ none
shape-rendering ~ auto | optimizespeed | crispedges | geometricprecision ~ auto ~ i
speak ~ none | normal | spell-out | digits | literal-punctuation | no-punctuation ~ normal ~ i
stop-color ~ <color> ~ black
stop-opacity ~ <alpha> ~ 1
stroke ~ <paint-value> ~ none ~ i
stroke-dasharray ~ none | [ <lp0> | <number [0,∞]> ]+# ~ none ~ i
stroke-dashoffset ~ <lp> | <number> ~ 0 ~ i
stroke-linecap ~ butt | round | square ~ butt ~ i
stroke-linejoin ~ miter | miter-clip | round | bevel | arcs ~ miter ~ i
stroke-miterlimit ~ <number [0,∞]> ~ 4 ~ i
stroke-opacity ~ <alpha> ~ 1 ~ i
stroke-width ~ <lp0> | <number [0,∞]> ~ 1px ~ i
tab-size ~ <number [0,∞]> | <length [0,∞]> ~ 8 ~ i
table-layout ~ auto | fixed ~ auto
text-align ~ start | end | left | right | center | justify | justify-all | match-parent | -webkit-left | -webkit-right | -webkit-center ~ start ~ i
text-align-all ~ start | end | left | right | center | justify | match-parent ~ start ~ i
text-align-last ~ auto | start | end | left | right | center | justify | match-parent ~ auto ~ i
text-anchor ~ start | middle | end ~ start ~ i
text-autospace ~ normal | auto | no-autospace | [ ideograph-alpha || ideograph-numeric || punctuation ] || [ insert | replace ] ~ normal ~ i
text-box-edge ~ auto | alphabetic | [ text | cap | ex | ideographic | ideographic-ink ] [ text | alphabetic | ideographic | ideographic-ink ]? ~ auto ~ i
text-box-trim ~ none | trim-start | trim-end | trim-both ~ none
text-combine-upright ~ none | all | digits <integer [2,4]>? ~ none ~ i
text-decoration-color ~ <color> ~ currentcolor
text-decoration-inset ~ auto | <lp>{1,2} ~ 0px
text-decoration-line ~ none | underline || overline || line-through || blink | spelling-error | grammar-error ~ none
text-decoration-skip-ink ~ auto | none | all ~ auto ~ i
text-decoration-skip-spaces ~ none | all | start || end ~ start end ~ i
text-decoration-style ~ solid | double | dotted | dashed | wavy ~ solid
text-decoration-thickness ~ auto | from-font | <lp> ~ auto
text-emphasis-color ~ <color> ~ currentcolor ~ i
text-emphasis-position ~ auto | [ over | under ] && [ right | left ]? ~ auto ~ i
text-emphasis-style ~ none | [ filled | open ] || [ dot | circle | double-circle | triangle | sesame ] | <string> ~ none ~ i
text-fit ~ none | [ grow | shrink ] [ consistent | per-line | per-line-all ]? <percentage [0,∞]>? ~ none ~ i
text-group-align ~ none | start | end | left | right | center ~ none
text-indent ~ <lp> && hanging? && each-line? ~ 0px ~ i
text-justify ~ auto | none | inter-word | inter-character | distribute ~ auto ~ i
text-orientation ~ mixed | upright | sideways | sideways-right ~ mixed ~ i
text-overflow ~ [ clip | ellipsis | <string> ]{1,2} ~ clip
text-rendering ~ auto | optimizeSpeed | optimizeLegibility | geometricPrecision ~ auto ~ i
text-shadow ~ none | <text-shadow-one># ~ none ~ i
text-size-adjust ~ none | auto | <percentage [0,∞]> ~ auto ~ i
text-spacing-trim ~ normal | space-all | space-first | trim-start | trim-both | trim-all | auto ~ normal ~ i
text-transform ~ none | [ capitalize | uppercase | lowercase ] || full-width || full-size-kana | math-auto ~ none ~ i
text-underline-offset ~ auto | <lp> ~ auto ~ i
text-underline-position ~ auto | [ from-font | under ] || [ left | right ] ~ auto ~ i
text-wrap-mode ~ wrap | nowrap ~ wrap ~ i
text-wrap-style ~ auto | balance | stable | pretty ~ auto ~ i
timeline-scope ~ none | all | <dashed-ident># ~ none
top ~ auto | <inset-value> ~ auto
touch-action ~ auto | none | manipulation | [ pan-x | pan-left | pan-right ] || [ pan-y | pan-up | pan-down ] || pinch-zoom ~ auto
transform ~ none | <transform-fn>+ ~ none
transform-box ~ content-box | border-box | fill-box | stroke-box | view-box ~ view-box
transform-origin ~ <transform-origin-value> ~ 50% 50%
transform-style ~ flat | preserve-3d ~ flat
transition-behavior ~ [ normal | allow-discrete ]# ~ normal
transition-delay ~ <time># ~ 0s
transition-duration ~ <time [0,∞]># ~ 0s
transition-property ~ none | [ all | <custom-ident^none> ]# ~ all
transition-timing-function ~ <easing># ~ ease
translate ~ none | <lp> [ <lp> <length>? ]? ~ none
unicode-bidi ~ normal | embed | isolate | bidi-override | isolate-override | plaintext | -webkit-isolate ~ normal
user-select ~ auto | text | none | contain | all ~ auto
vector-effect ~ none | non-scaling-stroke | non-scaling-size | non-rotation | fixed-position ~ none
vertical-align ~ baseline | sub | super | text-top | text-bottom | middle | top | bottom | -webkit-baseline-middle | <lp> ~ baseline
view-timeline-axis ~ [ block | inline | x | y ]# ~ block
view-timeline-inset ~ [ [ auto | <lp> ]{1,2} ]# ~ auto
view-timeline-name ~ [ none | <dashed-ident> ]# ~ none
view-transition-class ~ none | <custom-ident^none>+ ~ none
view-transition-group ~ normal | contain | nearest | <custom-ident> ~ normal
view-transition-name ~ none | match-element | <custom-ident^auto> ~ none
visibility ~ visible | hidden | collapse ~ visible ~ i
white-space-collapse ~ collapse | preserve | preserve-breaks | preserve-spaces | break-spaces ~ collapse ~ i
white-space-trim ~ none | discard-before || discard-after || discard-inner ~ none
widows ~ <integer [1,∞]> ~ 2 ~ i
width ~ auto | <lp0> | <size-word> ~ auto
will-change ~ auto | [ scroll-position | contents | <custom-ident^will-change,none,all,auto> ]# ~ auto
word-break ~ normal | break-all | keep-all | break-word | auto-phrase | manual ~ normal ~ i
word-space-transform ~ <word-space-xf> ~ none ~ i
word-spacing ~ normal | <lp> ~ normal ~ i
writing-mode ~ horizontal-tb | vertical-rl | vertical-lr | sideways-rl | sideways-lr | lr | lr-tb | rl | rl-tb | tb | tb-rl ~ horizontal-tb ~ i
x ~ <lp> ~ 0px
y ~ <lp> ~ 0px
z-index ~ auto | <integer> ~ auto
zoom ~ normal | <number [0,∞]> | <percentage [0,∞]> ~ 1
-webkit-box-align ~ stretch | start | end | center | baseline ~ stretch
-webkit-box-direction ~ normal | reverse ~ normal
-webkit-box-flex ~ <number> ~ 0
-webkit-box-ordinal-group ~ <integer> ~ 1
-webkit-box-orient ~ horizontal | vertical | inline-axis | block-axis ~ horizontal
-webkit-box-pack ~ start | end | center | justify ~ start
-webkit-box-reflect ~ none | [ above | below | left | right ] <lp>? <image>? ~ none
-webkit-border-image ~ none | <any> ~ none
-webkit-font-smoothing ~ auto | none | antialiased | subpixel-antialiased ~ auto ~ i
-webkit-locale ~ auto | <string> ~ auto ~ i
-webkit-mask-box-image ~ none | <any> ~ none
-webkit-rtl-ordering ~ logical | visual ~ logical ~ i
-webkit-tap-highlight-color ~ <color> ~ rgba(0, 0, 0, 0.18) ~ i
-webkit-text-fill-color ~ <color> ~ currentcolor ~ i
-webkit-text-security ~ none | disc | circle | square ~ none ~ i
-webkit-text-stroke-color ~ <color> ~ currentcolor ~ i
-webkit-text-stroke-width ~ <line-width> ~ 0px ~ i
-webkit-user-drag ~ auto | none | element ~ auto
-webkit-user-modify ~ read-only | read-write | read-write-plaintext-only ~ read-only ~ i
`, l => { const p = l.split(' ~ '); PROPS.set(p[0], { name: p[0], syntax: p[1], initial: p[2], inherited: p[3] === 'i' }); });

// ------------------------------------------------- pieces that need care
const oneOf = text => text.split(' ');
const texts = ps => ps.map(p => (typeof p === 'string' ? p : p.s));
const num = s => /^[-+]?[\d.]+(e[-+]?\d+)?$/.test(s);
SYNTAX.az = (T, i, k) => { const t = T[i]; return t && t.t === 'n' && t.n === 0 ? k(i + 1, ['0deg']) : null; };
SYNTAX.hash = (T, i, k) => { const t = T[i]; return t && t.t === 'h' && t.id ? k(i + 1, ['#' + t.v]) : null; };
SYNTAX['name-string'] = (T, i, k) => { const t = T[i]; if (!t || t.t !== 's' || t.v === '') return null; const l = low(t.v); return k(i + 1, [l === 'none' || l === 'default' || WIDE.has(l) ? CSSV.strText(t.v) : CSSV.idText(t.v)]); };
SYNTAX['string-url'] = (T, i, k) => { const t = T[i]; return t && t.t === 's' ? k(i + 1, [CSSV.urlText(t.v)]) : null; };
SYNTAX['grid-int'] = (T, i, k) => { const s = T[i] && LEAF.integer(T[i]); return s && s !== '0' ? k(i + 1, [s]) : null; };
SYNTAX['lang-string'] = (T, i, k) => { const t = T[i]; return t && t.t === 's' && /^[ -~]{1,4}$/.test(t.v) ? k(i + 1, [CSSV.strText(t.v.replace(/ +$/, ''))]) : null; };
SYNTAX['tag-string'] = (T, i, k) => { const t = T[i]; return t && t.t === 's' && /^[ -~]{4}$/.test(t.v) ? k(i + 1, [CSSV.strText(t.v)]) : null; };
// SVG path data in its canonical form, or null when it's broken.
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const pathText = (s, tokens = false) => {
  const out = [], re = /[ \t\n\r\f]*,?[ \t\n\r\f]*([+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?)/iy, flag = /[ \t\n\r\f]*,?[ \t\n\r\f]*([01])/y;
  let i = 0, cmd = '', first = true;
  const num = r => { r.lastIndex = i; const m = r.exec(s); if (!m) return null; i = r.lastIndex; return CSSV.numText(+m[1]); };
  for (;;) {
    while (i < s.length && /[ \t\n\r\f]/.test(s[i])) i++;
    if (i >= s.length) break;
    if (/[a-z]/i.test(s[i])) { cmd = s[i++]; if (!(cmd.toUpperCase() in ARGS) || (first && cmd.toUpperCase() !== 'M')) return null; if (cmd === 'z' || cmd === 'Z') { out.push('Z'); cmd = ''; continue; } } else { if (!cmd) return null; if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l'; }
    first = false;
    out.push(cmd);
    const n = ARGS[cmd.toUpperCase()];
    for (let j = 0; j < n; j++) { const v = num(n === 7 && (j === 3 || j === 4) ? flag : re); if (v === null) return null; out.push(v); }
  }
  return tokens ? (out.length ? out : null) : out.join(' ') || null;
};
// The specified value retains relative commands. CSSOM exposes the resolved
// path and path-to-path animations pair its absolute control points.
const pathData = (text, absolute) => {
  const match = /^path\(\s*(?:(evenodd|nonzero)\s*,\s*)?(["'])(.*?)\2\s*\)(.*)$/i.exec(text);
  if (!match) return null;
  const tokens = pathText(match[3], true);
  if (!tokens) return null;
  const segments = [];
  let x = 0, y = 0, sx = 0, sy = 0;
  for (let i = 0; i < tokens.length;) {
    const cmd = tokens[i++], kind = cmd.toUpperCase(), n = ARGS[kind];
    const args = tokens.slice(i, i + n).map(Number);
    i += n;
    if (absolute) {
      if (cmd !== kind) {
        if (kind === 'H') args[0] += x;
        else if (kind === 'V') args[0] += y;
        else for (let j = kind === 'A' ? 5 : 0; j < n; j += 2) {
          args[j] += x;
          args[j + 1] += y;
        }
      }
      if (kind === 'H') x = args[0];
      else if (kind === 'V') y = args[0];
      else if (kind === 'Z') { x = sx; y = sy; }
      else {
        x = args[n - 2]; y = args[n - 1];
        if (kind === 'M') { sx = x; sy = y; }
      }
    }
    segments.push([absolute ? kind : cmd, args]);
  }
  return { segments, fill: match[1] === 'evenodd' ? 'evenodd, ' : '', box: match[4] };
};
const pathValue = ({segments, fill, box}) => {
  const parts = [];
  for (const [cmd, args] of segments) parts.push(cmd, ...args.map(CSSV.numText));
  return 'path(' + fill + '"' + parts.join(' ') + '")' + box;
};
SYNTAX['path-string'] = (T, i, k) => { const t = T[i], s = t && t.t === 's' ? pathText(t.v) : null; return s === null ? null : k(i + 1, [CSSV.strText(s)]); };
const STYLES = new Set('decimal decimal-leading-zero arabic-indic armenian upper-armenian lower-armenian bengali cambodian khmer cjk-decimal devanagari georgian gujarati gurmukhi hebrew kannada lao malayalam mongolian myanmar oriya persian lower-roman upper-roman tamil telugu thai tibetan lower-alpha lower-latin upper-alpha upper-latin lower-greek hiragana hiragana-iroha katakana katakana-iroha disc circle square disclosure-open disclosure-closed cjk-earthly-branch cjk-heavenly-stem japanese-informal japanese-formal korean-hangul-formal korean-hanja-informal korean-hanja-formal simp-chinese-informal simp-chinese-formal trad-chinese-informal trad-chinese-formal cjk-ideographic ethiopic-numeric'.split(' '));
SYNTAX['counter-name'] = (T, i, k) => { const t = T[i], s = t && t.l !== 'none' ? LEAF['custom-ident'](t) : null; return s ? k(i + 1, [STYLES.has(t.l) ? t.l : s]) : null; };
SYNTAX.target = 'target-counter( [ <string> | <url> ] , <custom-ident> [ , <counter-style> ]? ) | target-text( [ <string> | <url> ] )';
SYNTAX['sub-list'] = '[ <sub-names> | <name-repeat> ]+';
SERIAL['sub-list'] = ps => (texts(ps).filter(s => s.startsWith('repeat(auto-fill')).length > 1 ? null : ps);
SYNTAX['cursor-set'] = 'image-set( [ [ <url> | <string-url> ] [ <resolution> || type( <string> ) ]? ]# ) | -webkit-image-set( [ [ <url> | <string-url> ] [ <resolution> || type( <string> ) ]? ]# )';
SYNTAX['cursor-ld'] = 'light-dark( [ <url> | <cursor-set> ] , [ <url> | <cursor-set> ] )';
SYNTAX['attr()'] = 'attr( <ident> <any> )';
SYNTAX['clip-rect'] = 'rect( [ <length> | auto ] , [ <length> | auto ] , [ <length> | auto ] , [ <length> | auto ] ) | rect( [ <length> | auto ]{4} )';
SYNTAX['hanging-punc'] = (T, i, k) => {
  if (T[i] && T[i].t === 'i' && T[i].l === 'none') return k(i + 1, ['none']);
  const out = []; let hasFirst = false, hasEnd = false, hasLast = false, j = i;
  while (j < T.length && T[j].t === 'i') {
    const w = T[j].l;
    if (w === 'first' && !hasFirst) { hasFirst = true; out.push(w); j++; }
    else if ((w === 'force-end' || w === 'allow-end') && !hasEnd) { hasEnd = true; out.push(w); j++; }
    else if (w === 'last' && !hasLast) { hasLast = true; out.push(w); j++; }
    else break;
  }
  return out.length ? k(j, out) : null;
};
SYNTAX['word-space-xf'] = (T, i, k) => {
  if (T[i] && T[i].t === 'i' && T[i].l === 'none') return k(i + 1, ['none']);
  const out = []; let hasSp = false, hasAuto = false, j = i;
  while (j < T.length && T[j].t === 'i') {
    const w = T[j].l;
    if ((w === 'space' || w === 'ideographic-space') && !hasSp) { hasSp = true; out.push(w); j++; }
    else if (w === 'auto-phrase' && !hasAuto) { hasAuto = true; out.push(w); j++; }
    else break;
  }
  return hasSp ? k(j, out) : null;
};
SYNTAX['grid-lanes-dir'] = (T, i, k) => {
  if (!T[i] || T[i].t !== 'i') return null;
  if (T[i].l === 'normal') return k(i + 1, ['normal']);
  if (T[i].l !== 'row' && T[i].l !== 'column') return null;
  const axis = T[i].l; let j = i + 1; const rev = [];
  while (j < T.length && T[j].t === 'i' && (T[j].l === 'fill-reverse' || T[j].l === 'track-reverse') && !rev.includes(T[j].l)) rev.push(T[j++].l);
  if (CSSV.computed() && rev.length === 2) return k(j, [axis, 'fill-reverse', 'track-reverse']);
  return k(j, [axis, ...rev]);
};
SYNTAX['try-tactic'] = (T, i, k) => { const s = []; while (T[i] && T[i].t === 'i' && /^flip-(block|inline|start|x|y)$/.test(T[i].l) && !s.includes(T[i].l)) s.push(T[i++].l); return s.length ? k(i, s) : null; };
SYNTAX.palette = '<dashed-ident> | palette-mix( <interpolation> , [ [ normal | light | dark | <palette> ] && <percentage [0,100]>? ]#{2} )';
SERIAL.palette = ps => {
  const s = texts(ps);
  if (!CSSV.computed() || s.length !== 1 || !s[0].startsWith('palette-mix(')) return s;
  const inner = s[0].slice(12, -1);
  const parts = splitList(inner);
  if (parts.length !== 3) return s;
  const parseStop = str => {
    const p = splitTop(str.trim());
    let pct = null, pal = [];
    for (const x of p) {
      if (x.endsWith('%')) pct = parseFloat(x);
      else pal.push(x);
    }
    return [pal.join(' '), pct];
  };
  let [a, p1] = parseStop(parts[1]), [b, p2] = parseStop(parts[2]);
  if (p1 === null && p2 === null) return [`palette-mix(${parts[0].trim()}, ${a}, ${b})`];
  if (p1 !== null && p2 === null) p2 = Math.round((100 - p1) * 1e6) / 1e6;
  else if (p1 === null && p2 !== null) p1 = Math.round((100 - p2) * 1e6) / 1e6;
  if (p1 === 50 && p2 === 50) return [`palette-mix(${parts[0].trim()}, ${a}, ${b})`];
  return [`palette-mix(${parts[0].trim()}, ${a} ${CSSV.numText(p1)}%, ${b} ${CSSV.numText(p2)}%)`];
};
SYNTAX['dynamic-range'] = 'standard | no-limit | constrained | dynamic-range-limit-mix( [ <dynamic-range> && <percentage [0,100]> ]#{1,} )';
SYNTAX['transform-origin-value'] = '[ [ left | center | right ] && [ top | center | bottom ] ] <length>? | [ left | center | right | <lp> ] [ top | center | bottom | <lp> ] <length>? | left | center | right | top | bottom | <lp>';
SYNTAX['display-value'] = '[ block | inline | run-in ] || [ flow | flow-root | table | flex | grid | ruby | math | grid-lanes ] | [ block | inline | run-in ]? && [ flow | flow-root ]? && list-item | table-row-group | table-header-group | table-footer-group | table-row | table-cell | table-column-group | table-column | table-caption | ruby-base | ruby-text | ruby-base-container | ruby-text-container | contents | none | inline-block | inline-table | inline-flex | inline-grid | inline-grid-lanes | -webkit-box | -webkit-inline-box | -webkit-flex | -webkit-inline-flex';
SERIAL['display-value'] = ps => {
  const s = texts(ps), has = x => s.includes(x), outer = s.find(x => x === 'block' || x === 'inline' || x === 'run-in') || '', inner = s.find(x => ['flow', 'flow-root', 'table', 'flex', 'grid', 'ruby', 'math', 'grid-lanes'].includes(x)) || '';
  if (has('list-item')) return [[outer && outer !== 'block' ? outer : '', inner === 'flow-root' ? inner : '', 'list-item'].filter(Boolean).join(' ')];
  if (s.length === 1 && !inner && !outer) return [s[0] === '-webkit-flex' ? 'flex' : s[0] === '-webkit-inline-flex' ? 'inline-flex' : s[0]];
  if (!inner || inner === 'flow') return [outer || 'block'];
  const out = outer || (inner === 'ruby' ? 'inline' : inner === 'math' ? 'inline' : 'block');
  if (out === 'block') return [inner === 'ruby' || inner === 'math' ? 'block ' + inner : inner];
  if (out === 'inline') return [inner === 'flow-root' ? 'inline-block' : inner === 'ruby' || inner === 'math' ? inner : inner === 'grid-lanes' ? 'inline grid-lanes' : 'inline-' + inner];
  return [out + ' ' + inner];
};
const twice = ps => { const s = texts(ps); return s.length === 2 && s[0] === s[1] ? [s[0]] : s; };
const four = s => { let [a, b = a, c = a, d = b] = s; return d === b ? (c === a ? (b === a ? [a] : [a, b]) : [a, b, c]) : [a, b, c, d]; };
const box4 = ps => four(texts(ps));
const KX = new Set(['left', 'right', 'x-start', 'x-end']), KY = new Set(['top', 'bottom', 'y-start', 'y-end']);
const PX = { left: '0%', center: '50%', right: '100%', top: '0%', bottom: '100%', 'x-start': '0%', 'x-end': '100%', 'y-start': '0%', 'y-end': '100%' };
// left and friends, computed: the distance from the start edge.
// Percentage positions with a zero length resolve to percentages, even
// for right and bottom offsets and when subtraction produced negative zero.
const positionValue = v => v.replace(/^calc\((-?[\d.]+%) [+-] 0px\)$/, '$1');
const fromEnd = v => {
  if (v.endsWith('%') && !v.includes('(')) return CSSV.numText(100 - parseFloat(v)) + '%';
  const t = tokenize(`calc(100% - ${v.startsWith('calc(') ? v.slice(4) : v})`);
  return positionValue(CSSV.numeric(t[0], 'length-percentage'));
};
const positioned = ps => {
  let s = texts(ps).join(' ').match(/(?:[^\s(]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))+/g);
  if (s.length === 1) s = KY.has(s[0]) ? ['center', s[0]] : [s[0], 'center'];
  if (s.length === 3) {
    // left 1px top · left top 1px · center top 1px
    const xs = s.findIndex(v => KX.has(v)), ys = s.findIndex(v => KY.has(v));
    if (!CSSV.computed()) return s;
    if (ys === 0) s = KX.has(s[1]) ? [s[1], s[2], s[0], ''] : s[1] === 'center' ? ['center', '', s[0], ''] : [s[2], '', s[0], s[1]];
    else if (ys === 2) s = [s[0], s[1], s[2], ''];
    else if (ys === 1) s = [s[0], '', s[1], s[2]];
    else if (xs === 0) s = [s[0], s[1], s[2], ''];
  }
  if (!CSSV.computed()) return s;
  const ctx = CSSV.computed() || {};
  const hasLogical = s.some(v => v === 'x-start' || v === 'x-end' || v === 'y-start' || v === 'y-end');
  if (hasLogical) CSSV.useCtx();
  const wm = ctx.wm || 'horizontal-tb', rtl = ctx.dir === 'rtl';
  const flipX = wm === 'vertical-rl' || wm === 'sideways-rl' || ((wm === 'horizontal-tb') && rtl);
  const flipY = (wm === 'vertical-rl' || wm === 'vertical-lr' || wm === 'sideways-rl') ? rtl : wm === 'sideways-lr' ? !rtl : false;
  const resolveSide = k => k === 'x-start' ? (flipX ? 'right' : 'left') : k === 'x-end' ? (flipX ? 'left' : 'right') : k === 'y-start' ? (flipY ? 'bottom' : 'top') : k === 'y-end' ? (flipY ? 'top' : 'bottom') : k;
  if (s.length === 2) return s.map(v => { const r = resolveSide(v); return PX[r] || positionValue(r); });
  const edge = (k, v) => {
    const r = resolveSide(k);
    return r === 'center' ? '50%' : KX.has(r) || KY.has(r) ? (r === 'right' || r === 'bottom' ? fromEnd(v || '0px') : positionValue(v || '0%')) : r;
  };
  return [edge(s[0], s[1]), edge(s[2], s[3])];
};
SERIAL.position = positioned;
SERIAL['bg-position'] = positioned;
SERIAL['bg-size'] = ps => { const s = texts(ps); return s.length === 2 && s[1] === 'auto' && s[0] === 'auto' ? ['auto'] : s.length === 1 && !['auto', 'cover', 'contain'].includes(s[0]) ? [s[0], 'auto'] : s; };
SERIAL['repeat-style'] = ps => { const s = texts(ps); if (s.length === 1) return s; if (s[0] === s[1]) return [s[0]]; if (s[0] === 'repeat' && s[1] === 'no-repeat') return ['repeat-x']; if (s[0] === 'no-repeat' && s[1] === 'repeat') return ['repeat-y']; return s; };
for (const p of ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius', 'border-start-start-radius', 'border-start-end-radius', 'border-end-start-radius', 'border-end-end-radius', 'border-spacing', 'border-image-repeat', 'scroll-snap-align', 'text-decoration-inset', 'mask-border-repeat']) SERIAL["'" + p] = twice;
SERIAL["'text-overflow"] = ps => { const s = texts(ps); return s.length === 2 && s[0] === s[1] ? [s[0]] : s; };
for (const p of ['border-image-width', 'border-image-outset', 'mask-border-width', 'mask-border-outset']) SERIAL["'" + p] = box4;
SERIAL["'border-image-slice"] = SERIAL["'mask-border-slice"] = ps => { const s = texts(ps), f = s.includes('fill'); return [...four(s.filter(x => x !== 'fill')), ...(f ? ['fill'] : [])]; };
SERIAL.radius = ps => { const s = texts(ps), i = s.indexOf('/'); const a = four(i < 0 ? s : s.slice(0, i)), b = four(i < 0 ? s : s.slice(i + 1)); return a.join() === b.join() ? a : [...a, '/', ...b]; };
const roundZero = (s, shape) => { const i = s.indexOf('round'); if (i < 0) return shape(s); const r = s.slice(i + 1); return r.every(v => v === '/' || v === '0px') ? shape(s.slice(0, i)) : [...shape(s.slice(0, i)), 'round', ...r]; };
SERIAL['inset()'] = ps => roundZero(texts(ps), four);
SERIAL['xywh()'] = ps => roundZero(texts(ps), x => x);
SERIAL['rect()'] = ps => roundZero(texts(ps), x => x);
SERIAL['circle()'] = ps => { const s = texts(ps); if (s[0] === 'closest-side') s.shift(); return s; };
SERIAL['ellipse()'] = ps => { const s = texts(ps); if (s[0] === 'closest-side' && s[1] === 'closest-side') s.splice(0, 2); else if (s[0] === 'closest-side' && (s.length === 1 || s[1] === 'at')) s.splice(0, 1); return s; };
SERIAL['polygon()'] = ps => {
  const s = texts(ps);
  if (s[0] === 'nonzero') s.shift();
  const i = s.indexOf('round');
  if (i >= 0 && s[i + 1] === '0px') s.splice(i, 2);
  if (s[0] === ',') s.shift();
  return s;
};
SERIAL['path()'] = ps => { const s = texts(ps); return s[0] === 'nonzero' ? s.slice(2) : s; };
SERIAL['ray-args'] = ps => texts(ps).filter(x => x !== 'closest-side');
SERIAL['arc-end'] = ps => { const s = texts(ps), r = s.indexOf('rotate'); if (r >= 0 && /^0(deg|rad|grad|turn)$/.test(s[r + 1])) s.splice(r, 2); return s.filter(x => x !== 'small' && x !== 'ccw'); };
SERIAL['to-control'] = ps => { const s = texts(ps); return s[s.length - 2] === 'from' && s[s.length - 1] === 'origin' ? s.slice(0, -2) : s; };
SERIAL['by-control'] = ps => { const s = texts(ps); return s[s.length - 2] === 'from' && s[s.length - 1] === 'start' ? s.slice(0, -2) : s; };
SERIAL['shape()'] = ps => { const s = texts(ps); return s[0] === 'nonzero' ? s.slice(1) : s; };
SERIAL["'clip-path"] = SERIAL["'shape-outside"] = ps => { const s = texts(ps); return s.length === 2 && s[1] === (s.box || 'border-box') ? [s[0]] : s; };
SERIAL["'shape-outside"] = ps => { const s = texts(ps); return s.length === 2 && s[1] === 'margin-box' ? [s[0]] : s; };
SERIAL["'offset-path"] = SERIAL["'clip-path"];
const bgPosAxis = (isX) => ps => {
  const s = texts(ps);
  if (!CSSV.computed()) return s;
  const ctx = CSSV.computed() || {};
  const hasLogical = s.some(v => v === 'x-start' || v === 'x-end' || v === 'y-start' || v === 'y-end');
  if (hasLogical && s.length === 1) return s;
  if (hasLogical) CSSV.useCtx();
  const wm = ctx.wm || 'horizontal-tb', rtl = ctx.dir === 'rtl';
  const flipX = wm === 'vertical-rl' || wm === 'sideways-rl' || (wm === 'horizontal-tb' && rtl);
  const flipY = (wm === 'vertical-rl' || wm === 'vertical-lr' || wm === 'sideways-rl') ? rtl : wm === 'sideways-lr' ? !rtl : false;
  const resolve = w => w === 'x-start' ? (flipX ? 'right' : 'left') : w === 'x-end' ? (flipX ? 'left' : 'right') : w === 'y-start' ? (flipY ? 'bottom' : 'top') : w === 'y-end' ? (flipY ? 'top' : 'bottom') : w;
  const out = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    if (cur.length === 1) {
      const w = resolve(cur[0]);
      out.push(w === 'center' ? '50%' : (w === 'left' || w === 'top') ? '0%' : (w === 'right' || w === 'bottom') ? '100%' : positionValue(w));
    } else {
      const k = resolve(cur[0]), v = cur[1];
      if (k === 'left' || k === 'top') out.push(positionValue(v));
      else if (k === 'right' || k === 'bottom') out.push(fromEnd(v));
      else out.push(k, positionValue(v));
    }
    cur = [];
  };
  for (const x of s) if (x === ',') { flush(); out.push(','); } else cur.push(x);
  flush();
  return out;
};
SERIAL['light-dark-image'] = ps => {
  const s = texts(ps);
  if (!CSSV.computed()) return s;
  CSSV.useCtx();
  // s is ['light-dark(', a, ',', b, ')'] or joined inner? Check fnMatch: light-dark( ... ) is a function token
  const raw = s.length === 1 ? s[0] : s.join(' ');
  const m = /^light-dark\((.*)\)$/.exec(raw);
  if (!m) return s;
  const parts = splitList(m[1]);
  if (parts.length !== 2) return s;
  const pick = (CSSV.computed().dark && CSSV.computed().dark() ? parts[1] : parts[0]).trim();
  return [pick === 'none' ? 'image(rgba(0, 0, 0, 0))' : pick];
};
SERIAL["'background-position-x"] = bgPosAxis(true);
SERIAL["'background-position-y"] = bgPosAxis(false);
SERIAL["'background-clip"] = ps => {
  const s = texts(ps), out = [];
  let cur = [];
  const flush = () => {
    if (cur.length === 2 && cur.includes('border-area') && cur.includes('text')) out.push('border-area', 'text');
    else out.push(...cur);
    cur = [];
  };
  for (const x of s) if (x === ',') { flush(); out.push(','); } else cur.push(x);
  flush();
  return out;
};
SERIAL["'border-shape"] = ps => {
  const s = texts(ps);
  if (s.length <= 1) return s;
  const isBox = w => /^(border|padding|content|margin|fill|stroke|view|half-border)-box$/.test(w);
  const shapes = [];
  for (let i = 0; i < s.length; i++) {
    const sh = s[i];
    const box = i + 1 < s.length && isBox(s[i + 1]) ? s[++i] : '';
    shapes.push([sh, box]);
  }
  if (shapes.length === 2) {
    const b0 = shapes[0][1] || 'border-box', b1 = shapes[1][1] || 'padding-box';
    if (shapes[0][0] === shapes[1][0] && b0 === b1) shapes.splice(1, 1);
  }
  const out = [];
  shapes.forEach(([sh, box], idx) => {
    out.push(sh);
    const def = shapes.length === 1 ? 'half-border-box' : idx === 0 ? 'border-box' : 'padding-box';
    if (box && box !== def) out.push(box);
  });
  return out;
};
SERIAL["'box-shadow-blur"] = SERIAL["'box-shadow-spread"] = ps =>
  texts(ps).map(v => v === '0' && CSSV.computed() ? '0px' : v);
SERIAL["'box-shadow-color"] = ps => {
  const values = texts(ps);
  if (!values.includes(',') || CSSV.computed()) return values;
  return values.map(v => {
    const bytes = CSSV.bytesOf({ l: v });
    return bytes ? CSSV.rgbText(...bytes) : v;
  });
};
SERIAL["'box-shadow-offset"] = ps => {
  const s = texts(ps), out = [];
  let cur = [];
  const flush = () => {
    if (cur.length === 2 && cur[0] === cur[1] && CSSV.computed()) out.push(cur[0] === '0' ? '0px' : cur[0]);
    else out.push(...cur);
    cur = [];
  };
  for (const x of s) if (x === ',') { flush(); out.push(','); } else cur.push(x);
  flush();
  return out;
};
SERIAL["'margin-trim"] = ps => {
  const s = texts(ps);
  if (s.length === 2 && s.includes('block-start') && s.includes('block-end')) return ['block'];
  return s;
};
SERIAL["'max-lines"] = ps => {
  const s = texts(ps);
  if (s.length === 2 && s[0] === 'auto') return [s[1], 'auto'];
  return s;
};
SERIAL["'object-fit"] = ps => {
  const s = texts(ps);
  if (s.length === 2 && s.includes('contain') && s.includes('scale-down')) return ['scale-down'];
  if (s.length === 2 && s[0] === 'scale-down') return [s[1], 'scale-down'];
  return s;
};
SERIAL["'scroll-marker-group"] = ps => {
  const s = texts(ps);
  if (CSSV.computed() && s.length === 1 && (s[0] === 'before' || s[0] === 'after')) return [s[0], 'links'];
  return s;
};
const clampFilter = (fn, clamp1, defVal) => ps => {
  const s = texts(ps);
  if (!s.length) return CSSV.computed() ? [defVal] : [];
  let v = s[0];
  if (CSSV.computed() && v.endsWith('%') && !v.includes('(')) {
    let n = parseFloat(v) / 100;
    if (clamp1) n = Math.min(1, Math.max(0, n));
    return [CSSV.numText(n)];
  }
  if (clamp1 && !v.includes('(')) {
    if (v.endsWith('%')) { const n = Math.min(100, Math.max(0, parseFloat(v))); return [CSSV.numText(n) + '%']; }
    const n = Math.min(1, Math.max(0, parseFloat(v)));
    return [CSSV.numText(n)];
  }
  return s;
};
SERIAL['blur()'] = ps => { const s = texts(ps); return !s.length ? (CSSV.computed() ? ['0px'] : []) : s; };
SERIAL['hue-rotate()'] = ps => { const s = texts(ps); return !s.length ? (CSSV.computed() ? ['0deg'] : []) : s; };
for (const f of ['brightness', 'contrast', 'saturate']) SERIAL[f + '()'] = clampFilter(f, false, '1');
for (const f of ['grayscale', 'invert', 'opacity', 'sepia']) SERIAL[f + '()'] = clampFilter(f, true, '1');
SERIAL['steps()'] = ps => { const s = texts(ps); if (s[2] === 'jump-none' && !(+s[0] >= 2) && (num(s[0]) || /NaN/.test(s[0]))) return null; return s[2] === 'end' || s[2] === 'jump-end' ? [s[0]] : s; };
SERIAL['cubic-bezier()'] = ps => texts(ps);
SERIAL.easing = ps => { const s = texts(ps)[0]; if (s === 'step-start') return ['steps(1, start)']; if (s === 'step-end') return ['steps(1)']; return ps; };
SERIAL['linear()'] = ps => { const out = []; let n = 0; const stops = []; let cur = []; for (const s of texts(ps)) if (s === ',') { stops.push(cur); cur = []; } else cur.push(s); stops.push(cur); if (stops.length < 1) return null; stops.forEach(st => { const v = st.find(x => !x.endsWith('%')), pc = st.filter(x => x.endsWith('%')); if (n++) out.push(','); out.push(v, ...pc); }); return out; };
SERIAL['baseline-position'] = ps => { const s = texts(ps); return s.includes('last') ? ['last baseline'] : ['baseline']; };
SERIAL["'justify-items"] = ps => { const s = texts(ps); return s; };
SERIAL["'flex-wrap"] = ps => { const s = texts(ps); return s.length === 2 && s[0] === 'wrap' ? ['balance'] : s; };
SERIAL["'grid-auto-flow"] = ps => { const s = texts(ps); return s.length === 2 && s[0] === 'row' ? ['dense'] : s; };
SERIAL["'contain"] = ps => { const s = texts(ps).join(' '); return [!CSSV.computed() ? s : s === 'size layout style paint' ? 'strict' : s === 'layout style paint' ? 'content' : s]; };
SERIAL["'scroll-snap-type"] = ps => { const s = texts(ps); return s[1] === 'proximity' ? [s[0]] : s; };
// Paint operations retain their order. Omitted operations follow in SVG default order.
SERIAL["'paint-order"] = ps => {
  const s = texts(ps), all = ['fill', 'stroke', 'markers'];
  if (s[0] === 'normal') return s;
  if (new Set(s).size !== s.length) return null;
  const full = [...s, ...all.filter(x => !s.includes(x))];
  return full[1] === all.find(x => x !== full[0]) ? s.slice(0, 1) : s.slice(0, 2);
};
SERIAL["'text-emphasis-position"] = ps => { const s = texts(ps); return s.length === 2 && s[1] === 'right' ? [s[0]] : s; };
SERIAL["'text-emphasis-style"] = ps => {
  const s = texts(ps);
  if (CSSV.computed() && s.length === 1 && (s[0] === 'filled' || s[0] === 'open')) {
    CSSV.useCtx();
    const wm = (CSSV.computed() || {}).wm || 'horizontal-tb';
    const shape = wm.startsWith('vertical') || wm.startsWith('sideways') ? 'sesame' : 'circle';
    return s[0] === 'filled' ? [shape] : ['open', shape];
  }
  if (s.length === 2 && s[0] === 'filled') return [s[1]];
  return s;
};
SERIAL["'ruby-overhang"] = ps => texts(ps).map(x => x === 'none' ? 'spaces' : x);
SERIAL["'text-fit"] = ps => { const s = texts(ps); return CSSV.computed() ? s.filter(x => x !== 'consistent') : s; };
SERIAL["'ruby-position"] = ps => { const s = texts(ps); return s.length === 2 && s[1] === 'over' ? ['alternate'] : s; };
SERIAL["'font-size-adjust"] = ps => { const s = texts(ps); return s.length === 2 && s[0] === 'ex-height' ? [s[1]] : s; };
SERIAL['feature-tag'] = ps => { const s = texts(ps); return s[1] === '1' || s[1] === 'on' ? [s[0]] : s[1] === 'off' ? [s[0], '0'] : s; };
SERIAL['grid-line'] = ps => { const s = texts(ps); if (s[0] !== 'span') return s; const i = s.slice(1).find(x => /^[\d]/.test(x) || x.startsWith('calc')), n = s.slice(1).find(x => x !== i); return n && (i === '1' || !i) ? ['span', n] : ['span', i, ...(n ? [n] : [])]; };
SERIAL.ratio = ps => { const s = texts(ps); return s.length === 1 ? [s[0], '/', '1'] : s; };
// The unordered grammar returns the axis first, followed by the angle.
// All four components can be calc() expressions with identical text.
SERIAL["'rotate"] = ps => { const s = texts(ps); if (s.length === 1) return s; const a = s.pop(), r = s; if (r.length === 3) { const [x, y, z] = r; if (!r.some(v => v.includes('('))) { const back = a[0] === '-' ? a.slice(1) : a.includes('(') || +a.replace(/[a-z]+$/, '') === 0 ? a : '-' + a; if (+x === 0 && +y === 0 && +z) return [+z < 0 ? back : a]; if (+y === 0 && +z === 0 && +x) return ['x', +x < 0 ? back : a]; if (+x === 0 && +z === 0 && +y) return ['y', +y < 0 ? back : a]; } return [...r, a]; } return r[0] === 'z' ? [a] : [r[0], a]; };
const scaleRatios = ps => texts(ps).map(v =>
  v.endsWith('%') && !v.includes('(') ? CSSV.numText(parseFloat(v) / 100) : v);
for (const name of ['scale', 'scalex', 'scaley', 'scalez', 'scale3d']) SERIAL[name + '()'] = scaleRatios;
SERIAL["'scale"] = ps => { let s = scaleRatios(ps); if (s.length === 3 && s[2] === '1') s = s.slice(0, 2); return s.length === 2 && s[0] === s[1] ? [s[0]] : s; };
SERIAL["'translate"] = ps => { let s = texts(ps); const z = v => v === '0px'; if (s.length === 3 && z(s[2])) s = s.slice(0, 2); if (s.length === 2 && z(s[1])) s = s.slice(0, 1); return s; };
SERIAL['transform-origin-value'] = ps => { let s = texts(ps); if (s.length === 1) s = KY.has(s[0]) ? ['center', s[0]] : [s[0], 'center']; if (CSSV.computed() && s.length === 3 && s[2] === '0px') s = s.slice(0, 2); return CSSV.computed() ? s.map(v => PX[v] || positionValue(v)) : s; };
SERIAL['color-stop'] = SERIAL['angular-stop'] = ps => { const s = texts(ps); return s.length === 3 ? [`${s[0]} ${s[1]}, ${s[0]} ${s[2]}`] : s; };
SERIAL['linear-head'] = ps => { const s = texts(ps); if (s.join(' ').startsWith('to bottom') && (s.length === 2 || s[2] === 'in')) return s.length === 2 ? ['\0'] : s.slice(2); return s; };
const headless = ps => {
  const s = texts(ps), c = s.indexOf(','), i = s.indexOf('in');
  if (i >= 0 && i < c && s[i + 2] !== 'longer') {
    const modern = s.some((x, j) => j > c && /\b(color|lab|lch|oklab|oklch|color-mix)\(/.test(x));
    if (s[i + 1] === (modern ? 'oklab' : 'srgb')) s.splice(i, 2);
    if (s[0] === ',') return s.slice(1);
  }
  return s[0] === '\0' ? (s[1] === ',' ? s.slice(2) : s.slice(1)) : s;
};
for (const n of ['linear-gradient()', 'repeating-linear-gradient()', 'radial-gradient()', 'repeating-radial-gradient()', 'conic-gradient()', 'repeating-conic-gradient()']) SERIAL[n] = headless;
SERIAL['interpolation-space'] = ps => { const s = texts(ps); if (s[0] === 'xyz') s[0] = 'xyz-d65'; return s[1] === 'shorter' ? [s[0]] : s; };
SERIAL['radial-shape'] = ps => { let s = texts(ps); if (s.includes('ellipse')) s = s.filter(x => x !== 'ellipse'); if (s.length === 2 && s[0] === 'circle' && !['closest-side', 'closest-corner', 'farthest-side', 'farthest-corner'].includes(s[1])) s = [s[1]]; s = s.filter(x => x !== 'farthest-corner'); return s.length ? s : ['\0']; };
SERIAL['radial-head'] = ps => { let s = texts(ps).filter(x => x !== '\0'); const i = s.indexOf('at'); if (i >= 0 && ((s[i + 1] === 'center' && s[i + 2] === 'center') || (s[i + 1] === '50%' && s[i + 2] === '50%'))) s.splice(i, 3); return s.length ? s : ['\0']; };
SERIAL['conic-head'] = ps => { let s = texts(ps); if (s[0] === 'from' && /^0(deg|rad|grad|turn)$/.test(s[1])) s = s.slice(2); const i = s.indexOf('at'); if (i >= 0 && ((s[i + 1] === 'center' && s[i + 2] === 'center') || (s[i + 1] === '50%' && s[i + 2] === '50%'))) s.splice(i, 3); return s.length ? s : ['\0']; };
SERIAL['image-set-option'] = ps => {
  const s = texts(ps);
  if (s.length === 1 || s[1].startsWith('type(')) s.splice(1, 0, '1x');
  return s;
};
for (const f of ['counter()', 'counters()']) SERIAL[f] = ps => { const s = texts(ps); if (s[s.length - 1] === 'decimal' && s.length > (f === 'counter()' ? 2 : 4)) return s.slice(0, -2); return s; };
SERIAL['symbols()'] = ps => { const s = texts(ps); return s[0] === 'symbolic' ? s.slice(1) : s; };
for (const p of ['counter-increment', 'counter-reset', 'counter-set']) SERIAL["'" + p] = ps => { const s = texts(ps), out = []; if (s[0] === 'none') return s; s.forEach((x, i) => { out.push(x); if (!num(x) && !x.startsWith('calc') && !(s[i + 1] && (num(s[i + 1]) || s[i + 1].startsWith('calc')))) out.push(x.startsWith('reversed(') ? '' : p === 'counter-increment' ? '1' : '0'); }); return out.filter(x => x !== ''); };
SERIAL['line-names'] = ps => { const s = texts(ps); return s[0] === '[]' ? [''] : s; };
SYNTAX['sub-names'] = SYNTAX['line-names'];
const GENERIC = new Set(SYNTAX['generic-family'].split(' | '));
// A family name is written as it is only when it is one identifier that reads
// back as the same name; otherwise as a string (CSSOM, as browsers do).
const familyText = name => (/^-?[a-zA-Z_\u0080-\uffff][-\w\u0080-\uffff]*$/.test(name) && !WIDE.has(low(name)) && low(name) !== 'default' && !GENERIC.has(low(name)) ? name : CSSV.strText(name));
SERIAL['family-idents'] = ps => {
  const s = texts(ps), first = low(s[0]);
  if (s.length === 1 && (CSSV.WIDE.has(first) || first === 'default' || GENERIC.has(first))) return null;
  // the identifiers' values, without their escapes
  return [familyText(CSSV.tokenize(s.join(' ')).map(t => t.v).join(' '))];
};
SYNTAX['family-string'] = (T, i, k) => { const t = T[i]; return t && t.t === 's' ? k(i + 1, [familyText(t.v)]) : null; };
SYNTAX['area-strings'] = (T, i, k) => {
  const rows = [];
  let j = i;
  for (; j < T.length && T[j].t === 's'; j++) {
    const row = [];
    for (const x of T[j].v.split(/[ \t\n\r\f]+/).filter(Boolean)) { const m = x.match(/\.+|[-\w\x80-￿]+|[^]/g); for (const c of m) { if (!/^(\.+|[-\w\x80-￿]+)$/.test(c)) return null; row.push(c[0] === '.' ? '.' : c); } }
    if (!row.length) return null;
    rows.push(row);
  }
  if (!rows.length || rows.some(r => r.length !== rows[0].length)) return null;
  const seen = new Set();
  for (const r of rows) for (const n of r) {
    if (n === '.' || seen.has(n)) continue;
    seen.add(n);
    let t = 1e9, b = -1, l = 1e9, e = -1, count = 0;
    rows.forEach((q, y) => q.forEach((v, x) => { if (v === n) { count++; t = Math.min(t, y); b = Math.max(b, y); l = Math.min(l, x); e = Math.max(e, x); } }));
    if (count !== (b - t + 1) * (e - l + 1)) return null;
  }
  return k(j, rows.map(r => CSSV.strText(r.join(' '))));
};
SERIAL.area = ps => {
  const s = texts(ps);
  if (s.length === 1) return s;
  const [a, b] = s;
  if (a === b) return [a];
  const any = /^(start|end|center|self-start|self-end|span-start|span-end|span-self-start|span-self-end|span-all)$/;
  if (a === 'span-all' && !any.test(b)) return [b];
  if (b === 'span-all' && !any.test(a)) return [a];
  return s;
};
SERIAL["'font-style"] = ps => { const s = texts(ps); if (s[0] !== 'oblique' || s.length < 2) return s; const m = /^(-?[\d.]+)(deg|rad|grad|turn)$/.exec(s[1]); if (m) { const d = +m[1] * CSSV.UNITS[m[2]][1]; if (CSSV.computed()) return [d === 0 ? 'normal' : `oblique ${CSSV.numText(Math.max(-90, Math.min(90, d)))}deg`]; if (d < -90.0001 || d > 90.0001) return null; if (d === 0) return ['normal']; } return s; };
SERIAL["'color-scheme"] = ps => texts(ps);
SERIAL["'text-decoration-line"] = ps => texts(ps);
SERIAL["'hyphenate-limit-chars"] = ps => { let s = texts(ps); if (s.length === 3 && s[2] === s[1]) s = s.slice(0, 2); if (s.length === 2 && s[1] === 'auto') s = s.slice(0, 1); return s; };
SERIAL["'overflow-clip-margin"] = ps => { const s = texts(ps); if (s.length === 1 && s[0] === 'padding-box') return ['0px']; if (s.length === 2) { if (s[0] === 'padding-box') return [s[1]]; if (s[1] === '0px') return [s[0]]; } return s; };
SERIAL["'position-visibility"] = ps => texts(ps).map(x => x === 'anchors-visible' ? 'anchor-visible' : x);
SERIAL['scroll()'] = ps => texts(ps).filter(x => x !== 'nearest' && x !== 'block');
SERIAL['view()'] = ps => { const s = texts(ps).filter(x => x !== 'block'); const v = s.filter(x => x !== 'x' && x !== 'y' && x !== 'inline'); if (v.length === 2 && v[0] === v[1]) s.pop(); if (v.length && v.every(x => x === 'auto')) return s.filter(x => x !== 'auto'); return s; };
SERIAL["'view-timeline-inset"] = ps => { const out = []; let cur = []; const end = () => { out.push(...(cur.length === 2 && cur[0] === cur[1] ? [cur[0]] : cur)); cur = []; }; for (const s of texts(ps)) if (s === ',') { end(); out.push(','); } else cur.push(s); end(); return out; };
const edgeText = end => ps => { const out = []; let cur = []; const done = () => { if (cur.length === 2 && (cur[1] === (end ? '100%' : '0%') || cur[1] === (end ? 'calc(100%)' : 'calc(0%)'))) cur.pop(); out.push(...cur); cur = []; }; for (const s of texts(ps)) if (s === ',') { done(); out.push(','); } else cur.push(s); done(); return out; };
SERIAL["'animation-range-start"] = edgeText(false);
SERIAL["'animation-range-end"] = edgeText(true);
SERIAL["'timeline-trigger-active-range-start"] = edgeText(false);
SERIAL["'timeline-trigger-active-range-end"] = edgeText(true);
SERIAL["'mask-clip"] = ps => texts(ps);

// ------------------------------------------------------------- aliases
const ALIAS = Object.create(null);
lines(`
word-wrap overflow-wrap
grid-row-gap row-gap
grid-column-gap column-gap
font-stretch font-width
-webkit-align-content align-content
-webkit-align-items align-items
-webkit-align-self align-self
-webkit-animation-delay animation-delay
-webkit-animation-direction animation-direction
-webkit-animation-duration animation-duration
-webkit-animation-fill-mode animation-fill-mode
-webkit-animation-iteration-count animation-iteration-count
-webkit-animation-name animation-name
-webkit-animation-play-state animation-play-state
-webkit-animation-timing-function animation-timing-function
-webkit-animation animation
-webkit-appearance appearance
-webkit-backface-visibility backface-visibility
-webkit-background-clip background-clip
-webkit-background-origin background-origin
-webkit-background-size background-size
-webkit-border-bottom-left-radius border-bottom-left-radius
-webkit-border-bottom-right-radius border-bottom-right-radius
-webkit-border-radius border-radius
-webkit-border-top-left-radius border-top-left-radius
-webkit-border-top-right-radius border-top-right-radius
-webkit-box-shadow box-shadow
-webkit-box-sizing box-sizing
-webkit-box-decoration-break box-decoration-break
-webkit-clip-path clip-path
-webkit-column-count column-count
-webkit-column-gap column-gap
-webkit-column-rule column-rule
-webkit-column-rule-color column-rule-color
-webkit-column-rule-style column-rule-style
-webkit-column-rule-width column-rule-width
-webkit-column-span column-span
-webkit-column-width column-width
-webkit-columns columns
-webkit-column-break-after break-after
-webkit-column-break-before break-before
-webkit-column-break-inside break-inside
-webkit-filter filter
-webkit-flex flex
-webkit-flex-basis flex-basis
-webkit-flex-direction flex-direction
-webkit-flex-flow flex-flow
-webkit-flex-grow flex-grow
-webkit-flex-shrink flex-shrink
-webkit-flex-wrap flex-wrap
-webkit-font-feature-settings font-feature-settings
-webkit-hyphenate-character hyphenate-character
-webkit-justify-content justify-content
-webkit-logical-height block-size
-webkit-logical-width inline-size
-webkit-margin-after margin-block-end
-webkit-margin-before margin-block-start
-webkit-margin-end margin-inline-end
-webkit-margin-start margin-inline-start
-webkit-mask mask
-webkit-mask-clip mask-clip
-webkit-mask-composite mask-composite
-webkit-mask-image mask-image
-webkit-mask-origin mask-origin
-webkit-mask-position mask-position
-webkit-mask-repeat mask-repeat
-webkit-mask-size mask-size
-webkit-max-logical-height max-block-size
-webkit-max-logical-width max-inline-size
-webkit-min-logical-height min-block-size
-webkit-min-logical-width min-inline-size
-webkit-opacity opacity
-webkit-order order
-webkit-padding-after padding-block-end
-webkit-padding-before padding-block-start
-webkit-padding-end padding-inline-end
-webkit-padding-start padding-inline-start
-webkit-perspective perspective
-webkit-perspective-origin perspective-origin
-webkit-print-color-adjust print-color-adjust
-webkit-ruby-position ruby-position
-webkit-shape-image-threshold shape-image-threshold
-webkit-shape-margin shape-margin
-webkit-shape-outside shape-outside
-webkit-text-combine text-combine-upright
-webkit-text-emphasis text-emphasis
-webkit-text-emphasis-color text-emphasis-color
-webkit-text-emphasis-position text-emphasis-position
-webkit-text-emphasis-style text-emphasis-style
-webkit-text-orientation text-orientation
-webkit-text-size-adjust text-size-adjust
-webkit-transform transform
-webkit-transform-origin transform-origin
-webkit-transform-style transform-style
-webkit-transition transition
-webkit-transition-delay transition-delay
-webkit-transition-duration transition-duration
-webkit-transition-property transition-property
-webkit-transition-timing-function transition-timing-function
-webkit-user-select user-select
-webkit-writing-mode writing-mode
-webkit-line-break line-break
-epub-caption-side caption-side
-epub-text-transform text-transform
-epub-word-break word-break
-epub-writing-mode writing-mode
`, l => { const [a, b] = l.split(' '); ALIAS[a] = b; });

// ---------------------------------------------------------- shorthands
// {longs, parse(tokens, text) → {longhand: text} or null, text(get) → text
// or '' when the longhands can't be said at once}.
const SHORTS = new Map();
const initial = p => PROPS.get(p).initial;
// The basis determines how layout sizes the box. Keep it separate from
// the arithmetic, including when a nested expression supplies the basis.
const calcSize = (t, property, depth = 0) => {
  const parts = CSSV.splitComma(t.a);
  if (depth > 64 || parts.length !== 2 || !parts[0].length || !parts[1].length) return null;
  const [basis, expression] = parts, first = basis[0];
  let base;
  if (basis.length === 1 && first.t === 'i') {
    base = first.l;
    if (!['min-content', 'max-content', 'fit-content', 'stretch', 'any'].includes(base) &&
        !(base === 'auto' && !property.startsWith('max-')) &&
        !(base === 'content' && property === 'flex-basis')) return null;
  } else if (basis.length === 1 && first.t === 'f' && first.l === 'calc-size') {
    base = calcSize(first, property, depth + 1);
  } else base = CSSV.sizeMath(basis, false);
  if (!base) return null;
  const value = CSSV.sizeMath(expression, base !== 'any');
  return value && `calc-size(${base}, ${value})`;
};
// Single cap/ex imply text below the baseline. Single alphabetic
// implies text above. The ideographic keywords apply to both edges.
const textBoxEdge = s => {
  const [over, under] = s.split(' ');
  if (over === under || (under === 'text' && (over === 'cap' || over === 'ex'))) return over;
  return s === 'text alphabetic' ? 'alphabetic' : s;
};
const value = (p, T) => {
  if (T.length === 1 && T[0].t === 'f' && T[0].l === 'calc-size' &&
      /^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|flex-basis)$/.test(p)) return calcSize(T[0], p);
  const r = CSSV.matchAll(CSSV.longhandMatch(p), T);
  if (!r) return null;
  return p === 'text-box-edge' ? textBoxEdge(join(r)) : join(r);
};
const short = (name, longs, parse, text) => { longs = Array.isArray(longs) ? longs : longs.split(' '); SHORTS.set(name, { name, longs, parse, text }); for (const l of longs) (PROPS.get(l).in = PROPS.get(l).in || []).push(name); };
const chars = (T, c) => { const out = [[]]; for (const t of T) if (t.t === 'c' && t.v === c) out.push([]); else out[out.length - 1].push(t); return out; };
// one to four values around a box
const boxShort = (name, longs) => {
  longs = longs.split(' ');
  short(name, longs, T => { if (T.length < 1 || T.length > 4) return null; const v = []; for (const t of T) { const s = value(longs[0], [t]); if (s === null) return null; v.push(s); } const [a, b = a, c = a, d = b] = v; return { [longs[0]]: a, [longs[1]]: b, [longs[2]]: c, [longs[3]]: d }; }, g => four(longs.map(g)).join(' '));
};
// one or two values; `same` says whether the first stands for both
const pairShort = (name, a, b, split) => short(name, [a, b], T => {
  for (let i = T.length; i >= 1; i--) {
    const x = value(a, T.slice(0, i));
    if (x === null) continue;
    if (i === T.length) { const y = value(b, T); if (split) { const z = split(x); return { [a]: x, [b]: z === undefined ? initial(b) : z }; } return y === null ? null : { [a]: x, [b]: y }; }
    const y = value(b, T.slice(i));
    if (y !== null) return { [a]: x, [b]: y };
  }
  return null;
}, g => {
  // A single baseline expands to 'baseline start' for place-content.
  const x = g(a), y = g(b);
  return x === y ? x : `${x} ${y}`;
});
// any of the longhands, in any order; what is left out gets its initial value
const anyShort = (name, longs, syntax, omit) => {
  longs = longs.split(' ');
  const src = syntax || longs.map(l => `<'${l}'>`).join(' || ');
  short(name, longs, T => {
    const r = CSSV.matchAll(CSSV.compile(src), T);
    if (!r) return null;
    const out = {};
    for (const l of longs) out[l] = initial(l);
    for (const p of r) if (p.p) out[p.p] = p.s;
    return out;
  }, g => { const v = longs.map(l => [l, g(l)]).filter(([l, x]) => x !== initial(l)).map(x => x[1]); return v.length ? v.join(' ') : g(longs[0]); });
};
const SIDE4 = ['top', 'right', 'bottom', 'left'];
for (const p of ['margin', 'padding', 'scroll-margin', 'scroll-padding']) {
  boxShort(p, SIDE4.map(s => `${p}-${s}`).join(' '));
  pairShort(p + '-block', `${p}-block-start`, `${p}-block-end`);
  pairShort(p + '-inline', `${p}-inline-start`, `${p}-inline-end`);
}
boxShort('inset', 'top right bottom left');
pairShort('inset-block', 'inset-block-start', 'inset-block-end');
pairShort('inset-inline', 'inset-inline-start', 'inset-inline-end');
const IMG = ['source', 'slice', 'width', 'outset', 'repeat'].map(x => 'border-image-' + x);
const LINE = ['width', 'style', 'color'];
const lineParse = T => { const r = CSSV.matchAll(CSSV.compile('<line-width> || <line-style> || <color>'), T); if (!r) return null; const o = {}; for (const t of T) { for (const k of LINE) { const s = value('border-top-' + k, [t]); if (s !== null && !(k in o)) { o[k] = s; break; } } } return { width: o.width || 'medium', style: o.style || 'none', color: o.color || 'currentcolor' }; };
const lineText = (w, s, c) => { const v = [w === 'medium' ? '' : w, s === 'none' ? '' : s, c === 'currentcolor' ? '' : c].filter(Boolean); return v.length ? v.join(' ') : 'medium'; };
short('border', [...LINE.flatMap(k => SIDE4.map(s => `border-${s}-${k}`)), ...IMG], T => { const o = lineParse(T); if (!o) return null; const r = {}; for (const k of LINE) for (const s of SIDE4) r[`border-${s}-${k}`] = o[k]; for (const k of IMG) r[k] = initial(k); return r; }, g => { for (const k of IMG) if (g(k) !== initial(k)) return ''; const v = LINE.map(k => { const a = SIDE4.map(s => g(`border-${s}-${k}`)); return a.every(x => x === a[0]) ? a[0] : null; }); return v.includes(null) ? '' : lineText(...v); });
for (const k of LINE) {
  boxShort('border-' + k, SIDE4.map(s => `border-${s}-${k}`).join(' '));
  pairShort('border-block-' + k, `border-block-start-${k}`, `border-block-end-${k}`);
  pairShort('border-inline-' + k, `border-inline-start-${k}`, `border-inline-end-${k}`);
}
for (const s of [...SIDE4, 'block-start', 'block-end', 'inline-start', 'inline-end']) short('border-' + s, LINE.map(k => `border-${s}-${k}`), T => { const o = lineParse(T); if (!o) return null; const r = {}; for (const k of LINE) r[`border-${s}-${k}`] = o[k]; return r; }, g => lineText(...LINE.map(k => g(`border-${s}-${k}`))));
for (const ax of ['block', 'inline']) short('border-' + ax, LINE.flatMap(k => ['start', 'end'].map(e => `border-${ax}-${e}-${k}`)), T => { const o = lineParse(T); if (!o) return null; const r = {}; for (const k of LINE) for (const e of ['start', 'end']) r[`border-${ax}-${e}-${k}`] = o[k]; return r; }, g => { const v = LINE.map(k => { const a = ['start', 'end'].map(e => g(`border-${ax}-${e}-${k}`)); return a[0] === a[1] ? a[0] : null; }); return v.includes(null) ? '' : lineText(...v); });
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
short('border-radius', CORNERS.map(c => `border-${c}-radius`), T => {
  const p = chars(T, '/');
  if (p.length > 2) return null;
  const v = p.map(q => { if (q.length < 1 || q.length > 4) return null; const s = q.map(t => value('border-top-left-radius', [t])); if (s.includes(null)) return null; const [a, b = a, c = a, d = b] = s; return [a, b, c, d]; });
  if (v.includes(null)) return null;
  const r = {};
  CORNERS.forEach((c, i) => { const x = v[0][i], y = (v[1] || v[0])[i]; r[`border-${c}-radius`] = x === y ? x : `${x} ${y}`; });
  return r;
}, g => { const raw = CORNERS.map(c => splitTop(g(`border-${c}-radius`))); const a = four(raw.map(x => x[0])).join(' '), b = four(raw.map(x => x[1] || x[0])).join(' '); return a === b ? a : `${a} / ${b}`; });
for (const [side, pair] of [
  ['top', ['top-left', 'top-right']], ['right', ['top-right', 'bottom-right']],
  ['bottom', ['bottom-left', 'bottom-right']], ['left', ['top-left', 'bottom-left']],
  ['block-start', ['start-start', 'start-end']], ['block-end', ['end-start', 'end-end']],
  ['inline-start', ['start-start', 'end-start']], ['inline-end', ['start-end', 'end-end']],
]) {
  const longs = pair.map(c => `border-${c}-radius`);
  short(`border-${side}-radius`, longs, T => {
    const p = chars(T, '/');
    if (p.length > 2) return null;
    const v = p.map(q => { if (q.length < 1 || q.length > 2) return null; const s = q.map(t => value('border-top-left-radius', [t])); if (s.includes(null)) return null; const [a, b = a] = s; return [a, b]; });
    if (v.includes(null)) return null;
    const r = {};
    longs.forEach((l, i) => { const x = v[0][i], y = (v[1] || v[0])[i]; r[l] = x === y ? x : `${x} ${y}`; });
    return r;
  }, g => {
    const raw = longs.map(l => splitTop(g(l)));
    const pair2 = xs => (xs[0] === xs[1] ? xs[0] : `${xs[0]} ${xs[1]}`);
    const a = pair2(raw.map(x => x[0])), b = pair2(raw.map(x => x[1] || x[0]));
    return a === b ? a : `${a} / ${b}`;
  });
}
// A value's parts, split on spaces outside brackets.
const splitTop = s => {
  if (!s.includes(' ')) return s ? [s] : [];
  const out = []; let d = 0, q = '', start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = ''; continue; }
    if (c === '"') q = c;
    else if (c === '(' || c === '[') d++;
    else if (c === ')' || c === ']') d--;
    else if (c === ' ' && !d) { if (i > start) out.push(s.slice(start, i)); start = i + 1; }
  }
  if (start < s.length) out.push(s.slice(start));
  return out;
};
const trimListItem = s => s.trim();
// JS trim() also drops identifier characters such as U+1680 and U+FEFF.
const trimCSSWhitespace = s => {
  const ws = c => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
  let a = 0, b = s.length;
  while (a < b && ws(s.charCodeAt(a))) a++;
  while (a < b && ws(s.charCodeAt(b - 1))) b--;
  return s.slice(a, b);
};
const splitList = s => splitListWith(s, trimListItem);
const splitTypedList = s => splitListWith(s, trimCSSWhitespace);
const splitListWith = (s, trim) => {
  if (!s.includes(',')) return [trim(s)];
  const out = []; let d = 0, q = '', start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = ''; continue; }
    if (c === '"') q = c;
    else if (c === '(' || c === '[') d++;
    else if (c === ')' || c === ']') d--;
    else if (c === ',' && !d) { out.push(trim(s.slice(start, i))); start = i + 1; }
  }
  out.push(trim(s.slice(start)));
  return out;
};
for (const [name, list] of [['corner-shape', CORNERS], ['corner-top-shape', ['top-left', 'top-right']], ['corner-right-shape', ['top-right', 'bottom-right']], ['corner-bottom-shape', ['bottom-left', 'bottom-right']], ['corner-left-shape', ['top-left', 'bottom-left']], ['corner-block-start-shape', ['start-start', 'start-end']], ['corner-block-end-shape', ['end-start', 'end-end']], ['corner-inline-start-shape', ['start-start', 'end-start']], ['corner-inline-end-shape', ['start-end', 'end-end']]]) {
  const longs = list.map(c => `corner-${c}-shape`);
  if (longs.length === 4) boxShort(name, longs.join(' ')); else pairShort(name, ...longs);
}
const slashShort = (name, pre, keys) => short(name, keys.map(k => pre + k), T => {
  const r = CSSV.matchAll(CSSV.compile(`<'${pre}source'> || <'${pre}slice'> [ / <'${pre}width'> | / <'${pre}width'>? / <'${pre}outset'> ]? || <'${pre}repeat'>${keys.includes('mode') ? ` || <'${pre}mode'>` : ''}`), T);
  if (!r) return null;
  const o = {};
  for (const k of keys) o[pre + k] = initial(pre + k);
  for (const p of r) if (p.p) o[p.p] = p.s;
  return o;
}, g => {
  const v = k => g(pre + k), d = k => v(k) === initial(pre + k), out = [];
  if (!d('source')) out.push(v('source'));
  if (!d('slice') || !d('width') || !d('outset')) { let s = v('slice'); if (!d('width') || !d('outset')) s += ' /' + (d('width') ? '' : ' ' + v('width')); if (!d('outset')) s += ' / ' + v('outset'); out.push(s); }
  if (!d('repeat')) out.push(v('repeat'));
  if (keys.includes('mode') && !d('mode')) out.push(v('mode'));
  return out.length ? out.join(' ') : v('source');
});
slashShort('border-image', 'border-image-', ['source', 'slice', 'width', 'outset', 'repeat']);
slashShort('mask-border', 'mask-border-', ['source', 'slice', 'width', 'outset', 'repeat', 'mode']);
PROPS.get('mask-image').in = [];

// Comma-separated layers of several longhands.
const layers = (T, f) => { const out = {}; const parts = chars(T, ','); for (let i = 0; i < parts.length; i++) { const r = parts[i].length ? f(parts[i], i === parts.length - 1) : null; if (!r) return null; for (const k in r) (out[k] = out[k] || []).push(r[k]); } for (const k in out) out[k] = out[k].join(', '); return out; };
const columns = (g, longs) => { const v = longs.map(l => splitList(g(l))); const n = v[0].length; return v.some(x => x.length !== n) ? null : v; };
// A side with an offset needs a side on the other axis too. Count
// top-level terms only, so spaces inside calc() never imply an offset.
const backgroundPositionText = (x, y) => {
  const [sx, dx] = splitTop(x), [sy, dy] = splitTop(y);
  if (dx && !dy && sy !== 'center' && !KY.has(sy)) return `${x} top ${y}`;
  if (dy && !dx && sx !== 'center' && !KX.has(sx)) return `left ${x} ${y}`;
  return `${x} ${y}`;
};
pairShort('background-position', 'background-position-x', 'background-position-y');
Object.assign(SHORTS.get('background-position'), {
  parse: T => layers(T, p => {
    const r = CSSV.matchAll(CSSV.production('bg-position'), p);
    if (!r) return null;
    const s = r.map(x => (typeof x === 'string' ? x : x.s));
    let x, y;
    if (s.length === 2) [x, y] = s;
    else if (s.length === 4) { x = s[0] + ' ' + s[1]; y = s[2] + ' ' + s[3]; } else if (KX.has(s[0]) && s[1] !== undefined && !KY.has(s[1]) && s[1] !== 'center') { x = s[0] + ' ' + s[1]; y = s[2]; } else { x = s[0]; y = s[1] + ' ' + s[2]; }
    return { 'background-position-x': x, 'background-position-y': y };
  }),
  text: g => { const v = columns(g, ['background-position-x', 'background-position-y']); return v ? v[0].map((x, i) => backgroundPositionText(x, v[1][i])).join(', ') : ''; },
});
const BG = ['image', 'position-x', 'position-y', 'size', 'repeat', 'attachment', 'origin', 'clip'].map(k => 'background-' + k);
const layerMatch = (src, p) => CSSV.matchAll(CSSV.compile(src), p);
SYNTAX['=image'] = '[ none | <image> ]'; SYNTAX['=pos'] = '<bg-position> [ / <=size> ]?'; SYNTAX['=size'] = '<bg-size>'; SYNTAX['=repeat'] = '<repeat-style>'; SYNTAX['=attach'] = '<attachment>'; SYNTAX['=box'] = '<visual-box>'; SYNTAX['=clip'] = '[ border-area && text ] | border-area | text'; SYNTAX['=color'] = '<color>'; SYNTAX['=mpos'] = '<position> [ / <=size> ]?'; SYNTAX['=geo'] = '<mask-box>'; SYNTAX['=noclip'] = 'no-clip'; SYNTAX['=comp'] = 'add | subtract | intersect | exclude'; SYNTAX['=mode'] = 'alpha | luminance | match-source';
const marked = (k, ps) => [{ m: k, s: join(ps) }];
for (const k of ['image', 'size', 'repeat', 'attach', 'box', 'color', 'geo', 'noclip', 'comp', 'mode']) SERIAL['=' + k] = ps => marked(k, ps);
SERIAL['=clip'] = ps => { const s = texts(ps); return [{ m: 'clip', s: s.length === 2 ? 'border-area text' : s[0] }]; };
SERIAL['=mpos'] = SERIAL['=pos'] = ps => { const i = ps.findIndex(p => p === '/'); return [{ m: 'pos', s: join(i < 0 ? ps : ps.slice(0, i)) }, ...(i < 0 ? [] : ps.slice(i + 1))]; };
const posParts = text => SHORTS.get('background-position').parse(tokenize(text));
short('background', [...BG, 'background-color'], T => {
  let color = 'transparent';
  const r = layers(T, (p, last) => {
    const m = layerMatch(`<=image> || <=pos> || <=repeat> || <=attach> || <=box> || <=clip> || <=box>${last ? ' || <=color>' : ''}`, p);
    if (!m) return null;
    const o = {}, boxes = [];
    for (const x of m) if (x.m === 'box') boxes.push(x.s); else o[x.m] = x.s;
    if (o.color) color = o.color;
    if (o.clip && boxes.length > 1) return null;
    const pos = o.pos ? posParts(o.pos) : { 'background-position-x': '0%', 'background-position-y': '0%' };
    const origin = boxes[0] || (o.clip && o.clip.includes('border-area') ? 'border-box' : 'padding-box');
    return { 'background-image': o.image || 'none', ...pos, 'background-size': o.size || 'auto', 'background-repeat': o.repeat || 'repeat', 'background-attachment': o.attach || 'scroll', 'background-origin': origin, 'background-clip': o.clip || boxes[1] || boxes[0] || 'border-box' };
  });
  if (r) r['background-color'] = color;
  return r;
}, (g, computed) => {
  const v = columns(g, BG);
  if (!v) return '';
  const col = g('background-color'), n = v[0].length, out = [];
  for (let i = 0; i < n; i++) {
    const [im, x, y, size, rep, att, org, clip] = v.map(c => c[i]), o = [];
    if (computed) {
      if (i === n - 1) o.push(col);
      o.push(im, rep, att, x, y, '/', size, org, clip);
      out.push(o.join(' '));
      continue;
    }
    if (im !== 'none') o.push(im);
    if (x !== '0%' || y !== '0%' || size !== 'auto') {
      o.push(backgroundPositionText(x, y) + (size !== 'auto' ? ` / ${size}` : ''));
    }
    if (rep !== 'repeat') o.push(rep);
    if (att !== 'scroll') o.push(att);
    if (org !== 'padding-box' || clip !== 'border-box') {
      if (org === clip) o.push(org);
      else if (org === 'border-box' && (clip === 'border-area' || clip === 'border-area text')) o.push(clip);
      else o.push(org, clip);
    }
    if (i === n - 1 && col !== 'transparent') o.push(col);
    out.push(o.join(' ') || 'none');
  }
  return out.join(', ');
});
const MK = ['image', 'position', 'size', 'repeat', 'origin', 'clip', 'composite', 'mode'].map(k => 'mask-' + k);
const MB = ['source', 'slice', 'width', 'outset', 'repeat', 'mode'].map(k => 'mask-border-' + k);
short('mask', [...MK, ...MB], T => {
  const r = layers(T, p => {
    const m = layerMatch('<=image> || <=mpos> || <=repeat> || <=geo> || <=noclip> || <=geo> || <=comp> || <=mode>', p);
    if (!m) return null;
    const o = {}, boxes = [];
    for (const x of m) if (x.m === 'geo') boxes.push(x.s); else o[x.m] = x.s;
    if (o.noclip && boxes.length > 1) return null;
    return { 'mask-image': o.image || 'none', 'mask-position': o.pos || '0% 0%', 'mask-size': o.size || 'auto', 'mask-repeat': o.repeat || 'repeat', 'mask-origin': boxes[0] || 'border-box', 'mask-clip': o.noclip || boxes[1] || boxes[0] || 'border-box', 'mask-composite': o.comp || 'add', 'mask-mode': o.mode || 'match-source' };
  });
  if (r) for (const k of MB) r[k] = initial(k);
  return r;
}, g => {
  for (const k of MB) if (g(k) !== initial(k)) return '';
  const v = columns(g, MK);
  if (!v) return '';
  return v[0].map((_, i) => {
    const [im, pos, size, rep, org, clip, comp, mode] = v.map(c => c[i]), o = [];
    if (im !== 'none') o.push(im);
    if (pos !== '0% 0%' || size !== 'auto') o.push(pos + (size !== 'auto' ? ` / ${size}` : ''));
    if (rep !== 'repeat') o.push(rep);
    if (org === clip) { if (org !== 'border-box') o.push(org); } else if (clip === 'no-clip' && org === 'border-box') o.push(clip); else o.push(org, clip);
    if (comp !== 'add') o.push(comp);
    if (mode !== 'match-source') o.push(mode);
    return o.join(' ') || 'none';
  }).join(', ');
});
// Lists of animations and transitions.
const ANIM = [['animation-duration', t => value('animation-duration', [t])], ['animation-timing-function', t => value('animation-timing-function', [t])], ['animation-delay', t => value('animation-delay', [t])], ['animation-iteration-count', t => value('animation-iteration-count', [t])], ['animation-direction', t => value('animation-direction', [t])], ['animation-fill-mode', t => value('animation-fill-mode', [t])], ['animation-play-state', t => value('animation-play-state', [t])], ['animation-name', t => value('animation-name', [t])], ['animation-timeline', () => null]];
const listed = (parts, table) => { const o = {}; for (const t of parts) { let hit = false; for (const [p, f] of table) { if (p in o) continue; const s = f(t); if (s === null) continue; o[p] = s; hit = true; break; } if (!hit) return null; } for (const [p] of table) if (!(p in o)) o[p] = initial(p); return o; };
const ANIM_NAMES = ANIM.slice(0, 8).map(x => x[0]);
const TRANS_NAMES = ['transition-property', 'transition-duration', 'transition-timing-function', 'transition-delay', 'transition-behavior'];
short('animation', [...ANIM.map(x => x[0]), 'animation-range-start', 'animation-range-end'], T => { const r = layers(T, p => listed(p, ANIM)); if (!r) return null; r['animation-range-start'] = 'normal'; r['animation-range-end'] = 'normal'; r['animation-timeline'] = 'auto'; return r; }, g => {
  if (g('animation-range-start') !== 'normal' || g('animation-range-end') !== 'normal' || g('animation-timeline') !== 'auto') return '';
  const d = g('animation-duration'), f = g('animation-timing-function'), l = g('animation-delay'), ic = g('animation-iteration-count'), dir = g('animation-direction'), fm = g('animation-fill-mode'), ps = g('animation-play-state'), name = g('animation-name');
  if (!d.includes(',') && !f.includes(',') && !l.includes(',') && !ic.includes(',') && !dir.includes(',') && !fm.includes(',') && !ps.includes(',') && !name.includes(',')) {
    const out = [];
    if ((d !== 'auto' && d !== '0s') || l !== '0s' || low(name) === 'auto') out.push(d);
    if (f !== 'ease' || clash('animation-timing-function', name)) out.push(f);
    if (l !== '0s') out.push(l);
    if (ic !== '1' || clash('animation-iteration-count', name)) out.push(ic);
    if (dir !== 'normal' || clash('animation-direction', name)) out.push(dir);
    if (fm !== 'none' || clash('animation-fill-mode', name)) out.push(fm);
    if (ps !== 'running' || clash('animation-play-state', name)) out.push(ps);
    if (name !== 'none') out.push(name);
    return out.length ? out.join(' ') : 'none';
  }
  const v = columns(g, ANIM_NAMES);
  if (!v) return '';
  return v[0].map((_, i) => {
    const o = ANIM_NAMES.map((n, j) => [n, v[j][i]]), nm = o[7][1], show = (n, x, j) => (n === 'animation-duration' ? (x !== 'auto' && x !== '0s') || v[2][i] !== '0s' || low(nm) === 'auto' : x !== initial(n)) || clash(n, nm);
    const out = o.slice(0, 7).filter(([n, x], j) => show(n, x, j)).map(x => x[1]);
    if (nm !== 'none') out.push(nm);
    return out.length ? out.join(' ') : 'none';
  }).join(', ');
});
const clash = (p, name) => { const id = low(name); if (id === 'none') return false; switch (p) { case 'animation-timing-function': return /^(linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end)$/.test(id); case 'animation-iteration-count': return id === 'infinite'; case 'animation-direction': return /^(normal|reverse|alternate|alternate-reverse)$/.test(id); case 'animation-fill-mode': return /^(forwards|backwards|both)$/.test(id); case 'animation-play-state': return /^(running|paused)$/.test(id); } return false; };
const TRANS = [['transition-property', () => null], ['transition-duration', t => value('transition-duration', [t])], ['transition-timing-function', t => value('transition-timing-function', [t])], ['transition-delay', t => value('transition-delay', [t])], ['transition-behavior', t => value('transition-behavior', [t])], ['transition-property', t => (t.t === 'i' ? value('transition-property', [t]) : null)]];
short('transition', TRANS_NAMES, T => { const n = chars(T, ',').length; return layers(T, p => { const r = listed(p, TRANS.slice(1)); return r && r['transition-property'] === 'none' && n > 1 ? null : r; }); }, g => {
  const p = g('transition-property'), d = g('transition-duration'), f = g('transition-timing-function'), l = g('transition-delay'), b = g('transition-behavior');
  if (!p.includes(',') && !d.includes(',') && !f.includes(',') && !l.includes(',') && !b.includes(',')) {
    const o = [];
    if (p !== 'all') o.push(p);
    if (d !== '0s' || l !== '0s') o.push(d);
    if (f !== 'ease') o.push(f);
    if (l !== '0s') o.push(l);
    if (b !== 'normal') o.push(b);
    return o.join(' ') || 'all';
  }
  const v = columns(g, TRANS_NAMES);
  if (!v) return '';
  return v[0].map((_, i) => { const [tp, td, tf, tl, tb] = v.map(c => c[i]), o = []; if (tp !== 'all') o.push(tp); if (td !== '0s' || tl !== '0s') o.push(td); if (tf !== 'ease') o.push(tf); if (tl !== '0s') o.push(tl); if (tb !== 'normal') o.push(tb); return o.join(' ') || 'all'; }).join(', ');
});
short('animation-range', ['animation-range-start', 'animation-range-end'], T => layers(T, p => {
  for (let i = p.length; i >= 1; i--) {
    const a = value('animation-range-start', p.slice(0, i));
    if (a === null) continue;
    if (i === p.length) { const m = /^(cover|contain|entry|exit|entry-crossing|exit-crossing|scroll)\b/.exec(a); return { 'animation-range-start': a, 'animation-range-end': m ? m[1] : 'normal' }; }
    const b = value('animation-range-end', p.slice(i));
    if (b !== null) return { 'animation-range-start': a, 'animation-range-end': b };
  }
  return null;
}), g => { const v = columns(g, ['animation-range-start', 'animation-range-end']); return v ? v[0].map((a, i) => { const b = v[1][i], m = /^(cover|contain|entry|exit|entry-crossing|exit-crossing|scroll)\b/.exec(a); return b === (m ? m[1] : 'normal') ? a : `${a} ${b}`; }).join(', ') : ''; });
short('timeline-trigger-active-range', ['timeline-trigger-active-range-start', 'timeline-trigger-active-range-end'], T => layers(T, p => {
  for (let i = p.length; i >= 1; i--) {
    const a = value('timeline-trigger-active-range-start', p.slice(0, i));
    if (a === null) continue;
    if (i === p.length) { const m = /^(entry-crossing|exit-crossing|cover|contain|entry|exit|scroll)\b/.exec(a); return { 'timeline-trigger-active-range-start': a, 'timeline-trigger-active-range-end': m ? m[1] : 'auto' }; }
    const b = value('timeline-trigger-active-range-end', p.slice(i));
    if (b !== null) return { 'timeline-trigger-active-range-start': a, 'timeline-trigger-active-range-end': b };
  }
  return null;
}), g => { const v = columns(g, ['timeline-trigger-active-range-start', 'timeline-trigger-active-range-end']); return v ? v[0].map((a, i) => { const b = v[1][i], m = /^(entry-crossing|exit-crossing|cover|contain|entry|exit|scroll)\b/.exec(a); return b === (m ? m[1] : 'auto') ? a : `${a} ${b}`; }).join(', ') : ''; });
short('scroll-timeline', ['scroll-timeline-name', 'scroll-timeline-axis'], T => layers(T, p => { const n = value('scroll-timeline-name', p.slice(0, 1)); if (n === null || p.length > 2) return null; const a = p.length > 1 ? value('scroll-timeline-axis', p.slice(1)) : 'block'; return a === null ? null : { 'scroll-timeline-name': n, 'scroll-timeline-axis': a }; }), g => { const v = columns(g, ['scroll-timeline-name', 'scroll-timeline-axis']); return v ? v[0].map((n, i) => (v[1][i] === 'block' ? n : `${n} ${v[1][i]}`)).join(', ') : ''; });
short('view-timeline', ['view-timeline-name', 'view-timeline-axis', 'view-timeline-inset'], T => layers(T, p => { const n = value('view-timeline-name', p.slice(0, 1)); if (n === null) return null; const r = p.length > 1 ? CSSV.matchAll(CSSV.compile("<'view-timeline-axis'> || <'view-timeline-inset'>"), p.slice(1)) : []; if (!r) return null; const o = { 'view-timeline-name': n, 'view-timeline-axis': 'block', 'view-timeline-inset': 'auto' }; for (const x of r) o[x.p] = x.s; return o; }), g => { const v = columns(g, ['view-timeline-name', 'view-timeline-axis', 'view-timeline-inset']); return v ? v[0].map((n, i) => [n, v[1][i] === 'block' ? '' : v[1][i], v[2][i] === 'auto' ? '' : v[2][i]].filter(Boolean).join(' ')).join(', ') : ''; });

short('font-variant', ['font-variant-ligatures', 'font-variant-caps', 'font-variant-alternates', 'font-variant-numeric', 'font-variant-east-asian', 'font-variant-position', 'font-variant-emoji'], T => {
  const longs = SHORTS.get('font-variant').longs, o = {};
  for (const l of longs) o[l] = 'normal';
  if (T.length === 1 && T[0].t === 'i' && T[0].l === 'normal') return o;
  if (T.length === 1 && T[0].t === 'i' && T[0].l === 'none') { o['font-variant-ligatures'] = 'none'; return o; }
  const said = {};
  for (const t of T) { let hit = false; for (const l of longs) { if (t.t === 'i' && (t.l === 'normal' || t.l === 'none')) return null; const s = value(l, [t]); if (s !== null) { (said[l] = said[l] || []).push(t); hit = true; break; } } if (!hit) return null; }
  for (const l in said) { const s = value(l, said[l]); if (s === null) return null; o[l] = s; }
  return o;
}, g => { const longs = SHORTS.get('font-variant').longs, v = longs.map(g).filter(x => x !== 'normal'); if (g('font-variant-ligatures') === 'none') return v.length > 1 ? '' : 'none'; return v.length ? v.join(' ') : 'normal'; });
const FONT_RESET = ['font-variant-ligatures', 'font-variant-alternates', 'font-variant-numeric', 'font-variant-east-asian', 'font-variant-position', 'font-variant-emoji', 'font-size-adjust', 'font-kerning', 'font-optical-sizing', 'font-feature-settings', 'font-variation-settings', 'font-language-override'];
short('font', ['font-style', 'font-variant-caps', 'font-weight', 'font-width', 'font-size', 'line-height', 'font-family', ...FONT_RESET], T => {
  if (T.length === 1 && T[0].t === 'i' && ['caption', 'icon', 'menu', 'message-box', 'small-caption', 'status-bar'].includes(T[0].l)) return { 'font-style': 'normal', 'font-variant-caps': 'normal', 'font-weight': '400', 'font-width': 'normal', 'font-size': '13.3333px', 'line-height': 'normal', 'font-family': 'system-ui', ...Object.fromEntries(FONT_RESET.map(l => [l, initial(l)])) };
  const o = {}, seen = new Set();
  let i = 0, plain = 0;
  for (; i < 5 && i < T.length; i++) {
    const t = T[i];
    if (t.t === 'i' && t.l === 'normal') { plain++; continue; }
    if (t.t === 'i' && t.l === 'small-caps' && !o['font-variant-caps']) { o['font-variant-caps'] = 'small-caps'; plain++; continue; }
    if (!o['font-style']) { let s = T[i + 1] && t.t === 'i' && t.l === 'oblique' ? value('font-style', [t, T[i + 1]]) : null; if (s !== null) { o['font-style'] = s; i++; plain++; continue; } s = value('font-style', [t]); if (s !== null) { o['font-style'] = s; plain++; continue; } }
    if (!o['font-weight']) { const s = t.t === 'i' || t.t === 'n' ? value('font-weight', [t]) : t.t === 'f' && T[i + 1] ? value('font-size', [t]) === null && value('font-weight', [t]) : null; if (s) { o['font-weight'] = s; plain++; continue; } }
    if (!o['font-width'] && t.t === 'i') { const s = value('font-width', [t]); if (s !== null) { o['font-width'] = s; plain++; continue; } }
    break;
  }
  if (plain > 4 || i >= T.length) return null;
  const size = value('font-size', [T[i]]);
  if (size === null) return null;
  o['font-size'] = size;
  i++;
  if (T[i] && T[i].t === 'c' && T[i].v === '/') { const lh = T[i + 1] && value('line-height', [T[i + 1]]); if (!lh) return null; o['line-height'] = lh; i += 2; }
  const fam = i < T.length ? value('font-family', T.slice(i)) : null;
  if (fam === null) return null;
  o['font-family'] = fam;
  for (const l of SHORTS.get('font').longs) if (!(l in o)) o[l] = initial(l);
  return o;
}, g => {
  for (const l of FONT_RESET) if (g(l) !== initial(l)) return '';
  const wide = { '100%': 'normal', '50%': 'ultra-condensed', '62.5%': 'extra-condensed', '75%': 'condensed', '87.5%': 'semi-condensed', '112.5%': 'semi-expanded', '125%': 'expanded', '150%': 'extra-expanded', '200%': 'ultra-expanded' }[g('font-width')] || g('font-width');
  if (!['normal', 'small-caps'].includes(g('font-variant-caps')) || wide.includes('%') || wide.includes('(')) return '';
  const v = ['font-style', 'font-variant-caps', 'font-weight', 'font-width'].map(l => [l, l === 'font-width' ? wide : g(l)]).filter(([l, x]) => x !== 'normal' && !(l === 'font-weight' && x === '400' && g('font-width').endsWith('%'))).map(x => x[1]);
  const lh = g('line-height');
  return [...v, g('font-size') + (lh === 'normal' ? '' : ' / ' + lh), g('font-family')].join(' ');
});
short('font-synthesis', ['font-synthesis-weight', 'font-synthesis-style', 'font-synthesis-small-caps', 'font-synthesis-position'], T => {
  const keys = ['weight', 'style', 'small-caps', 'position'], o = {};
  for (const k of keys) o['font-synthesis-' + k] = 'none';
  if (T.length === 1 && T[0].t === 'i' && T[0].l === 'none') return o;
  for (const t of T) { if (t.t !== 'i') return null; const k = t.l; if (k === 'oblique-only') { if (o['font-synthesis-style'] !== 'none') return null; o['font-synthesis-style'] = k; continue; } if (!keys.includes(k) || o['font-synthesis-' + k] !== 'none') return null; o['font-synthesis-' + k] = 'auto'; }
  return T.length ? o : null;
}, g => { const v = ['weight', 'style', 'small-caps', 'position'].map(k => { const x = g('font-synthesis-' + k); return x === 'auto' ? k : x === 'none' ? '' : x; }).filter(Boolean); return v.join(' ') || 'none'; });
anyShort('flex-flow', 'flex-direction flex-wrap');
short('flex', ['flex-grow', 'flex-shrink', 'flex-basis'], T => {
  if (T.length === 1 && T[0].t === 'i' && T[0].l === 'none') return { 'flex-grow': '0', 'flex-shrink': '0', 'flex-basis': 'auto' };
  const n = [];
  let basis = null;
  if (!T.length || T.length > 3) return null;
  for (let i = 0; i < T.length; i++) {
    const g = value('flex-grow', [T[i]]);
    if (g !== null && n.length < 2 && (basis === null || n.length === 0 || (T[i - 1] && n.last === i - 1))) { n.push(g); n.last = i; continue; }
    const b = basis === null ? value('flex-basis', [T[i]]) : null;
    if (b === null) return null;
    basis = b;
  }
  if (n.length === 2 && T.length === 3 && basis !== null && value('flex-grow', [T[1]]) === null) return null;
  return { 'flex-grow': n[0] || '1', 'flex-shrink': n[1] || '1', 'flex-basis': basis === null ? '0%' : basis };
}, g => { const [a, b, c] = ['flex-grow', 'flex-shrink', 'flex-basis'].map(g); return `${a} ${b} ${c}`; });
pairShort('gap', 'row-gap', 'column-gap');
ALIAS['grid-gap'] = 'gap';
pairShort('overflow', 'overflow-x', 'overflow-y');
pairShort('overscroll-behavior', 'overscroll-behavior-x', 'overscroll-behavior-y');
const CI = ['contain-intrinsic-width', 'contain-intrinsic-height'];
pairShort('contain-intrinsic-size', ...CI);
pairShort('place-content', 'align-content', 'justify-content', x => (/baseline/.test(x) ? 'start' : x));
pairShort('place-items', 'align-items', 'justify-items', x => x);
pairShort('place-self', 'align-self', 'justify-self', x => x);
anyShort('outline', 'outline-color outline-style outline-width');
Object.assign(SHORTS.get('outline'), { parse: T => { const o = {}; if (T.length < 1 || T.length > 3) return null; for (const t of T) { let hit = false; for (const k of ['outline-style', 'outline-width', 'outline-color']) if (!(k in o)) { const s = value(k, [t]); if (s !== null && !(k === 'outline-color' && s === 'auto')) { o[k] = s; hit = true; break; } } if (!hit && t.t === 'i' && t.l === 'auto' && !('outline-color' in o)) { o['outline-color'] = 'auto'; hit = true; } if (!hit) return null; } for (const k of ['outline-style', 'outline-width', 'outline-color']) if (!(k in o)) o[k] = initial(k); return o; }, text: g => { const v = ['outline-width', 'outline-style', 'outline-color'].filter(l => g(l) !== initial(l)).map(g); return v.length ? v.join(' ') : g('outline-style'); } });
// Both spellings participate in the same cascade. Only the two sets of
// longhands expressible in the legacy syntax can serialize that way.
short('-webkit-line-clamp', 'max-lines block-ellipsis continue', T => {
  const match = CSSV.matchAll(CSSV.compile('none | <integer [1,∞]>'), T);
  if (!match) return null;
  const n = join(match);
  return n === 'none'
    ? { 'max-lines':'auto', 'block-ellipsis':'no-ellipsis', continue:'normal' }
    : { 'max-lines':n, 'block-ellipsis':'ellipsis', continue:'-webkit-legacy' };
}, g => {
  const n = g('max-lines'), dots = g('block-ellipsis'), mode = g('continue');
  if (mode === 'normal' && n === 'auto' && dots === 'no-ellipsis') return 'none';
  return mode === '-webkit-legacy' && dots === 'ellipsis' && /^\d+$/.test(n) ? n : '';
});
short('line-clamp', ['max-lines', 'block-ellipsis', 'continue'], T => {
  if (T.length === 1 && T[0].t === 'i' && T[0].l === 'none') return { 'max-lines': 'auto', 'block-ellipsis': 'no-ellipsis', continue: 'normal' };
  const m = CSSV.matchAll(CSSV.compile('[ <integer [1,∞]> || auto || [ no-ellipsis | ellipsis | <string> ] ] -webkit-legacy?'), T);
  if (!m) return null;
  const s = texts(m);
  const legacy = s.includes('-webkit-legacy');
  const intV = s.find(x => /^\d+$/.test(x));
  const hasAuto = s.includes('auto');
  const ell = s.find(x => x === 'no-ellipsis' || x === 'ellipsis' || x.startsWith('"'));
  const maxLines = intV && hasAuto ? `${intV} auto` : intV || 'auto';
  return { 'max-lines': maxLines, 'block-ellipsis': ell || 'ellipsis', continue: legacy ? '-webkit-legacy' : 'collapse' };
}, g => {
  const ml = g('max-lines'), be = g('block-ellipsis'), cont = g('continue');
  if (cont === 'normal' && ml === 'auto' && be === 'no-ellipsis') return 'none';
  if (cont !== 'collapse' && cont !== '-webkit-legacy') return '';
  const out = [];
  if (ml === 'auto') {
    if (be === 'no-ellipsis' && cont === '-webkit-legacy') out.push('no-ellipsis');
    else if (be !== 'no-ellipsis') { out.push('auto'); if (be !== 'ellipsis') out.push(be); }
    else out.push('auto', 'no-ellipsis');
  } else {
    out.push(ml);
    if (be !== 'ellipsis') out.push(be);
  }
  if (cont === '-webkit-legacy') out.push('-webkit-legacy');
  return out.join(' ');
});
short('marker', 'marker-start marker-mid marker-end', T => {
  const marker = value('marker-start', T);
  return marker === null ? null : { 'marker-start':marker, 'marker-mid':marker, 'marker-end':marker };
}, get => {
  const start = get('marker-start');
  return start === get('marker-mid') && start === get('marker-end') ? start : '';
});
const parseGapRule = T => {
  if (!T.length || T.length > 3) return null;
  let w = null, s = null, c = null;
  for (const t of T) {
    let hit = false;
    if (w === null) { const v = CSSV.matchAll(CSSV.production('line-width'), [t]); if (v) { w = join(v); hit = true; } }
    if (!hit && s === null) { const v = CSSV.matchAll(CSSV.production('line-style'), [t]); if (v) { s = join(v); hit = true; } }
    if (!hit && c === null) { const v = CSSV.matchAll(CSSV.compile('<color>'), [t]); if (v) { c = join(v); hit = true; } }
    if (!hit) return null;
  }
  return [w || 'medium', s || 'none', c || 'currentcolor'];
};
const parseGapRuleList = T => {
  const parts = CSSV.splitComma(T);
  if (!parts.length) return null;
  let hasAuto = false;
  const ws = [], ss = [], cs = [];
  for (const p of parts) {
    if (!p.length) return null;
    if (p.length === 1 && p[0].t === 'f' && p[0].l === 'repeat') {
      const rp = CSSV.splitComma(p[0].a);
      if (rp.length < 2 || !rp[0].length) return null;
      let count;
      if (rp[0].length === 1 && rp[0][0].t === 'i' && rp[0][0].l === 'auto') {
        if (hasAuto) return null;
        hasAuto = true;
        count = 'auto';
      } else {
        const iv = CSSV.matchAll(CSSV.compile('<integer [1,∞]>'), rp[0]);
        if (!iv) return null;
        count = join(iv);
      }
      const rw = [], rs = [], rc = [];
      for (let i = 1; i < rp.length; i++) {
        const r = parseGapRule(rp[i]);
        if (!r) return null;
        rw.push(r[0]); rs.push(r[1]); rc.push(r[2]);
      }
      ws.push(`repeat(${count}, ${rw.join(', ')})`);
      ss.push(`repeat(${count}, ${rs.join(', ')})`);
      cs.push(`repeat(${count}, ${rc.join(', ')})`);
    } else {
      const r = parseGapRule(p);
      if (!r) return null;
      ws.push(r[0]); ss.push(r[1]); cs.push(r[2]);
    }
  }
  return [ws.join(', '), ss.join(', '), cs.join(', ')];
};
const formatGapRuleList = (wText, sText, cText) => {
  const ws = splitList(wText), ss = splitList(sText), cs = splitList(cText);
  if (ws.length !== ss.length || ws.length !== cs.length) return '';
  const fmtOne = (w, s, c) => {
    const o = [];
    if (w !== 'medium') o.push(w);
    if (s !== 'none') o.push(s);
    if (c !== 'currentcolor') o.push(c);
    return o.length ? o.join(' ') : 'medium';
  };
  const out = [];
  for (let i = 0; i < ws.length; i++) {
    const mw = /^repeat\(([^,]+),\s*(.+)\)$/.exec(ws[i]);
    const ms = /^repeat\(([^,]+),\s*(.+)\)$/.exec(ss[i]);
    const mc = /^repeat\(([^,]+),\s*(.+)\)$/.exec(cs[i]);
    if (mw || ms || mc) {
      if (!mw || !ms || !mc || mw[1] !== ms[1] || mw[1] !== mc[1]) return '';
      const rw = splitList(mw[2]), rs = splitList(ms[2]), rc = splitList(mc[2]);
      if (rw.length !== rs.length || rw.length !== rc.length) return '';
      out.push(`repeat(${mw[1]}, ${rw.map((x, j) => fmtOne(x, rs[j], rc[j])).join(', ')})`);
    } else {
      out.push(fmtOne(ws[i], ss[i], cs[i]));
    }
  }
  return out.join(', ');
};
// Cap and junction insets have independent start and end values.
// The unprefixed shorthand sets the same values on both axes.
for (const prefix of ['column-', 'row-', '']) {
  const name = prefix + 'rule-inset';
  const axes = prefix ? [prefix] : ['column-', 'row-'];
  for (const edge of ['', '-start', '-end', '-cap', '-junction']) {
    const parts = edge === '-start' || edge === '-end' ? [edge] : ['-start', '-end'];
    const kinds = edge === '-cap' || edge === '-junction' ? [edge] : ['-cap', '-junction'];
    const longs = axes.flatMap(axis => kinds.flatMap(kind => parts.map(side => axis + 'rule-inset' + kind + side)));
    short(name + edge, longs, T => {
      const pairs = chars(T, '/');
      if (pairs.length > (edge ? 1 : 2)) return null;
      const values = [];
      for (const pair of pairs) {
        if (!pair.length || pair.length > parts.length) return null;
        const a = value(longs[0], [pair[0]]);
        const b = pair.length === 2 ? value(longs[0], [pair[1]]) : a;
        if (a === null || b === null) return null;
        values.push(a, b);
      }
      const result = {};
      longs.forEach((key, index) => { result[key] = values[index % values.length]; });
      return result;
    }, g => {
      const values = longs.map(g);
      if (values.every(v => v === values[0])) return values[0];
      const size = parts.length * kinds.length;
      if (parts.length === 1 || values.some((v, i) => v !== values[i % size])) return '';
      return size === 2 ? values.slice(0, 2).join(' ') : values[0] + ' ' + values[1] + ' / ' + values[2] + ' ' + values[3];
    });
  }
}
short('column-rule', ['column-rule-width', 'column-rule-style', 'column-rule-color'], T => {
  const r = parseGapRuleList(T);
  return r ? { 'column-rule-width': r[0], 'column-rule-style': r[1], 'column-rule-color': r[2] } : null;
}, g => formatGapRuleList(g('column-rule-width'), g('column-rule-style'), g('column-rule-color')));
short('row-rule', ['row-rule-width', 'row-rule-style', 'row-rule-color'], T => {
  const r = parseGapRuleList(T);
  return r ? { 'row-rule-width': r[0], 'row-rule-style': r[1], 'row-rule-color': r[2] } : null;
}, g => formatGapRuleList(g('row-rule-width'), g('row-rule-style'), g('row-rule-color')));
short('rule', ['column-rule-width', 'column-rule-style', 'column-rule-color', 'row-rule-width', 'row-rule-style', 'row-rule-color'], T => {
  const r = parseGapRuleList(T);
  return r ? { 'column-rule-width': r[0], 'column-rule-style': r[1], 'column-rule-color': r[2], 'row-rule-width': r[0], 'row-rule-style': r[1], 'row-rule-color': r[2] } : null;
}, g => {
  const a = formatGapRuleList(g('column-rule-width'), g('column-rule-style'), g('column-rule-color'));
  const b = formatGapRuleList(g('row-rule-width'), g('row-rule-style'), g('row-rule-color'));
  return a && a === b ? a : '';
});
for (const part of ['width', 'style', 'color', 'break', 'visibility-items']) {
  short('rule-' + part, ['column-rule-' + part, 'row-rule-' + part], T => {
    const v = value('column-rule-' + part, T);
    return v === null ? null : { ['column-rule-' + part]: v, ['row-rule-' + part]: v };
  }, g => { const a = g('column-rule-' + part), b = g('row-rule-' + part); return a === b ? a : ''; });
}
anyShort('list-style', 'list-style-position list-style-image list-style-type');
Object.assign(SHORTS.get('list-style'), { parse: T => {
  const o = {}; let none = 0;
  for (const t of T) {
    if (t.t === 'i' && t.l === 'none') { if (++none > 2) return null; continue; }
    let hit = false;
    for (const k of ['list-style-position', 'list-style-image', 'list-style-type']) if (!(k in o)) { const s = value(k, [t]); if (s !== null) { o[k] = s; hit = true; break; } }
    if (!hit) return null;
  }
  const free = ['list-style-type', 'list-style-image'].filter(k => !(k in o));
  if (none > free.length || !T.length) return null;
  if (none) { if (none === 2 || free.length === 1) for (const k of free) o[k] = 'none'; else { o['list-style-type'] = 'none'; o['list-style-image'] = 'none'; } }
  for (const k of SHORTS.get('list-style').longs) if (!(k in o)) o[k] = initial(k);
  return o;
}, text: (g, computed) => { const p = g('list-style-position'), i = g('list-style-image'), t = g('list-style-type'); const v = []; if (p !== 'outside' || t === 'inside' || t === 'outside') v.push(p); if (i !== 'none') v.push(i); if (t !== 'disc') v.push(t); return v.length ? v.join(' ') : (computed ? 'outside none disc' : 'outside'); } });
anyShort('text-decoration', 'text-decoration-line text-decoration-thickness text-decoration-style text-decoration-color');
anyShort('text-emphasis', 'text-emphasis-style text-emphasis-color');
anyShort('-webkit-text-stroke', '-webkit-text-stroke-width -webkit-text-stroke-color');
anyShort('caret', 'caret-color caret-animation caret-shape');
anyShort('text-wrap', 'text-wrap-mode text-wrap-style');
short('white-space', ['white-space-collapse', 'text-wrap-mode', 'white-space-trim'], T => {
  const pre = { normal: ['collapse', 'wrap'], pre: ['preserve', 'nowrap'], 'pre-wrap': ['preserve', 'wrap'], 'pre-line': ['preserve-breaks', 'wrap'] };
  if (T.length === 1 && T[0].t === 'i' && pre[T[0].l]) return { 'white-space-collapse': pre[T[0].l][0], 'text-wrap-mode': pre[T[0].l][1], 'white-space-trim': 'none' };
  const o = {}, trims = [];
  if (!T.length || T.length > 5) return null;
  const trimOrder = ['discard-before', 'discard-after', 'discard-inner'];
  for (const t of T) {
    if (t.t === 'i' && trimOrder.includes(t.l)) { if (trims.includes(t.l)) return null; trims.push(t.l); continue; }
    const a = value('white-space-collapse', [t]); if (a !== null && !('white-space-collapse' in o)) { o['white-space-collapse'] = a; continue; }
    const b = value('text-wrap-mode', [t]); if (b === null || 'text-wrap-mode' in o) return null; o['text-wrap-mode'] = b;
  }
  const trim = trims.length ? trimOrder.filter(k => trims.includes(k)).join(' ') : 'none';
  return { 'white-space-collapse': 'collapse', 'text-wrap-mode': 'wrap', 'white-space-trim': trim, ...o };
}, g => {
  const a = g('white-space-collapse'), b = g('text-wrap-mode'), c = g('white-space-trim');
  if (c === 'none') {
    if (a === 'collapse') return b === 'wrap' ? 'normal' : b;
    if (a === 'preserve') return b === 'wrap' ? 'pre-wrap' : 'pre';
    if (a === 'preserve-breaks' && b === 'wrap') return 'pre-line';
    return b === 'wrap' ? a : `${a} ${b}`;
  }
  return [a !== 'collapse' ? a : '', b !== 'wrap' ? b : '', c].filter(Boolean).join(' ');
});
short('text-spacing', ['text-spacing-trim', 'text-autospace'], T => {
  if (T.length === 1 && T[0].t === 'i') {
    if (T[0].l === 'normal') return { 'text-spacing-trim': 'normal', 'text-autospace': 'normal' };
    if (T[0].l === 'none') return { 'text-spacing-trim': 'space-all', 'text-autospace': 'no-autospace' };
    if (T[0].l === 'auto') return { 'text-spacing-trim': 'auto', 'text-autospace': 'auto' };
  }
  if (T.some(t => t.t === 'i' && (t.l === 'auto' || t.l === 'none'))) return null;
  const r = CSSV.matchAll(CSSV.compile("<'text-spacing-trim'> || <'text-autospace'>"), T);
  if (!r) return null;
  const o = { 'text-spacing-trim': 'normal', 'text-autospace': 'normal' };
  for (const p of r) o[p.p] = p.s;
  return o;
}, g => {
  const t = g('text-spacing-trim'), a = g('text-autospace');
  if (t === 'normal' && a === 'normal') return 'normal';
  if (t === 'space-all' && a === 'no-autospace') return 'none';
  if (t === 'auto' && a === 'auto') return 'auto';
  return [t !== 'normal' ? t : '', a !== 'normal' ? a : ''].filter(Boolean).join(' ');
});
short('text-box', ['text-box-trim', 'text-box-edge'], T => {
  if (T.length === 1 && T[0].t === 'i' && T[0].l === 'normal') return { 'text-box-trim': 'none', 'text-box-edge': 'auto' };
  const r = CSSV.matchAll(CSSV.compile("<'text-box-trim'> || <'text-box-edge'>"), T);
  if (!r) return null;
  const o = { 'text-box-trim': 'trim-both', 'text-box-edge': 'auto' };
  for (const p of r) o[p.p] = p.p === 'text-box-edge' ? textBoxEdge(p.s) : p.s;
  return o;
}, g => {
  const t = g('text-box-trim'), e = g('text-box-edge');
  if (t === 'none' && e === 'auto') return 'normal';
  if (e === 'auto') return t;
  if (t === 'trim-both') return e;
  return `${t} ${e}`;
});
short('columns', ['column-width', 'column-count', 'column-height', 'column-wrap'], T => {
  const p = chars(T, '/');
  if (p.length > 2 || !p[0].length || p[0].length > 2) return null;
  const o = { 'column-width': 'auto', 'column-count': 'auto', 'column-height': 'auto', 'column-wrap': 'auto' };
  let w = false, c = false;
  for (const t of p[0]) { if (t.t === 'i' && t.l === 'auto') continue; const x = value('column-count', [t]); if (x !== null && !c) { o['column-count'] = x; c = true; continue; } const y = value('column-width', [t]); if (y === null || w) return null; o['column-width'] = y; w = true; }
  if (p.length > 1) { const h = value('column-height', p[1]); if (h === null) return null; o['column-height'] = h; }
  return o;
}, g => { const [w, c, h, r] = ['column-width', 'column-count', 'column-height', 'column-wrap'].map(g); if (r !== 'auto') return ''; const v = [w, c].filter(x => x !== 'auto'); return (v.length ? v.join(' ') : 'auto') + (h === 'auto' ? '' : ' / ' + h); });
short('container', ['container-name', 'container-type'], T => { const p = chars(T, '/'); if (p.length > 2) return null; const n = value('container-name', p[0]), t = p.length > 1 ? value('container-type', p[1]) : 'normal'; return n === null || t === null ? null : { 'container-name': n, 'container-type': t }; }, g => { const n = g('container-name'), t = g('container-type'); return t === 'normal' ? n : `${n} / ${t}`; });
short('position-try', ['position-try-order', 'position-try-fallbacks'], T => { const o = T.length > 1 ? value('position-try-order', T.slice(0, 1)) : null; const f = value('position-try-fallbacks', o === null ? T : T.slice(1)); return f === null ? null : { 'position-try-order': o === null ? 'normal' : o, 'position-try-fallbacks': f }; }, g => { const o = g('position-try-order'), f = g('position-try-fallbacks'); return o === 'normal' ? f : `${o} ${f}`; });
short('offset', ['offset-position', 'offset-path', 'offset-distance', 'offset-rotate', 'offset-anchor'], T => {
  const p = chars(T, '/');
  if (p.length > 2) return null;
  const o = { 'offset-position': 'normal', 'offset-path': 'none', 'offset-distance': '0px', 'offset-rotate': 'auto', 'offset-anchor': 'auto' };
  if (p.length > 1) { const a = value('offset-anchor', p[1]); if (a === null) return null; o['offset-anchor'] = a; }
  const r = CSSV.matchAll(CSSV.compile("[ <'offset-position'>? [ <'offset-path'> [ <'offset-distance'> || <'offset-rotate'> ]? ]? ]!"), p[0]);
  if (!r) return null;
  for (const x of r) o[x.p] = x.s;
  return o;
}, (g, computed) => {
  const [pos, path, distance, rotate, anchor] = SHORTS.get('offset').longs.map(g), parts = [];
  if (pos !== 'normal') parts.push(pos);
  // A non-default distance or rotation needs a path in the shorthand,
  // even when offset-path itself is none.
  const turn = !/^auto(?: 0(?:deg|grad|rad|turn))?$/.test(rotate);
  if (computed || path !== 'none' || distance !== '0px' || turn) {
    parts.push(path);
    if (computed || distance !== '0px') parts.push(distance);
    if (computed || turn) parts.push(rotate);
  }
  if (!parts.length) parts.push('normal');
  if (anchor !== 'auto') parts.push('/', anchor);
  return parts.join(' ');
});
for (const e of ['before', 'after', 'inside']) short('page-break-' + e, ['break-' + e], T => { if (T.length !== 1 || T[0].t !== 'i') return null; const k = T[0].l; if (e === 'inside' ? !['auto', 'avoid'].includes(k) : !['auto', 'avoid', 'left', 'right', 'always'].includes(k)) return null; return { ['break-' + e]: k === 'always' ? 'page' : k }; }, g => { const v = g('break-' + e); return v === 'page' ? 'always' : ['auto', 'avoid', 'left', 'right'].includes(v) ? v : ''; });

// Grids.
const GRID = ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'], AUTO = ['grid-auto-rows', 'grid-auto-columns', 'grid-auto-flow'];
const templateText = g => {
  const [rows, cols, areas] = GRID.map(g);
  if (areas === 'none') return rows === 'none' && cols === 'none' ? 'none' : `${rows} / ${cols}`;
  // Only a top-level keyword or function excludes the area form.
  // A bracketed line name such as [subgrid-start] is an identifier.
  const incompatible = list => tokenize(list).some(t =>
    (t.t === 'i' && t.l === 'subgrid') || (t.t === 'f' && t.l === 'repeat'));
  if (rows === 'none' || incompatible(rows) || incompatible(cols)) return '';
  const parts = splitTop(rows), strs = tokenize(areas).filter(t => t.t === 's').map(t => CSSV.strText(t.v)), out = [];
  let n = 0;
  for (const p of parts) { if (p[0] === '[') { out.push(p); continue; } if (n >= strs.length) return ''; out.push(strs[n++]); if (p !== 'auto') out.push(p); }
  if (n !== strs.length) return '';
  return out.join(' ') + (cols === 'none' ? '' : ' / ' + cols);
};
const templateParse = T => {
  if (T.length === 1 && T[0].t === 'i' && T[0].l === 'none') return { 'grid-template-rows': 'none', 'grid-template-columns': 'none', 'grid-template-areas': 'none' };
  const p = chars(T, '/');
  if (p.length > 2) return null;
  if (T.some(t => t.t === 's')) {
    const rows = [], strs = [], A = p[0];
    let i = 0, named = null;
    const names = () => { if (A[i] && A[i].t === '[') { const r = CSSV.matchAll(CSSV.production('line-names'), [A[i]]); if (!r) return false; i++; return join(r).slice(1, -1); } return null; };
    let lead = names();
    if (lead === false) return null;
    while (i < A.length) {
      if (A[i].t !== 's') return null;
      strs.push(A[i++]);
      let size = 'auto';
      if (A[i] && A[i].t !== 's' && A[i].t !== '[') { const r = CSSV.matchAll(CSSV.production('track-size'), [A[i]]); if (!r) return null; size = join(r); i++; }
      if (lead) rows.push(`[${lead}]`);
      rows.push(size);
      lead = null;
      const b = names();
      if (b === false) return null;
      if (b !== null) { const c = names(); if (c === false || (c !== null && i >= A.length)) return null; lead = c ? (b ? b + ' ' + c : c) : b; }
    }
    if (lead) rows.push(`[${lead}]`);
    const areas = value('grid-template-areas', strs);
    if (areas === null) return null;
    let cols = 'none';
    if (p.length > 1) { const r = CSSV.matchAll(CSSV.production('explicit-track-list'), p[1]); if (!r) return null; cols = join(r); }
    return { 'grid-template-rows': rows.join(' '), 'grid-template-columns': cols, 'grid-template-areas': areas };
  }
  if (p.length !== 2) return null;
  const r = value('grid-template-rows', p[0]), c = value('grid-template-columns', p[1]);
  return r === null || c === null ? null : { 'grid-template-rows': r, 'grid-template-columns': c, 'grid-template-areas': 'none' };
};
short('grid', [...GRID, ...AUTO], T => {
  const auto = { 'grid-auto-rows': 'auto', 'grid-auto-columns': 'auto', 'grid-auto-flow': 'row' };
  const t = templateParse(T);
  if (t) return { ...t, ...auto };
  const p = chars(T, '/');
  if (p.length !== 2) return null;
  const flow = A => { let n = 0, d = false, f = false; while (n < A.length && n < 2 && A[n].t === 'i' && (A[n].l === 'auto-flow' || A[n].l === 'dense')) { if (A[n].l === 'dense') d = true; else f = true; n++; } return f && n <= (d ? 2 : 1) ? { d, rest: A.slice(n) } : null; };
  const l = flow(p[0]), r = flow(p[1]);
  if (l && !r) { const c = value('grid-template-columns', p[1]), s = l.rest.length ? value('grid-auto-rows', l.rest) : 'auto'; return c === null || s === null ? null : { 'grid-template-rows': 'none', 'grid-template-columns': c, 'grid-template-areas': 'none', 'grid-auto-rows': s, 'grid-auto-columns': 'auto', 'grid-auto-flow': l.d ? 'dense' : 'row' }; }
  if (r && !l) { const c = value('grid-template-rows', p[0]), s = r.rest.length ? value('grid-auto-columns', r.rest) : 'auto'; return c === null || s === null ? null : { 'grid-template-rows': c, 'grid-template-columns': 'none', 'grid-template-areas': 'none', 'grid-auto-rows': 'auto', 'grid-auto-columns': s, 'grid-auto-flow': r.d ? 'column dense' : 'column' }; }
  return null;
}, g => {
  const [rows, cols, areas] = GRID.map(g), [ar, ac, flow] = AUTO.map(g);
  if (ar === 'auto' && ac === 'auto' && flow === 'row') return templateText(g);
  if (areas !== 'none') return '';
  const dense = /dense/.test(flow) ? ' dense' : '';
  if (/column/.test(flow)) return cols === 'none' && ar === 'auto' ? `${rows} / auto-flow${dense}${ac === 'auto' ? '' : ' ' + ac}` : '';
  return rows === 'none' && ac === 'auto' ? `auto-flow${dense}${ar === 'auto' ? '' : ' ' + ar} / ${cols}` : '';
});
short('grid-template', GRID, templateParse, templateText);
short('grid-lanes', ['grid-template-rows', 'grid-template-columns', 'grid-template-areas', 'grid-lanes-direction'], T => {
  if (!T.length) return null;
  let area = null, dir = null, trackToks = [];
  let i = 0;
  while (i < T.length) {
    const t = T[i];
    if (t.t === 's') {
      if (area !== null) return null;
      const a = value('grid-template-areas', [t]);
      if (a === null) return null;
      area = a; i++; continue;
    }
    if (t.t === 'i' && (t.l === 'normal' || t.l === 'row' || t.l === 'column')) {
      if (dir !== null) return null;
      let j = i + 1;
      while (j < T.length && T[j].t === 'i' && (T[j].l === 'fill-reverse' || T[j].l === 'track-reverse')) j++;
      const d = value('grid-lanes-direction', T.slice(i, j));
      if (d === null) return null;
      dir = d; i = j; continue;
    }
    if (trackToks.length) return null;
    let j = i;
    while (j < T.length && T[j].t !== 's' && !(T[j].t === 'i' && (T[j].l === 'normal' || T[j].l === 'row' || T[j].l === 'column'))) j++;
    trackToks = T.slice(i, j);
    i = j;
  }
  let tracks = 'none';
  if (trackToks.length) {
    tracks = value('grid-template-columns', trackToks);
    if (tracks === null) return null;
  }
  const d = dir || 'column';
  const isRow = d.startsWith('row');
  let areasOut = area || 'none';
  if (area && isRow) {
    const words = CSSV.tokenize(area)[0].v.split(/\s+/).filter(Boolean);
    areasOut = words.map(w => CSSV.strText(w)).join(' ');
  }
  return {
    'grid-template-rows': isRow ? tracks : 'none',
    'grid-template-columns': isRow ? 'none' : tracks,
    'grid-template-areas': areasOut,
    'grid-lanes-direction': d,
  };
}, g => {
  const d = g('grid-lanes-direction'), isRow = d.startsWith('row');
  const tracks = isRow ? g('grid-template-rows') : g('grid-template-columns');
  let areas = g('grid-template-areas');
  if (areas !== 'none' && isRow) {
    const strs = tokenize(areas).filter(t => t.t === 's').map(t => t.v);
    areas = CSSV.strText(strs.join(' '));
  }
  return [areas !== 'none' ? areas : '', tracks !== 'none' ? tracks : '', d].filter(Boolean).join(' ');
});
const custom = s => { if (s === 'auto') return false; const t = tokenize(s); return t.length === 1 && t[0].t === 'i'; };
const lineShort = (name, longs) => short(name, longs, T => {
  const p = chars(T, '/');
  if (p.length > longs.length) return null;
  const v = p.map(q => value(longs[0], q));
  if (v.includes(null)) return null;
  const or = x => (x !== undefined && custom(x) ? x : 'auto');
  if (longs.length === 2) { if (v[1] === undefined) v[1] = or(v[0]); } else { if (v[1] === undefined) v[1] = or(v[0]); if (v[2] === undefined) v[2] = or(v[0]); if (v[3] === undefined) v[3] = or(v[1]); }
  return Object.fromEntries(longs.map((l, i) => [l, v[i]]));
}, g => {
  const v = longs.map(g), or = x => (custom(x) ? x : 'auto');
  if (v.length === 4) { if (v[3] === or(v[1])) { v.pop(); if (v[2] === or(v[0])) { v.pop(); if (v[1] === or(v[0])) v.pop(); } } } else if (v[1] === or(v[0])) v.pop();
  return v.join(' / ');
});
lineShort('grid-row', ['grid-row-start', 'grid-row-end']);
lineShort('grid-column', ['grid-column-start', 'grid-column-end']);
lineShort('grid-area', ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end']);
short('all', [...PROPS.keys()].filter(p => p !== 'direction' && p !== 'unicode-bidi'), () => null, g => '');
const NOT_ALL = 1; // `all` is never in a longhand's list of shorthands to look for
for (const d of PROPS.values()) if (d.in) d.in = d.in.filter(n => n !== 'all').sort((a, b) => SHORTS.get(b).longs.length - SHORTS.get(a).longs.length || (a[0] === '-') - (b[0] === '-') || (a < b ? -1 : 1));

// ------------------------------------------------------------- reading
const SUBSTITUTES = new Set(['var', 'env', 'attr', 'if', 'inherit', 'ident', 'random-item']);
const substitutes = t => t.t === 'f' && (SUBSTITUTES.has(t.l) || (t.v.startsWith('--') && t.v.length > 2));
// var(--x) and friends are well formed.
const wellFormed = T => T.every(t => {
  if (t.t === '!') return false;
  if (t.t === 'f' && (t.l === 'var' || t.l === 'env' || t.l === 'attr' || t.l === 'inherit' || t.l === 'ident' || t.l === 'random-item')) {
    const parts = CSSV.splitComma(t.a);
    const p = parts[0];
    if (!p.length || (p[0].t === '{' && !p[0].a.length) || (p.length > 1 && p.some(x => x.t === '{'))) return false;
    if (t.a.some(x => x.t === 'c' && (x.v === '!' || x.v === ';'))) return false;
    if (t.l === 'attr' && p[0].t !== 'i' && p[0].v !== '|' && !(p[0].t === 'f' && substitutes(p[0]))) return false;
    if (t.l === 'inherit' && (p.length !== 1 || p[0].t !== 'i' || !p[0].v.startsWith('--') || p[0].v.length < 3)) return false;
    if (t.l === 'ident' && (parts.length > 1 || t.a.some(x => x.t === '{'))) return false;
    if (t.l === 'random-item') {
      if (parts.length < 2) return false;
      for (let i = 1; i < parts.length; i++) {
        const seg = parts[i];
        if (seg.some(x => x.t === '{') && seg.length > 1) return false;
      }
    }
  }
  return !t.a || wellFormed(t.a);
});
const resolveName = p => ALIAS[p] || p;
const isProperty = p => PROPS.has(p) || SHORTS.has(p) || p in ALIAS;
const cache = new Map();
const computedCache = new Map();
let urlCacheBase = '';
const urlComputedCache = new Map();
// Cached document base URL: avoids repeated `base[href]` DOM queries on
// pages with no <base> element, while tracking tree and attribute mutations.
let baseVer = -1, baseTreeVer = -1, baseOwn = '', baseDoc = null, baseHasEl = false, baseVal = '';
const baseURL = () => {
  const own = K.base || K.url || '', doc = G.document;
  if (!doc) return own;
  if (doc === baseDoc && own === baseOwn) {
    if (!baseHasEl) {
      if ($.version(true) === baseTreeVer) return baseVal;
    } else if ($.version() === baseVer) {
      return baseVal;
    }
  }
  baseDoc = doc;
  baseOwn = own;
  baseTreeVer = $.version(true);
  baseVer = $.version();
  const b = $.query(doc, 'base', false);
  baseHasEl = !!b;
  if (!b) return baseVal = own;
  const bh = $.attr(b, 'href') !== null ? b : $.query(doc, 'base[href]', false);
  if (bh) try { return baseVal = new URL($.attr(bh, 'href'), own).href; } catch {}
  return baseVal = own;
};
const peekComputed = (p, text) => {
  if (text.length > 1024) return undefined;
  const key = p + '\0' + text;
  let r = computedCache.get(key);
  if (r !== undefined) return r;
  if (urlComputedCache.size) {
    const base = baseURL();
    if (base === urlCacheBase) return urlComputedCache.get(key);
    urlComputedCache.clear();
    urlCacheBase = base;
  }
  return undefined;
};
// The canonical text of a longhand's value, or null when it can't have it.
const parseLonghand = (p, text) => {
  const c = CSSV.computed();
  if (text.length > 1024) return longhandNow(p, text);
  if (c) {
    if (c.typed || c.exactOrigin) return longhandNow(p, text);
    const key = p + '\0' + text;
    let r = computedCache.get(key);
    if (r !== undefined) return r;
    if (c.stdUrl && urlComputedCache.size) {
      const base = baseURL();
      if (base !== urlCacheBase) { urlComputedCache.clear(); urlCacheBase = base; }
      else { r = urlComputedCache.get(key); if (r !== undefined) return r; }
    }
    r = CSSV.runTracked(() => longhandNow(p, text));
    const flags = CSSV.pureFlags();
    if (flags === 0) {
      if (computedCache.size >= 2048) computedCache.clear();
      computedCache.set(key, r);
    } else if (flags === 2 && c.stdUrl) {
      const base = baseURL();
      if (base !== urlCacheBase) { urlComputedCache.clear(); urlCacheBase = base; }
      if (urlComputedCache.size >= 1024) urlComputedCache.clear();
      urlComputedCache.set(key, r);
    }
    return r;
  }
  const key = p + '\0' + text;
  let r = cache.get(key);
  if (r === undefined) { if (cache.size > 4000) cache.clear(); r = longhandNow(p, text); cache.set(key, r); }
  return r;
};
const ANCHORED = /^(top|left|right|bottom|inset-.*)$/;
const longhandNow = (p, text) => { const T = tokenize(text); return T.length ? CSSV.withRandProp(p, T, () => value(p, T)) : null; };
// What setting property p (any kind) to the text gives: {longhand: text} — or
// {raw: text} for a value that has to wait for its var()s — or null.
const parse = (p, text) => {
  const was = p;
  p = resolveName(p);
  if (was === '-webkit-perspective' && /^\s*[\d.]+\s*$/.test(text)) text = text.trim() + 'px';
  if (was === '-webkit-transform') text = text.replace(/(perspective\(\s*[\d.]+)(?=\s*\))/g, '$1px');
  // Avoid retaining a second copy of embedded resources as a cache key.
  if (text.length > 1024) return parseNow(p, text);
  const key = '=' + p + '\0' + text;
  let r = cache.get(key);
  if (r === undefined) { if (cache.size > 4000) cache.clear(); r = parseNow(p, text); cache.set(key, r); }
  return r;
};
const stripOuter = s => {
  let a = 0, b = s.length;
  const ws = c => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
  while (a < b) {
    if (ws(s.charCodeAt(a))) { a++; continue; }
    if (s.charCodeAt(a) === 47 && s.charCodeAt(a + 1) === 42) { const e = s.indexOf('*/', a + 2); a = e < 0 ? b : e + 2; continue; }
    break;
  }
  while (b > a) {
    if (ws(s.charCodeAt(b - 1))) { b--; continue; }
    if (b - a >= 4 && s.charCodeAt(b - 2) === 42 && s.charCodeAt(b - 1) === 47) {
      const k = s.lastIndexOf('/*', b - 4);
      if (k >= a && s.indexOf('*/', k + 2) === b - 2) { b = k; continue; }
    }
    break;
  }
  return s.slice(a, b);
};
const parseNow = (p, text) => {
  if (p.startsWith('--')) {
    if (p.length < 3) return null;
    const T = tokenize(text);
    if (bad(T) || !wellFormed(T)) return null;
    const s = stripOuter(text);
    return { [p]: s === '' ? ' ' : customText(s) };
  }
  const T = tokenize(text), sh = SHORTS.get(p);
  if (!T.length || bad(T)) return null;
  if (!sh && !PROPS.has(p)) return null;
  const longs = sh ? sh.longs : [p];
  if (T.length === 1 && T[0].t === 'i' && WIDE.has(T[0].l)) return Object.fromEntries(longs.map(l => [l, T[0].l]));
  if (some(T, substitutes)) return wellFormed(T) ? { raw: stripOuter(text) } : null;
  if (some(T, t => t.t === 'f' && t.l === 'anchor') && !ANCHORED.test(longs[0])) return null;
  if (!sh) { const v = CSSV.withRandProp(p, T, () => value(p, T)); return v === null ? null : { [p]: v }; }
  return CSSV.withRandProp(p, T, () => sh.parse(T, text));
};
const customText = text => { const s = text.trim(); let d = [], q = ''; for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '\\') { i++; continue; } if (q) { if (c === q) q = ''; continue; } if (c === '"' || c === "'") q = c; else if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); if (e < 0) return s + '*/'; i = e + 1; } else if (c === '(') d.push(')'); else if (c === '[') d.push(']'); else if (c === '{') d.push('}'); else if (c === ')' || c === ']' || c === '}') d.pop(); } return s + q + d.reverse().join(''); };
const bad = T => T.some(t => t.t === '!' || (t.t === 'c' && (t.v === ';' || t.v === '!'))) || some(T, t => t.t === '!');

return { PROPS, SHORTS, ALIAS, parse, parseLonghand, peekComputed, baseURL, resolveName, isProperty, initial, splitTop, splitList, splitTypedList, four, customText, substitutes, value, pathData, pathValue };
})();
