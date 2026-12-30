/** The existing appearAfter animation. Motion preserves it as a separate list entry. */
export const APPEAR_SUPPORT = '(animation-timeline:scroll())'
export const appearRange = (vh: number) => `${vh}vh ${vh + 12}vh`
export const appearFrames = (name: string, moves = 'opacity') =>
  `@keyframes ${name}{from{${moves}:0;visibility:hidden}to{${moves}:1;visibility:visible}}`
/** A block that a motion fades too: each moves its own part. The product stands outside the frames, since WebKit reads a variable inside a frame at rest; `important`, since an animation of the motion sets `opacity` itself; `isolation`, since no animation of `opacity` keeps the block a layer of its own any more. */
export const APPEAR_PART = '--cm-in'
export const appearProduct = `opacity:calc(var(${APPEAR_PART})*var(--cm-alpha))!important;isolation:isolate`
export const appearTrack = (name = 's-appear') => `${name} linear both`
