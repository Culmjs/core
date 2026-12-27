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
  | { id: string; part?: 'path' }

export type Frame = {
  opacity?: number
  xPx?: number
  yPx?: number
  xPercent?: number
  scale?: number
  scaleX?: number
  rotateDeg?: number
  draw?: number
  /** A blur in px, 0 to 100, animated as `filter: blur()`. The filter stays after the motion ends, so a target with a filter of its own (style, flip blur, shape shadow, blur or grain) is refused. */
  blur?: number
}

export type Step = {
  target: MotionTarget
  from: Frame
  to: Frame
  durationMs: number
  /** Measured from the end of the preceding step, including its stagger. */
  delayMs?: number
  staggerMs?: number
  ease?: 'linear' | 'ease-out' | 'expo-out'
  mask?: boolean
}

export type Program =
  | { steps: Step[]; host?: true }
  | { effect: string; settings?: Record<string, number> }

export type StepMotion = Program & {
  trigger: MotionTrigger
  pinPx?: number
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
