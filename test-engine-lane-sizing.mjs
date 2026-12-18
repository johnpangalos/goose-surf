import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// A wide automatic item contributes to every possible run of tracks.
// An item tied to a line contributes only at that position.
const cases = [];
for (const axis of ['column', 'row']) {
  const size = axis === 'column' ? 'width' : 'height';
  const cross = axis === 'column' ? 'height' : 'width';
  for (const gap of [0, 3]) {
    for (const span of [1, 2, 3]) {
      for (const start of ['auto', '2']) {
        const label = [axis, gap, span, start].join('/');
        cases.push([label, `<!doctype html><style>
          body {margin:0}
          main {
            display:inline-grid-lanes; vertical-align:top; grid-template-${axis}s:repeat(4, auto);
            ${size}:min-content; gap:${gap}px; fit-tolerance:0; background:#ccc
          }
          i {background:blue; ${size}:12px; ${cross}:12px}
          aside {
            grid-${axis}:${start} / span ${span}; background:orange;
            ${size}:${24 * span + gap * (span - 1)}px; ${cross}:12px
          }
        </style><main><i></i><i></i><i></i><i></i><aside></aside></main>`]);
      }
    }
  }
  for (const invalid of ['auto repeat(auto-fill, auto)', 'repeat(auto-fit, 12px) repeat(2, 1fr)']) {
    cases.push([axis + '/' + invalid, `<!doctype html><style>
      body {margin:0}
      main {
        display:grid-lanes; grid-template-${axis}s:24px 48px;
        grid-template-${axis}s:${invalid}; width:120px; height:120px
      }
      i {background:green; ${cross}:12px}
    </style><main><i></i><i></i></main>`]);
  }
}

// Static positions follow the reversed stack edge. Across tracks,
// logical start and flex-start can select opposite sides of the box.
for (const axis of ['column', 'row']) {
  for (const dir of ['ltr', 'rtl']) {
    for (const reverse of ['track-reverse', 'fill-reverse', 'track-reverse fill-reverse']) {
      for (const align of ['normal', 'start', 'end', 'center', 'flex-start', 'flex-end', 'stretch']) {
        const label = [axis, dir, reverse, align].join('/');
        cases.push([label, `<!doctype html><style>
          body {margin:0}
          main {
            display:grid-lanes; position:relative; width:150px; height:120px;
            grid-lanes-direction:${axis} ${reverse}; grid-template-${axis}s:40px 60px;
            direction:${dir}; gap:10px; background:#ccc
          }
          i {background:blue; width:20px; height:20px}
          aside {position:absolute; place-self:${align}; background:orange; width:14px; height:16px}
        </style><main><i></i><i></i><aside></aside></main>`]);
      }
    }
  }
}

// Negative margins may absorb some or all of the gap after an item.
// The next item must never move behind the start of its predecessor.
for (const axis of ['column', 'row']) {
  const size = axis === 'column' ? 'height' : 'width';
  const after = axis === 'column' ? 'bottom' : 'right';
  for (const reverse of ['', 'fill-reverse']) {
    for (const margin of [-8, -16, -20, -24, -32]) {
      cases.push([`${axis}/${reverse || 'forward'}/${margin}`, `<!doctype html><style>
        body {margin:0}
        main {
          display:grid-lanes; grid-template-${axis}s:40px;
          grid-lanes-direction:${axis} ${reverse}; gap:8px;
          width:120px; height:120px; background:#ccc
        }
        i {background:blue; ${size}:28px}
        aside {background:orange; ${size}:16px; margin-${after}:${margin}px}
        i:last-child {background:green}
      </style><main><i></i><aside></aside><i></i></main>`]);
    }
  }
}

// A small inline block supplies a visible baseline without depending
// on installed fonts. The marker outside the lanes exposes the chosen
// baseline even when the first or last item in a column is empty.
const marker = '<span><b></b></span>';
for (const align of ['baseline', 'last baseline']) {
  for (const mask of ['1111', '0110', '1001', '0011', '1100', '0000']) {
    const items = [...mask].map(on => `<i>${on === '1' ? marker : ''}</i>`).join('');
    for (const reverse of ['', 'fill-reverse']) {
      const label = [align, mask, reverse].join('/');
      cases.push([label, `<!doctype html><style>
        body {margin:0; display:flex; align-items:${align}; font-size:0}
        main {
          display:grid-lanes; grid-template-columns:40px 40px;
          grid-lanes-direction:column ${reverse}; gap:6px; border:1px solid red
        }
        i {display:flex; align-items:end; height:28px; background:#ccc}
        i:nth-child(even) {height:44px; background:#eee}
        i:last-child {align-items:start}
        b {display:inline-block; width:8px; height:12px; background:blue}
        aside {width:32px; background:orange}
      </style><aside><b></b></aside><main>${items}</main>`]);
    }
  }
}

// The packed group may be smaller or larger than the container.
// Distributed alignment uses the same fallback as a single subject.
for (const axis of ['column', 'row']) {
  const size = axis === 'column' ? 'height' : 'width';
  const prop = axis === 'column' ? 'align-content' : 'justify-content';
  for (const extent of [32, 120]) {
    for (const reverse of ['', 'fill-reverse']) {
      for (const align of ['start', 'end', 'center', 'flex-start', 'flex-end', 'stretch', 'space-between', 'space-around', 'space-evenly', 'safe center']) {
        const label = [axis, extent, reverse, align].join('/');
        cases.push([label, `<!doctype html><style>
          body {margin:0}
          main {
            display:grid-lanes; grid-template-${axis}s:40px 40px;
            grid-lanes-direction:${axis} ${reverse}; gap:6px; background:#ccc;
            width:${extent}px; height:${extent}px; ${prop}:${align}
          }
          i {background:blue; ${size}:60px}
          aside {background:orange; ${size}:18px}
        </style><main><i></i><aside></aside><aside></aside></main>`]);
      }
    }
  }
}
// A child's intrinsic size exceeds the percentage basis in the fill axis.
for (const axis of ['column', 'row']) {
  const size = axis === 'column' ? 'height' : 'width';
  for (const prop of [size, 'max-' + size, 'min-' + size]) {
    for (const value of ['100%', 'calc(100% + 2px)']) {
      cases.push([axis + '/' + prop + '/' + value, `<!doctype html><style>
        body {margin:0}
        main {
          display:grid-lanes; grid-template-${axis}s:40px;
          width:16px; height:16px; place-items:start
        }
        aside {background:orange; ${prop}:${value}}
        i {display:block; width:30px; height:30px}
      </style><main><aside><i></i></aside></main>`]);
    }
  }
}

// Named areas can extend the grid without selecting its track axis.
for (const areas of ['"a b c"', '"a" "b" "c"', '"a b" "c d"']) {
  for (const target of ['auto', 'a', 'c']) {
    cases.push(['areas/' + areas + '/' + target, `<!doctype html><style>
      body {margin:0}
      main {
        display:grid-lanes; width:150px; height:120px; place-content:start;
        grid-template-rows:20px 30px 40px; grid-template-areas:${areas}
      }
      i {background:blue; min-width:12px; min-height:12px}
      i:last-child {grid-area:${target}; background:orange}
    </style><main><i></i><i></i><i></i><i></i></main>`]);
  }
}

// The shorter stack moves the subgrid one column to the right in LTR.
// The middle example changes the split but keeps the same outer width.
for (const tracks of ['40px 30px 20px', '40px 20px 40px', '20px 30px 40px']) {
  for (const dir of ['ltr', 'rtl']) {
    for (const gap of [2, 8]) {
      cases.push([`move/${tracks}/${dir}/${gap}`, `<!doctype html><style>
        body {margin:0}
        main {display:grid-lanes; direction:${dir}; grid-template-columns:${tracks}; gap:2px; fit-tolerance:0}
        i {background:blue; height:10px}
        main > i:first-child {height:30px}
        aside {display:grid; grid-template-columns:subgrid; grid-column:auto/span 2; gap:${gap}px; background:#ddd}
        aside > i {background:orange}
      </style><main><i></i><i></i><i></i><aside data-tracks="grid-template-columns"><i></i><i></i></aside></main>`]);
    }
  }
}

for (const axis of ['column', 'row']) {
  const size = axis === 'column' ? 'height' : 'width';
  // With opposite directions, implicit area names and explicitly
  // named lines can put an item in different tracks.
  const areas = axis === 'column' ? '". foo . ."' : '"." "foo" "." "."';
  for (const display of ['grid', 'grid-lanes']) {
    for (const implicit of [true, false]) {
      const tracks = implicit ? '10px 20px 30px 40px; grid-template-areas:' + areas : '10px [foo] 20px 30px 40px';
      for (const absolute of [true, false]) {
        cases.push([`lines/${display}/${axis}/${implicit}/${absolute}`, `<!doctype html><style>
          body {margin:0}
          main {display:${display}; width:120px; height:120px; place-content:start; grid-template-${axis}s:${tracks}}
          aside {
            display:grid; grid-template-${axis}s:subgrid; direction:rtl;
            grid-${axis}:1/span 4; position:relative; ${size}:60px; background:#ddd
          }
          i {display:block; ${absolute ? 'position:absolute; inset:0' : ''}; grid-${axis}:foo/span 1; background:green}
        </style><main><aside><i></i></aside></main>`]);
      }
    }
  }

  for (const mode of ['horizontal-tb', 'vertical-rl', 'vertical-lr']) {
    for (const child of ['column', 'row']) {
      cases.push([`resolved/${axis}/${mode}/${child}`, `<!doctype html><style>
        body {margin:0}
        main {display:grid-lanes; grid-template-${axis}s:30px 40px 50px; width:120px; height:120px; place-content:start}
        aside {display:grid; grid-template-${child}s:subgrid [x]; writing-mode:${mode}; grid-${axis}:1/span 3}
        i {display:block; width:10px; height:20px; grid-${child}:2/span 2; background:green}
      </style><main><aside data-tracks="grid-template-${child}s"><i></i></aside></main>`]);
    }
  }
}

// Provisional placement cannot supply names to an automatic subgrid.
// A definite start still exposes the parent's named lines.
for (const axis of ['column', 'row']) {
  const size = axis === 'column' ? 'width' : 'height';
  const cross = axis === 'column' ? 'height' : 'width';
  for (const pos of ['auto', '1']) {
    cases.push([axis + '/names/' + pos, `<!doctype html><style>
      body {margin:0}
      main {display:grid-lanes; grid-template-${axis}s:repeat(4, [a] 30px) [a]}
      aside {display:grid; grid-template-${axis}s:subgrid; grid-${axis}:${pos}/span 4; ${cross}:40px}
      i {grid-${axis}:span a / a 3; background:orange}
    </style><main><aside><i></i></aside></main>`]);
  }
  for (const pad of [0, 5]) {
    cases.push([axis + '/repeat/subgrid/' + pad, `<!doctype html><style>
      body {margin:0}
      main {display:grid-lanes; grid-template-${axis}s:repeat(auto-fill, auto); ${size}:150px}
      aside {display:grid; ${size}:25px; grid-template-${axis}s:subgrid; padding:${pad}px; background:green}
      i {background:orange; ${size}:25px; ${cross}:25px}
      aside i {${size}:50px}
    </style><main><i></i><aside><i></i></aside><i></i><i></i><i></i></main>`]);
  }
  // The number of repetitions depends on definite contributions too.
  // Some positions also leave indivisible units for track stretching.
  for (const pos of ['1', '2', '3', '4', '-2', '-3', '-4']) {
    const prefix = pos === '1' ? '30px ' : '';
    cases.push([axis + '/repeat/' + pos, `<!doctype html><style>
      body {margin:0}
      main {display:grid-lanes; grid-template-${axis}s:${prefix}repeat(auto-fill, auto); ${size}:150px}
      i {background:orange; ${size}:30px; ${cross}:25px}
      aside {grid-${axis}:${pos}; ${size}:70px; ${cross}:15px; background:green}
    </style><main><aside></aside><i></i><i></i><i></i><i></i><i></i></main>`]);
  }
}

// Some collapsed lanes don't move any visible box. Check the resolved
// track list too, including when no item needs automatic placement.
for (const axis of ['column', 'row']) {
  const prop = 'grid-template-' + axis + 's';
  for (const [display, direction] of [['grid', ''], ['grid-lanes', ''], ['grid-lanes', 'track-reverse']]) {
    for (const pattern of ['10px', '10px 10px', '10px 10px 10px']) {
      for (const pos of ['', '2', 'auto', 'span 2', '-2', 'auto,4']) {
        const items = pos && pos.split(',').map(p => `<i style="grid-${axis}:${p}"></i>`).join('');
        cases.push([`${display} ${axis} ${direction} auto-fit(${pattern}) ${pos || 'empty'}`, `<!doctype html><style>
          main {display:${display}; width:120px; height:120px; grid-lanes-direction:${axis} ${direction};
            ${prop}:repeat(auto-fit, ${pattern})}
          i {display:block; width:8px; height:8px; background:green}
        </style><main data-tracks="${prop}">${items}</main>`]);
      }
    }
  }
}

// Compare the starting edge and both ends of the scroll range, including
// the case where only the axis perpendicular to the tracks can scroll.
for (const axis of ['column', 'row']) {
  const prop = 'grid-template-' + axis + 's';
  const align = axis === 'column' ? 'justify-content' : 'align-content';
  for (const dir of ['ltr', 'rtl']) for (const overflow of ['visible', 'clip', 'auto', 'hidden']) {
    for (const size of [80,140]) for (const how of ['normal', 'center', 'end', 'safe start']) {
      cases.push([`${axis} ${dir} ${overflow} ${size} ${how}`, `<!doctype html><style>
        main {display:grid-lanes; width:${size}px; height:${size}px; grid-lanes-direction:${axis} track-reverse;
          direction:${dir}; overflow:${overflow}; ${align}:${how}; ${prop}:repeat(3,40px)}
        i {display:block; width:40px; height:40px; background:green}
        i:first-child {background:red}
      </style><main data-scroll><i></i><i></i><i></i></main>`]);
    }
  }
}

for (const axis of ['row', 'column']) {
  for (const display of ['grid', 'grid-lanes']) for (const dir of ['ltr', 'rtl']) {
    for (const overflow of ['auto clip', 'clip auto', 'visible', 'clip']) for (const items of [0, 1, 3]) {
      cases.push([`${display} ${axis} ${dir} ${overflow} ${items} short items`, `<!doctype html><style>
        main {display:${display}; width:100px; height:100px; direction:${dir}; overflow:${overflow};
          grid-template-${axis}s:repeat(3,40px); grid-lanes-direction:${axis} track-reverse;
          grid-auto-flow:${axis === 'row' ? 'column' : 'row'}}
        i {display:block; width:30px; height:30px; background:green}
      </style><main data-scroll>${'<i></i>'.repeat(items)}</main>`]);
    }
  }
}

// A vertical grid swaps the physical axes of its track sizes and
// scroll origins. Empty tracks must contribute even with no visible ink.
for (const mode of ['vertical-rl', 'vertical-lr', 'sideways-lr', 'sideways-rl']) {
  for (const dir of ['ltr', 'rtl']) for (const axis of ['column', 'row']) {
    for (const display of ['grid', 'grid-lanes']) for (const count of [0, 1, 3]) {
      cases.push([`${mode} ${dir} ${axis} ${display} ${count}`, `<!doctype html><style>
        main {display:${display}; width:80px; height:90px; writing-mode:${mode}; direction:${dir};
          border:solid 2px; padding:2px 3px 4px 5px; overflow:auto;
          grid-template-${axis}s:repeat(3,40px); grid-lanes-direction:${axis} track-reverse;
          grid-auto-flow:${axis === 'row' ? 'column' : 'row'}}
        i {display:block; width:24px; height:24px; background:green}
        i:first-child {background:red}
      </style><main data-scroll>${'<i></i>'.repeat(count)}</main>`]);
    }
  }
}

// Orthogonal labels on different lanes have independent heights.
for (const mode of ['vertical-rl', 'vertical-lr']) {
  for (const align of ['normal', 'start']) for (const height of ['auto', 'max-content']) {
    for (const first of ['auto', 'fit-content']) for (const count of [1, 2]) {
      cases.push([`${mode} ${align} ${height} ${first} ${count} per lane`, `<!doctype html><style>
        main {display:grid-lanes; width:140px; gap:4px; align-items:${align}; grid-template-columns:auto auto auto}
        i {grid-column:1; writing-mode:${mode}; height:${height}; background:green; font-size:0}
        i:nth-of-type(even) {grid-column:3; background:blue}
        i::before {content:""; display:block; height:26px; width:12px}
        i:nth-of-type(even)::before {height:60px}
        aside {grid-column:2; height:${first}; background:orange}
        aside::before {content:""; display:block; height:42px; width:20px}
      </style><main><aside></aside>${'<i></i><i></i>'.repeat(count)}</main>`]);
    }
  }
}

// Row lanes wrap each item against the container, even when a
// preceding item occupies part of the same lane.
for (const width of [80, 120]) for (const gap of [0, 4]) {
  for (const align of ['normal', 'start']) for (const height of ['auto', '200%']) {
    cases.push([`row ${width} gap ${gap} ${align} ${height}`, `<!doctype html><style>
      main {display:grid-lanes; grid-lanes-direction:row; width:${width}px; height:90px; gap:${gap}px;
        justify-items:${align}; fit-tolerance:0}
      i {grid-row:1; font-size:0; background:green}
      i:nth-child(even) {grid-row:2; height:${height}; background:orange}
      b {display:inline-block; width:34px; height:10px; background:blue}
    </style><main><i><b></b></i>${'<i><b></b><b></b><b></b><b></b></i>'.repeat(3)}</main>`]);
  }
}

// An explicitly stretched item can fill only the gap left by its neighbors.
for (const pack of ['dense', 'normal']) for (const gap of [0, 4]) {
  cases.push([`stretch in ${pack} packing with gap ${gap}`, `<!doctype html><style>
    main {display:grid-lanes; grid-lanes-direction:row; width:140px; gap:${gap}px;
      grid-template-rows:repeat(2, 24px); grid-lanes-pack:${pack}; justify-items:stretch}
    i {grid-row:1; width:44px; background:green}
    aside {grid-row:2; background:orange}
  </style><main><i></i><i style="grid-row:span 2"></i><aside></aside></main>`]);
}

// A spanning successor sets the end of the opening. Stretching the
// first item to the widest neighbor before placement changes the stack.
for (const gap of [0, 4]) for (const self of [true, false]) for (const first of [16, 48]) {
  cases.push([`stretch before spanners, gap ${gap}, self ${self}, first ${first}`, `<!doctype html><style>
    main {display:grid-lanes; width:160px; grid-template-rows:repeat(3, 24px);
      gap:${gap}px; justify-items:${self ? 'normal' : 'stretch'}}
    i {background:green; justify-self:${self ? 'stretch' : 'auto'}}
    b {display:block; width:${first}px; height:8px; background:orange}
  </style><main><i><b></b></i><i style="width:32px"></i><i style="width:76px"></i>
    <i style="grid-row:span 2"></i><i style="grid-row:span 3"></i></main>`]);
}

// Independent stacks inherit the track sizes. A child tied to a line
// affects that track only, while an automatic one can reach either edge.
for (const axis of ['column', 'row']) {
  const size = axis === 'column' ? 'width' : 'height';
  const cross = axis === 'column' ? 'height' : 'width';
  for (const gap of [0, 3]) {
    for (const border of ['0', '2px', '2px 5px 5px 2px']) {
      for (const start of ['auto', '1']) {
        for (const tracks of ['30px 42px', 'min-content max-content', '1fr 2fr']) {
          const label = ['inherited', axis, gap, border, start, tracks].join('/');
          cases.push([label, `<!doctype html><style>
            body {margin:0}
            main, aside {display:grid-lanes; fit-tolerance:0; gap:${gap}px}
            main {grid-template-${axis}s:${tracks}; width:max-content; background:#ccc}
            aside {grid-template-${axis}s:subgrid; grid-${axis}:1/-1; border:solid; border-width:${border}; background:orange}
            i {${size}:10px; ${cross}:10px; background:blue}
            i:first-child {${size}:24px; ${cross}:26px; grid-${axis}:${start}; background:purple}
            i:last-child {background:green}
          </style><main><aside><i></i><i></i><i></i></aside></main>`]);
        }
      }
    }
  }
}

// A Grid Lanes container exposes resolved tracks on one axis only.
// Compare empty and populated grids, including two competing templates.
for (const axis of ['column', 'row']) {
  const opposite = axis === 'column' ? 'row' : 'column';
  for (const display of ['grid-lanes', 'inline-grid-lanes', 'grid']) {
    for (const body of ['', '<i></i><i></i>']) {
      for (const dir of ['', axis, opposite]) {
        for (const template of ['', '22px 33px']) {
          const label = [axis, display, body.length, dir, template].join('/');
          cases.push([label, `<!doctype html><style>
            body {margin:0}
            main {
              display:${display}; grid-lanes-direction:${dir};
              grid-template-${axis}s:40px 50px; grid-template-${opposite}s:${template};
              width:120px; height:120px
            }
            i {width:15px; height:15px; background:orange}
          </style><main data-tracks="grid-template-${opposite}s">${body}</main>`]);
        }
      }
    }
  }
}

// Empty row lanes expose the same repeated tracks as populated lanes.
// Their intrinsic height can be smaller, even after the parent resizes.
for (const display of ['grid-lanes', 'inline-grid-lanes', 'grid']) {
  for (const minimum of ['60%', '60px', '90%', '125px']) {
    for (const initial of [0, 100]) {
      for (const content of ['', '<i></i>']) {
        const label = ['repeat', display, minimum, initial, content.length].join('/');
        cases.push([label, `<!doctype html><style>
          body {margin:0}
          div {height:${initial}px}
          main {
            display:${display}; width:100px; min-height:${minimum};
            grid-template-rows:repeat(auto-fill,50px); background:lime
          }
          i {height:5px; width:10px}
        </style><div><main data-resize data-tracks="grid-template-rows">${content}</main></div>`]);
      }
    }
  }
}

// A vertical item's baseline offset contributes to its automatic
// minimum. A fixed track cap can shrink its content, but not its edges.
for (const mode of ['vertical-lr', 'vertical-rl']) {
  for (const minimum of ['auto', '0px', '10px', '25px', '36px', '50px']) {
    for (const limit of ['0px', '60px', '75px', '88px', '100px', '150px', 'auto']) {
      cases.push([[mode, minimum, limit].join('/'), `<!doctype html><style>
        body {margin:0 40px}
        main {display:grid-lanes; position:relative; font-size:0; width:0; height:0;
              justify-items:baseline; grid-template-columns:minmax(auto, ${limit})}
        i {writing-mode:${mode}; min-width:${minimum}; padding-left:25px; background:orange}
        i+i {padding:0 25px 0 0; background:green}
        i::before {content:''; display:inline-block; width:25px; height:50px; vertical-align:top}
        i+i::before {vertical-align:bottom}
        aside {position:absolute; inset:0; grid-column:1 / 2}
      </style><main><i></i><i></i><aside></aside></main>`]);
    }
  }
}

// The spanning item can start in several rows when the grid is
// sized. Only its final neighbours should move to share its baseline.
for (const align of ['baseline', 'last baseline']) {
  for (const middle of ['30px', 'auto', '10px', '65px']) {
    for (const pad of [0, 12, 25]) {
      for (const span of [1, 2, 3]) {
        const row = align === 'baseline' ? 3 : 1;
        cases.push([[align, middle, pad, span].join('/'), `<!doctype html><style>
          body {margin:0; font-size:0}
          main {display:grid-lanes; grid-template-rows:minmax(0px, auto) ${middle} minmax(0px, auto);
                fit-tolerance:0; align-items:${align}; width:160px; background:orange}
          i {width:24px; background:coral}
          i::before {content:''; display:inline-block; height:20px; width:12px; background:blue}
          .medium::before {height:30px}
          .large {padding-${row === 3 ? 'top' : 'bottom'}:${pad}px; grid-row:span ${span}; background:gold}
          .large::before {height:40px}
          .small {grid-row:${row}; padding-bottom:5px; background:green}
          aside {width:6px; height:100%; align-self:normal; background:black}
        </style><main><i></i><i></i><i class="medium"></i><i class="large"></i><i class="small"></i>
          <aside style="grid-row:1"></aside><aside style="grid-row:3"></aside></main>`]);
      }
    }
  }
}

const geometry = `Array.from(document.querySelectorAll('main,i,aside'), el => {
  if (el.hasAttribute('data-resize')) {
    void el.offsetHeight;
    el.parentElement.style.height = '100px';
  }
  const r = el.getBoundingClientRect();
  const box = [r.x, r.y, r.width, r.height];
  if (el.hasAttribute('data-scroll')) {
    const style = getComputedStyle(el);
    box.push(style.overflowX, style.overflowY);
    box.push(el.scrollWidth, el.scrollHeight);
    for (const delta of [-200, 200, 0]) {
      el.scrollLeft = el.scrollTop = delta;
      box.push(el.scrollLeft, el.scrollTop);
    }
  }
  const prop = el.getAttribute('data-tracks');
  if (prop) box.push(getComputedStyle(el).getPropertyValue(prop));
  return box;
})`;
const failures = [];
let pixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:180, height:180}, geometry, process.env.RUNTIME, {experimental:true})) {
  const diff = pixelDiff(actual, expected, 180);
  pixels += diff.differentPixels;
  try {
    assert.deepEqual(got, want, label);
    assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
  } catch (error) { failures.push(error); }
}
console.log(`${cases.length - failures.length}/${cases.length} lane layouts match experimental Chromium, ${pixels} pixels differ`);
if (failures.length) throw new AggregateError(failures, 'Grid Lanes layouts differ from Chromium');
