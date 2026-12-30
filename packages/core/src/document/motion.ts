import type { Color, Ease } from './types.ts'

/** Enter-view plays once; scroll seeks reversibly; pointer-x is horizontal progress within the owner, clamped to [0, 1]. */
export type MotionTrigger =
  | 'load'
  | 'enter-view'
  | 'hover'
  | 'press'
  | 'scroll'
  | 'pointer-x'
  | { state: string; is: string }

/** An id names a descendant in the same authored tree and repeat template. */
export type MotionTarget =
  | 'self'
  | 'children'
  | 'lines'
  | 'words'
  | 'letters'
  | 'path'
  /** With `part`: the path of that shape, or the blocks in that block, one after the other with `staggerMs`. */
  | { id: string; part?: 'path' | 'children' }

export type Frame = {
  opacity?: number
  xPx?: number
  yPx?: number
  xPercent?: number
  /** Percent of the target's own height. */
  yPercent?: number
  scale?: number
  scaleX?: number
  scaleY?: number
  rotateDeg?: number
  draw?: number
  /** A blur in px, 0 to 100, animated as `filter: blur()`. The filter stays after the motion ends, so a target with a filter of its own (style, flip blur, shape shadow, blur or grain) is refused. */
  blur?: number
  /** How much of a side is hidden, in percent. One that ends open leaves no clip, so a shadow or a focus ring shows again. */
  clipTop?: number
  clipRight?: number
  clipBottom?: number
  clipLeft?: number
  /** The text colour and the fill, as `style` takes them. */
  color?: Color
  bg?: Color
  /** How far along the step's `path` the middle of the target is, 0 to 1. */
  along?: number
}

/** The words of `style.transition`, two of motion's own, or a curve `[x1, y1, x2, y2]` (x 0 to 1, y -2 to 3). */
export type MotionEase =
  Ease | 'ease-out' | 'expo-out' | [number, number, number, number]

export type Step = {
  target: MotionTarget
  from: Frame
  to: Frame
  durationMs: number
  /** Measured from the end of every step before it, stagger included, or with `with` from the start of the preceding step. */
  delayMs?: number
  /** Start together with the preceding step instead of after it. The next step without it starts when all of them have ended. */
  with?: 'previous'
  staggerMs?: number
  ease?: MotionEase
  mask?: boolean
  /** The id of a path shape inside the block that holds the motion: the line that `along` follows. */
  path?: string
}

export type Program =
  | { steps: Step[]; host?: true }
  | { effect: string; settings?: Record<string, number> }

export type StepMotion = Program & {
  trigger: MotionTrigger
  pinPx?: number
  /** `scroll` without `pinPx`: where on the block's way through the window the steps start and end. 0 (the default start) is the block's top at the window's bottom edge, 50 its middle in the window's middle, 100 (the default end) its bottom at the window's top edge. */
  startPercent?: number
  endPercent?: number
  scrollFallback?: 'timeline'
  /** After the last step ends, the steps run again from the start. `load` and `enter-view` only; it always runs on the timeline host. */
  repeat?: 'loop'
  /** Keep `xPx` and `xPercent` as written on a right-to-left page, where they are turned around. */
  physical?: true
}

export type GpuMotion = {
  trigger: 'enter-view'
  gpu: string
  settings?: Record<string, number | string>
  /** One local asset id, never a URL. */
  poster?: string
}

export type Motion = StepMotion | GpuMotion

/** The parts a text is split into. Here, not in `motionSteps.ts`: `kinds.ts` reads `tree.ts`, which reads this, and that file reads `kinds.ts`. */
export const split = ['lines', 'words', 'letters'] as const
