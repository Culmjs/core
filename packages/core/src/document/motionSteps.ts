import type { Frame, MotionTarget, Step, StepMotion } from './motion.ts'
import { ID_RE } from './kinds.ts'
import { choices, fieldsOf, isInt, isNum, isObj, oneOf } from './rules.ts'

export type Say = (message: string, path: string) => void
const stepKeys = fieldsOf<Step>({
  target: true,
  from: true,
  to: true,
  durationMs: true,
  delayMs: true,
  with: true,
  staggerMs: true,
  ease: true,
  mask: true,
  path: true,
})
const targetKeys = fieldsOf<Exclude<MotionTarget, string>>({
  id: true,
  part: true,
})
const bounds = {
  opacity: [0, 1],
  xPx: [-2000, 2000],
  yPx: [-2000, 2000],
  xPercent: [-200, 200],
  yPercent: [-200, 200],
  scale: [0, 8],
  scaleX: [0, 8],
  scaleY: [0, 8],
  rotateDeg: [-360, 360],
  draw: [0, 1],
  blur: [0, 100],
  clipTop: [0, 100],
  clipRight: [0, 100],
  clipBottom: [0, 100],
  clipLeft: [0, 100],
  along: [0, 1],
} satisfies Record<Exclude<keyof Frame, 'color' | 'bg'>, [number, number]>
const frameKeys = [...Object.keys(bounds), 'color', 'bg']
const eases = [
  'linear',
  'ease-out',
  'expo-out',
  'smooth',
  'out',
  'in-out',
  'spring',
  'sine',
  'ease',
]
export const split = ['lines', 'words', 'letters'] as const

export function checkKeys(
  o: Record<string, unknown>,
  keys: ReadonlySet<string>,
  path: string,
  say: Say,
) {
  for (const k of Object.keys(o))
    if (!keys.has(k))
      say(
        `This motion field is not supported. It takes ${choices(keys)}.`,
        `${path}.${k.slice(0, 40)}`,
      )
}

function checkFrame(v: unknown, path: string, say: Say) {
  if (!isObj(v) || !Object.keys(v).length)
    return say(
      `A frame needs at least one motion property: ${choices(frameKeys)}.`,
      path,
    )
  for (const [k, n] of Object.entries(v)) {
    const at = `${path}.${k.slice(0, 40)}`
    if (k === 'color' || k === 'bg') {
      // which colours there are, the site's styles say (validate/motion.ts)
      if (typeof n !== 'string' && !isObj(n))
        say(`This value must be a colour, as style.${k} takes it.`, at)
    } else if (!Object.hasOwn(bounds, k))
      say(
        `This is not a motion property. A frame takes ${choices(frameKeys)}.`,
        at,
      )
    else {
      const [lo, hi] = bounds[k as keyof typeof bounds]
      if (!isNum(n, lo, hi))
        say(`This value must be a finite number from ${lo} to ${hi}.`, at)
    }
  }
  if (
    ('xPx' in v && 'xPercent' in v) ||
    ('yPx' in v && 'yPercent' in v) ||
    ('scale' in v && ('scaleX' in v || 'scaleY' in v))
  )
    say(
      'Use one of xPx and xPercent, one of yPx and yPercent, and scale without scaleX and scaleY.',
      path,
    )
}

const isCurve = (v: unknown) =>
  Array.isArray(v) &&
  v.length === 4 &&
  v.every((n, i) => (i % 2 ? isNum(n, -2, 3) : isNum(n, 0, 1)))

function isTarget(v: unknown): v is MotionTarget {
  if (!isObj(v)) return oneOf(v, ['self', 'children', 'path', ...split])
  if (
    !Object.keys(v).every(k => targetKeys.has(k)) ||
    typeof v.id !== 'string' ||
    (Object.hasOwn(v, 'part') && !oneOf(v.part, ['path', 'children']))
  )
    return false
  return isId(v.id)
}
const isId = (id: string) => {
  const parts = id.split('.')
  return id.length <= 41 && parts.length <= 2 && parts.every(x => ID_RE.test(x))
}

/** The same data grammar for authored steps, registration probes and actual factory results. */
export function checkSteps(steps: unknown, say: Say) {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 64)
    return say('A motion sequence needs 1 to 64 steps.', 'motion.steps')
  for (const [i, s] of steps.entries()) {
    const path = `motion.steps.${i}`
    if (!isObj(s)) {
      say('A step must be an object.', path)
      continue
    }
    checkKeys(s, stepKeys, path, say)
    checkFrame(s.from, `${path}.from`, say)
    checkFrame(s.to, `${path}.to`, say)
    const { from, to } = s
    if (isObj(from) && isObj(to)) {
      const keys = Object.keys(from)
      if (
        keys.length !== Object.keys(to).length ||
        keys.some(k => !Object.hasOwn(to, k))
      )
        say('Both frames must have the same motion properties.', `${path}.to`)
    }
    for (const [k, lo, hi] of [
      ['durationMs', 1, 10000],
      ['delayMs', 0, 10000],
      ['staggerMs', 0, 1000],
    ] as const)
      if ((k === 'durationMs' || s[k] !== undefined) && !isInt(s[k], lo, hi))
        say(
          `Use a whole number from ${lo} to ${hi} milliseconds.`,
          `${path}.${k}`,
        )
    if (s.with !== undefined && (s.with !== 'previous' || !i))
      say('with takes "previous", on any step but the first.', `${path}.with`)
    if (s.ease !== undefined && !oneOf(s.ease, eases) && !isCurve(s.ease))
      say(
        `Use ${choices(eases)}, or a curve of four numbers [x1, y1, x2, y2]: x from 0 to 1, y from -2 to 3.`,
        `${path}.ease`,
      )
    if (
      s.mask !== undefined &&
      (typeof s.mask !== 'boolean' || !oneOf(s.target, split))
    )
      say('Mask is a switch for split text only.', `${path}.mask`)
    const goes = isObj(from) && 'along' in from
    if (goes && (typeof s.path !== 'string' || !isId(s.path)))
      say(
        'along needs path, the id of a path shape in this block.',
        `${path}.path`,
      )
    else if (!goes && s.path !== undefined)
      say(
        'path is the line that along follows: name along in from and to, or leave path out.',
        `${path}.path`,
      )
    if (!isTarget(s.target))
      say('This motion target is not valid.', `${path}.target`)
    else if (
      isObj(from) &&
      'draw' in from &&
      s.target !== 'path' &&
      !(typeof s.target === 'object' && s.target.part === 'path')
    )
      say('Drawing a stroke needs an explicit path target.', `${path}.target`)
    else if (
      isObj(from) &&
      ('color' in from || 'bg' in from) &&
      (s.target === 'path' ||
        (typeof s.target === 'object' && s.target.part === 'path'))
    )
      say(
        'A line has no text colour and no fill to change: color and bg are for a block.',
        `${path}.target`,
      )
    else if (
      goes &&
      (oneOf(s.target, ['path', ...split]) ||
        (typeof s.target === 'object' && s.target.part === 'path'))
    )
      say(
        'along moves a whole block: not a line, and not the parts of a text.',
        `${path}.target`,
      )
  }
}

/** Inherent capabilities, independent of the trigger the author attaches. */
export function stepsTier(steps: Step[]): 1 | 2 {
  const first = steps[0].target
  return steps.some(
    ({ target: t, staggerMs, with: w, path }) =>
      !!staggerMs ||
      !!path ||
      !!w ||
      (typeof t === 'object'
        ? !!t.part || typeof first !== 'object' || first.id !== t.id
        : (t !== 'self' && t !== 'children') || first !== t),
  )
    ? 2
    : 1
}

/** A motion's tier: 2 runs on the motion script (a tier 2 effect, `host`, a pin, the scroll fallback, a loop, an enter-view or pointer trigger, or steps CSS cannot play), 1 is CSS alone. */
export function motionTier(
  m: StepMotion,
  effectTier: number | undefined,
  steps: Step[],
): 1 | 2 {
  return effectTier === 2 ||
    ('host' in m && m.host === true) ||
    m.pinPx !== undefined ||
    m.scrollFallback ||
    m.repeat ||
    m.trigger === 'enter-view' ||
    m.trigger === 'pointer-x'
    ? 2
    : stepsTier(steps)
}

/** What a linked block is refused with when a block inside it has a hover motion of tier 2: the link takes the keyboard, and the motion script plays from its own owner's focus. */
export const hoverOnScript = (id: string) =>
  `Its link cannot hold a hovered motion that runs on the motion script ("${id}"): the link takes the keyboard and that script cannot play from it. Remove the link from the block, or give "${id}" a motion that needs no script: no host, no tier 2 effect, no stagger, and one target for every step.`
