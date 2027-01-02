// Every element or descendant rule sits inside :where(), so it weighs nothing and any compiled class wins.
const SCHEME_D =
  '--s-brand:var(--s-brand-d);--s-ink:var(--s-ink-d);--s-bg:var(--s-bg-d)'

/** The look's label face, case and tracking; the fallbacks equal what a button inherits. */
const LABEL_TYPE =
  'font-family:var(--s-label,inherit);text-transform:var(--s-label-case,none);letter-spacing:var(--s-label-track,normal)'

/** A group of base rules that a page writes only when its markup uses them. */
export const BASE_GROUPS = [
  'pattern',
  'embed',
  'layer',
  'placeholder',
  'marker',
  'form',
  'skip',
  'calendar',
  'handles',
  'file',
  'help',
  'code',
  'label',
  'table',
  'quote',
  'picture',
  'two',
  'link',
  'read',
] as const
export type BaseGroup = (typeof BASE_GROUPS)[number]

/** The rules in the order they are written, each tagged with its group, or with none when every page writes it. */
/** The skip link's rule: written only on a page that has the link, and not counted against the page's `css` limit. */
export const SKIP_CSS =
  ':where(.s-skip){position:absolute;inset-inline-start:8px;top:8px;z-index:50;padding:8px 12px;background:var(--s-bg);color:var(--s-ink);transform:translateY(-200%)}:where(.s-skip):focus{transform:none}'

/** What `print` in site.json writes: the page's own part of a printed page. Not counted against the page's `css` limit. */
export const PRINT_CSS =
  '@media print{body{min-height:0}.s-site{-webkit-print-color-adjust:exact;print-color-adjust:exact;min-height:0}.s-site>:is(.s-header,.s-footer){position:static!important;height:auto!important}:is(.s-skip,.s-consent,dialog,:popover-open,[role=tablist]){display:none!important}[data-tab]::before{content:attr(data-tab);display:block;width:100%;flex-shrink:0;font-weight:700;break-after:avoid}.s-site,.s-site *,.s-site ::before,.s-site ::after{animation:none!important;transition:none!important}.s-site details::details-content{content-visibility:visible!important;height:auto!important}.s-site pre{white-space:pre-wrap!important;overflow:visible!important}.s-site :is(h1,h2,h3,h4,h5,h6){break-after:avoid}.s-site :is(img,svg,figure,tr){break-inside:avoid}}'
/** A printed page is white, whatever scheme the visitor pressed, where the site has a light scheme whose words read on white (`printsWhite`); any other keeps its own ground. */
export const PRINT_LIGHT_CSS =
  '@media print{:root{color-scheme:light!important}.s-site,.s-site>.s-header{background:none}:where(.s-site) :where(main){background:none}}'

/** What a rule that every page writes dresses. A surface writes it only when it draws that, and one of `page` never. */
export type BasePart =
  | 'page'
  | 'link'
  | 'heading'
  | 'text'
  | 'media'
  | 'nav'
  | 'current'
  | 'hidden-text'
  | 'button'
  | 'input'

const RULES: readonly (readonly [
  rule: string,
  group?: BaseGroup,
  part?: BasePart,
])[] = [
  [':where(*,*::before,*::after){box-sizing:border-box}'],
  [':where(html,body){margin:0}', undefined, 'page'],
  [':where(body){min-height:100vh;min-height:100dvh}', undefined, 'page'],
  [
    '.s-site{--s-brand:var(--s-brand-l);--s-ink:var(--s-ink-l);--s-bg:var(--s-bg-l)}',
  ],
  [`.s-site.s-scheme-dark{color-scheme:dark;${SCHEME_D}}`],
  [
    `@media (prefers-color-scheme: dark){.s-site.s-scheme-auto{color-scheme:dark;${SCHEME_D}}}`,
  ],
  [
    '.s-site{--s-muted:color-mix(in srgb,var(--s-ink) var(--s-muted-ink,66%),var(--s-bg));--s-line:color-mix(in srgb,var(--s-ink) 14%,var(--s-bg));background:var(--s-bg);color:var(--s-ink);font:calc(15px*var(--s-scale,1))/1.6 var(--s-body);min-height:100vh;min-height:100dvh;position:relative;overflow-x:clip;display:flex;flex-direction:column}',
  ],
  // The header stays at the top while the page scrolls (not on a short window, where it would eat the page) and the footer sits at the foot of the window when the page is short.
  [':where(.s-site)>:where(main){flex:1 0 auto}', undefined, 'page'],
  [
    '.s-site>.s-header{position:sticky;top:0;z-index:40;background:var(--s-bg)}',
    undefined,
    'page',
  ],
  [
    '@media (max-height:520px){.s-site>.s-header{position:static}}',
    undefined,
    'page',
  ],
  // main repeats the page background so the crawl's measuring code, which reads main, body and html, sees it.
  [':where(.s-site) :where(main){background:var(--s-bg)}', undefined, 'page'],
  [':where(.s-site) :where(a){color:var(--s-brand)}', undefined, 'link'],
  [
    ':where(.s-site) :where(h1,h2,h3,h4,h5,h6){font-family:var(--s-head);margin:0}',
    undefined,
    'heading',
  ],
  [':where(.s-site) :where(p,figure){margin:0}', undefined, 'text'],
  [':where(.s-site) :where(blockquote){margin:0}', 'quote'],
  // the browser centres both; they follow the table, as the cells under them do
  [':where(.s-site) :where(th,caption){text-align:inherit}', 'table'],
  [
    ':where(.s-site) :where(img,video,iframe){max-width:100%}',
    undefined,
    'media',
  ],
  // A size read from the file holds a picture's place: its height still follows its width, and a column still stretches it.
  [
    ':where(.s-pic,.s-pic-w){height:auto}:where(.s-pic-w){width:auto}',
    'picture',
  ],
  // A chart with a phone view: both drawings are in one svg, which takes the shape of the one that shows. 600 px is the phone layer's.
  [
    ':where(.s-two){--s-ar:var(--s-ar-w)}:where(.s-two>svg:last-of-type){display:none}@media (max-width:600px){:where(.s-two){--s-ar:var(--s-ar-p)}:where(.s-two>svg:first-of-type){display:none}:where(.s-two>svg:last-of-type){display:inline}}',
    'two',
  ],
  [
    ':where(.s-site) :where(p,h1,h2,h3,h4,h5,h6,span,a,li,td,th){overflow-wrap:anywhere}',
    undefined,
    'text',
  ],
  // Header and menu links are plain (the browser underline is for running text); only the open page is marked.
  [
    ':where(.s-site) :where(header a,nav a){text-decoration:none}',
    undefined,
    'nav',
  ],
  // The links of running text on a page that has a `links` style. A header and a `nav` keep theirs plain, as above, unless a block in them says.
  [
    ':where(.s-site) :where(header,nav){--s-lu:none;--s-lv:none}:where(.s-a){color:var(--s-lc,var(--s-brand));text-decoration-line:var(--s-lu,underline)}:where(.s-a:hover,.s-a:focus-visible){color:var(--s-lh,var(--s-lc,var(--s-brand)));text-decoration-line:var(--s-lv,var(--s-lu,underline))}',
    'link',
  ],
  [
    ':where(.s-site) :where([aria-current=page]){text-decoration:underline;text-underline-offset:4px}',
    undefined,
    'current',
  ],
  [
    ':where(.s-site) :where([aria-current=location]){text-decoration:underline;text-underline-offset:4px}',
    'read',
  ],
  [
    ':where(.s-pattern){position:absolute;inset:0;pointer-events:none}',
    'pattern',
  ],
  [
    ':where([data-s-pattern=glow])::after{content:"";position:absolute;inset:0;background:radial-gradient(220px circle at var(--mx,-999px) var(--my,-999px),color-mix(in srgb,var(--s-brand) 22%,transparent),transparent 70%)}',
    'pattern',
  ],
  [
    ':where([data-s-pattern=cells])::after{content:"";position:absolute;inset:0;background:radial-gradient(90px circle at var(--mx,-999px) var(--my,-999px),color-mix(in srgb,var(--s-brand) 35%,transparent),transparent 100%);mask:linear-gradient(#000 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,#000 1px,transparent 1px) 0 0/24px 24px}',
    'pattern',
  ],
  [
    '@media (prefers-reduced-motion: reduce),(pointer: coarse){:where([data-s-pattern])::after{display:none}}',
    'pattern',
  ],
  [
    ':where(.s-embed-go){position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:#111 center/cover no-repeat;color:#fff;text-decoration:none;font:600 14px/1.2 system-ui,sans-serif}',
    'embed',
  ],
  [
    ':where(.s-embed-go) :where(img){position:absolute;inset:0;width:100%;height:100%;object-fit:cover}',
    'embed',
  ],
  [
    ':where(.s-embed-go) :where(span){position:relative;padding:8px 14px;border-radius:999px;background:rgb(0 0 0/.65)}',
    'embed',
  ],
  // A form embed's link without a host: the page's own ink, not a dark box.
  [':where(.s-embed-form){background:var(--s-ink);color:var(--s-bg)}', 'embed'],
  // The label sits on the link's own colours, not the dark pill: ink and bg are a pair on every look.
  [':where(.s-embed-form) :where(span){background:none}', 'embed'],
  [
    ':where(.s-embed) :where(iframe){position:absolute;inset:0;width:100%;height:100%;border:0}',
    'embed',
  ],
  // A compiled class sets display on a layer, so a closed one is hidden with !important (a weighted selector would break the :where rule).
  ['dialog:not([open]){display:none!important}', 'layer'],
  // Separate from the dialog rule: a browser without :popover-open drops this one, not both.
  ['[popover]:not(:popover-open){display:none!important}', 'layer'],
  // The browser frames popovers and dialogs (border, padding); the widget's own style draws any frame.
  [
    ':where(.s-site) :where([popover],dialog){color:var(--s-ink);background:var(--s-bg);border:0;padding:0}',
    'layer',
  ],
  [
    ':where(.s-placeholder){min-height:80px;display:grid;place-items:center;border:1px dashed var(--s-line);border-radius:var(--s-radius);color:var(--s-muted);font-size:13px}',
    'placeholder',
  ],
  [
    ':where(.s-vh){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}',
    undefined,
    'hidden-text',
  ],
  [
    ':where(.s-site) :where(button){border:0;background:none;padding:0;font:inherit;color:inherit;cursor:pointer}',
    undefined,
    'button',
  ],
  // Label tokens: the fallbacks equal what the button inherited before.
  [`:where(.s-site) :where(button){${LABEL_TYPE}}`, undefined, 'button'],
  // a linked button is an `a`
  [`:where(.s-site) :where(.s-lb){${LABEL_TYPE}}`, 'label'],
  [
    ':where(.s-site) :where(input,select,textarea){font:inherit}',
    undefined,
    'input',
  ],
  // A form's own button reads as a button: a line round it, room inside and a faint fill, all from the text colour so any look keeps its own.
  [
    ':where(.s-site) :where(form button[type=submit]){display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:.6em 1.2em;border:1px solid currentColor;border-radius:var(--s-radius,6px);background:color-mix(in srgb,currentColor 8%,transparent);font-weight:600}',
    'form',
  ],
  // the three lists of a date in another calendar: their own class may be as wide as the block
  [
    ':where(.s-cal){display:flex;flex-wrap:wrap;gap:8px}.s-cal>select{width:auto;flex:1 1 auto;min-width:0}',
    'calendar',
  ],
  // a range with several handles: one slider over the other, where only the first draws the line and only the handles take the pointer
  [
    `.s-many{display:grid;align-items:center}.s-many>input{grid-area:1/1;pointer-events:none}.s-many>input+input{background:none!important;border-color:transparent!important;box-shadow:none!important}${[
      '-webkit-slider-thumb',
      '-moz-range-thumb',
    ]
      .map(
        t =>
          `.s-many>input::${t}{pointer-events:auto}.s-many>input:focus-visible::${t}{outline:2px solid;outline-offset:2px}`,
      )
      .join(
        '',
      )}@media (forced-colors:active){.s-many>input:first-child{border:1px solid}}`,
    'handles',
  ],
  // a file field: the browser's button reads as words of the field. Drawn as an icon the whole control is the button, and its own words are out of sight
  [
    'input[type=file]::file-selector-button{margin:0;margin-inline-end:.75em;padding:0;border:0;background:none;color:inherit;font:inherit;font-weight:500}.s-file>input{overflow:hidden;padding:0;color:transparent}.s-file>input:enabled{cursor:pointer}.s-file>input::file-selector-button{width:100%;opacity:0}.s-file>input+svg{inset:0;margin:auto}',
    'file',
  ],
  // the words under a control: help in the text's own colour, an error in a red mixed with it, so it reads on a light or a dark page
  [
    ':where(.s-hint,.s-error){font-size:.875em;font-weight:400}:where(.s-error){color:color-mix(in srgb,#d92d20 70%,var(--s-ink))}:where(.s-words){display:flex;flex-direction:column;gap:2px;min-width:0}:where(.s-to){scroll-margin-top:3em}',
    'help',
  ],
  // code among words; in a link the mark is on the link, and the element inside takes its type
  [
    ':where(.s-code){font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em;direction:ltr;unicode-bidi:isolate;padding:.1em .3em;border-radius:4px;background:color-mix(in srgb,currentColor 8%,transparent);-webkit-box-decoration-break:clone;box-decoration-break:clone}:where(.s-code code){font:inherit}',
    'code',
  ],
  [
    ':where(.s-site) :where(button):focus-visible{outline:2px solid var(--s-brand);outline-offset:2px}',
    undefined,
    'button',
  ],
  // Details markers: fixed glyph, no author text in CSS.
  ['.s-mk-none>summary,.s-mk-end>summary{list-style:none}', 'marker'],
  [
    '.s-mk-none>summary::-webkit-details-marker,.s-mk-end>summary::-webkit-details-marker{display:none}',
    'marker',
  ],
  [
    '.s-mk-end>summary{display:flex;justify-content:space-between;align-items:center;gap:.5em}',
    'marker',
  ],
  // A small brand-coloured plus that turns to a minus while open: no box, so it reads on a light or a dark page.
  [
    '.s-mk-end>summary::after{content:"+";flex:none;color:var(--s-brand);font-weight:700;font-size:1.25em;line-height:1}',
    'marker',
  ],
  ['.s-mk-end[open]>summary::after{content:"\\2212"}', 'marker'],
  [
    ':where(.s-trap){position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}',
    'form',
  ],
  [
    ':where(.s-sent){margin:0;padding:12px 16px;text-align:center;background:#e8f5e9;color:#14532d;font:500 14px/1.4 system-ui,sans-serif}',
    undefined,
    'page',
  ],
  // Off the top of the page until it has focus; above the header (z-index 40), whose own background would hide it.
  [SKIP_CSS, 'skip'],
]

/** The base rules for a page whose markup uses the groups in `used`: the rules of no group, and those of each group used. */
export const baseCss = (used: ReadonlySet<BaseGroup>): string =>
  RULES.filter(([, group]) => !group || used.has(group))
    .map(([rule]) => rule)
    .join('')

/** The base rules of a surface: those of `baseCss` for what it draws (`parts`), with none of a page's height. */
export const surfaceBaseCss = (
  used: ReadonlySet<BaseGroup>,
  parts: ReadonlySet<BasePart>,
): string =>
  RULES.filter(
    ([, group, part]) =>
      (!group || used.has(group)) && (!part || parts.has(part)),
  )
    .map(([rule]) =>
      rule.replace('min-height:100vh;min-height:100dvh', 'min-height:0'),
    )
    .join('')

/** Every rule: the base rules of a page that uses every group. */
export const BASE_CSS = baseCss(new Set(BASE_GROUPS))
