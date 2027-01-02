import type {
  Decl,
  Frame,
  Look,
  Motion,
  Node,
  Problem,
  Run,
  SiteStyles,
  Step,
  StepMotion,
} from '../document/index.ts'
import { find, orderedChildren, stepMotions, walk } from '../document/tree.ts'
import { LINKABLE, containerDir, isOff } from '../document/kinds.ts'
import { hoverOnScript, motionTier } from '../document/motionSteps.ts'
import { scrollScene } from './scrollScene.ts'
import { sharing } from './shareRules.ts'
import { StateConditions, StateAnalysisLimit } from './stateConditions.ts'
import { resolveEffect } from '../registry/effect.ts'
import { presetStep } from '../validate/motionTargets.ts'
import type { Registry } from '../registry/index.ts'
import type { HtmlNode } from './html.ts'
import type { Scene } from '../scripts/motionHost.ts'
import { textRules } from '../scripts/motionText.ts'
import {
  clipFrames,
  clipOf,
  easing,
  keep,
  prepareTracks,
  scaleOf,
  type BoundStep,
} from './motionTracks.ts'
import { colorCss } from '../style/decl.ts'
import { directPath } from './elementsShape.ts'
import {
  hasOwnBox,
  heldAside,
  isRow,
  neg,
  pick,
  withTextStyle,
} from './stylesRules.ts'
import { prepareCompound, drawTracks, subpaths } from './pathStrokes.ts'
import { pinGeometry } from './pinGeometry.ts'
import { visualChild } from '../layout/display.ts'
import { shownAtLayout } from '../document/visibility.ts'
import { effectivePlacement, floating } from '../layout/placement.ts'
import { textOf } from '../style/scripts.ts'
import { NOT_PRINTED, hasFill } from './printInk.ts'
import {
  APPEAR_SUPPORT,
  APPEAR_PART,
  appearFrames,
  appearProduct,
  appearRange,
  appearTrack,
} from './appear.ts'

type Lowered = { tier: 1 | 2; steps: Step[] }

/** A validated program. The private render projection already has the exact checked
 * steps, including copy-local target IDs, even when it came from a named preset. */
export function lowerMotion(
  m: StepMotion,
  registry: Registry,
  owner?: Node,
  ns?: string,
): Lowered {
  const def = 'effect' in m ? registry.effect(m.effect) : undefined
  const rawSteps =
    'steps' in m
      ? m.steps
      : resolveEffect(def, m.settings, (msg, path) => {
          throw new Error(`${path}: ${msg}`)
        })!
  const steps =
    'effect' in m && owner
      ? rawSteps.map(step => presetStep(owner, step, ns))
      : rawSteps
  return { tier: motionTier(m, def?.tier, steps), steps }
}

/** Animate individual transform properties, so the author's (possibly responsive)
 * transform continues to apply. Preserve the other axis across steps. */
function frame(f: Frame, last: Frame, axes: boolean, alpha: boolean): string {
  const css: string[] = []
  if (f.opacity !== undefined) {
    css.push(`opacity:${f.opacity}`)
    // The scroll reveal reads this endpoint; other targets keep ordinary opacity.
    if (alpha) css.push(`--cm-alpha:${f.opacity}`)
  }
  if (axes) {
    // Independent animations cannot replace the same translate pair. Animate
    // typed, non-inheriting axes instead and assemble translate on activation.
    if (f.xPercent !== undefined) css.push(`--cm-x:${f.xPercent}%`)
    if (f.xPx !== undefined) css.push(`--cm-x:${f.xPx}px`)
    if (f.yPx !== undefined) css.push(`--cm-y:${f.yPx}px`)
    if (f.yPercent !== undefined) css.push(`--cm-y:${f.yPercent}%`)
  } else if (
    f.xPercent !== undefined ||
    f.xPx !== undefined ||
    f.yPx !== undefined ||
    f.yPercent !== undefined
  ) {
    if (f.xPx !== undefined) delete last.xPercent
    if (f.xPercent !== undefined) delete last.xPx
    if (f.yPx !== undefined) delete last.yPercent
    if (f.yPercent !== undefined) delete last.yPx
    Object.assign(last, f)
    css.push(
      `translate:${last.xPercent !== undefined ? `${last.xPercent}%` : `${last.xPx ?? 0}px`} ${last.yPercent !== undefined ? `${last.yPercent}%` : `${last.yPx ?? 0}px`}`,
    )
  }
  if (f.rotateDeg !== undefined) css.push(`rotate:${f.rotateDeg}deg`)
  const scale = scaleOf(f, last)
  if (scale) css.push(`scale:${scale}`)
  if (f.blur !== undefined) css.push(`filter:blur(${f.blur}px)`)
  if (f.color !== undefined) css.push(`color:${colorCss(f.color)}`)
  if (f.bg !== undefined) css.push(`background-color:${colorCss(f.bg)}`)
  keep(last, f)
  return css.join(';')
}

/** A transform or a clip needs an atomic box on an inline target; opacity, a filter and a colour do not. */
const moves = (f: Frame) =>
  Object.keys(f).some(k => !['opacity', 'blur', 'color', 'bg'].includes(k))

function classOn(e: HtmlNode, name: string) {
  const attrs = (e.attrs ??= {})
  attrs.class = attrs.class ? `${attrs.class} ${name}` : name
  return `.${name}`
}

/** The nearest block above `depth` that is drawn as a link: the link, not a block inside it, takes the keyboard. */
function linkAbove(
  chain: readonly Node[],
  depth: number,
  rendered: ReadonlyMap<Node, HtmlNode>,
) {
  for (let d = depth - 1; d >= 0; d--) {
    const a = chain[d]!,
      el = rendered.get(a)
    if (LINKABLE.includes(a.kind) && el?.tag === 'a' && el.attrs?.href)
      return { node: a, el }
  }
}

function keyboardOwner(owner: HtmlNode) {
  const attrs = (owner.attrs ??= {})
  if (
    attrs.tabindex === undefined &&
    !['button', 'input', 'select', 'textarea'].includes(owner.tag) &&
    !(owner.tag === 'a' && attrs.href)
  )
    attrs.tabindex = 0
}

// A focusable div (or link) does not hold :active on keydown. Native push
// buttons do, and keep their built-in activation without a keyboard listener.
function cssPress(owner: HtmlNode) {
  return (
    owner.tag === 'button' ||
    owner.tag === 'summary' ||
    (owner.tag === 'input' &&
      ['button', 'submit', 'reset', 'checkbox', 'radio', 'image'].includes(
        String(owner.attrs?.type),
      ))
  )
}

type Binding = { holder: HtmlNode; attr: string; initial: string; is: string }
function bindState(
  m: Motion,
  chain: Node[],
  depth: number,
  header: Node,
  site: HtmlNode,
  rendered: ReadonlyMap<Node, HtmlNode>,
): Binding | undefined {
  if (typeof m.trigger !== 'object') return
  const { state, is } = m.trigger
  const holds = (n: Node) => n.state?.find(s => s.name === state)
  const n =
    chain
      .slice(0, depth + 1)
      .reverse()
      .find(holds) ?? header
  const holder = n === header ? site : rendered.get(n),
    declaration = holds(n)
  if (holder && declaration)
    return { holder, attr: `data-s-${state}`, initial: declaration.initial, is }
}

type InlineStyles = {
  classOf: ReadonlyMap<string, string>
  inlineRestores: ReadonlySet<string>
}
function inlineTarget(n: Node, el: HtmlNode, style: InlineStyles) {
  const natural =
    (el.tag === 'span' || el.tag === 'a') &&
    !['button', 'icon', 'image'].includes(n.kind)
  const cls = style.classOf.get(n.id)
  const restore =
    cls &&
    style.inlineRestores.has(cls) &&
    String(el.attrs?.class).split(' ').includes(cls)
      ? cls
      : undefined
  return { natural, restore }
}

type Pending = {
  w: Node
  motion: StepMotion
  owner: HtmlNode
  steps: Step[]
  state?: Binding
  pinChild?: Node
  /** CSS plays it where the browser can: the host then leaves it alone. */
  native?: true
}

/** A neutral clock can move when a sibling resizes or a declared state changes
 * spacing without resizing any box. Mark real layout branches once per page. */
function markFlowInputs(el: HtmlNode, owners: ReadonlySet<HtmlNode>): boolean {
  const states = Object.entries(el.attrs ?? {})
    .filter(
      ([k, v]) =>
        v !== undefined &&
        k.startsWith('data-s-') &&
        k !== 'data-s-on' &&
        k !== 'data-s-pattern' &&
        k !== 'data-s-open',
    )
    .map(([k]) => k)
  if (states.length) el.attrs!['data-cm-watch'] = states.join(' ')
  let branch = false
  for (const c of el.children ?? [])
    if (typeof c !== 'string' && markFlowInputs(c, owners)) branch = true
  if (branch) classOn(el, 'cm-flow')
  return branch || owners.has(el)
}

function timelines(
  programs: Pending[],
  site: HtmlNode,
  rendered: ReadonlyMap<Node, HtmlNode>,
  style: InlineStyles & { print?: boolean },
  inlineClasses: Set<string>,
  appear: ReadonlyMap<HtmlNode, number>,
) {
  const tokens = new Map<HtmlNode, number>()
  const token = (el: HtmlNode) => {
    let id = tokens.get(el)
    if (!id) {
      id = tokens.size + 1
      tokens.set(el, id)
      classOn(el, `cm-e${id}`)
    }
    return id
  }
  const pin = programs.some(p => p.pinChild)
    ? pinGeometry(site, token)
    : undefined
  const natural = new Set<string>(),
    restores = new Set<string>()
  const compound = new Set<number>()
  const geometry = new Map<HtmlNode, HtmlNode>()
  const layoutOwners = new Set<HtmlNode>()
  const splitRules = new Set<string>()
  let pinned = ''
  const byOwner = new Map<HtmlNode, Scene[]>()
  let timeline = false
  let playbackOnly = true
  let pinOrLine = false
  let alpha = false
  for (const {
    w,
    motion: m,
    owner,
    steps,
    state,
    pinChild,
    native,
  } of programs) {
    const bound: BoundStep[] = []
    const draw = new Set<number>(),
      reveals = new Set<number>()
    const transformBox = (n: Node, el: HtmlNode, id: number) => {
      const inl = inlineTarget(n, el, style)
      if (!inl.natural && !inl.restore) return
      const sel = `.cm-e${token(owner)}[data-cm-on]` + (id ? ` .cm-e${id}` : '')
      if (inl.natural) natural.add(sel)
      if (inl.restore) {
        restores.add(sel)
        inlineClasses.add(inl.restore)
      }
    }
    for (const step of steps) {
      const t = step.target
      const inner = typeof t === 'object' ? t.part : t
      const part = inner === 'self' || inner === 'children' ? undefined : inner
      const from = typeof t === 'object' ? find(w, t.id) : w
      const nodes =
        inner === 'children' ? (from ? orderedChildren(from) : []) : [from]
      const targets: number[] = []
      for (const n of nodes) {
        if (!n) continue
        const element = rendered.get(n)
        // A grouped SVG can contain defs/masks and other shapes' paths. Bind
        // only the actual direct geometry of the validated mapped shape.
        const el =
          part === 'path' && element
            ? (geometry.get(element) ?? directPath(element))
            : element
        if (!el) continue
        const id = owner === el ? 0 : token(el)
        if (
          part === 'path' &&
          step.from.draw !== undefined &&
          prepareCompound(el)
        ) {
          compound.add(id)
          geometry.set(element!, el)
        }
        targets.push(id)
        if (step.from.draw !== undefined) draw.add(id)
        // This token describes the rendered element. Split members produced
        // from it are different targets and do not carry its root-scroll reveal.
        if (appear.has(el)) reveals.add(id)
        if (part || !moves(step.from)) continue
        transformBox(n, el, id)
      }
      if (!targets.length) continue
      const line = step.path && find(w, step.path)
      const drawn = line && rendered.get(line)
      const at = drawn && (geometry.get(drawn) ?? directPath(drawn))
      // its line is not on this page: the target stays where the layout puts it
      if (step.path && !at) continue
      bound.push({
        step,
        targets,
        part,
        ...(at && { line: token(at) }),
      })
    }
    if (!bound.length) continue
    let trigger: Scene['trigger']
    if (typeof m.trigger === 'object') {
      if (!state) continue
      const { holder, attr, initial, is } = state
      ;(holder.attrs ??= {})[attr] ??= initial
      trigger = [token(holder), attr, is]
    } else trigger = m.trigger
    if (trigger === 'hover' || trigger === 'press') keyboardOwner(owner)
    const range = rangeOf(m)
    const scene: Scene = {
      trigger,
      ...prepareTracks(bound, reveals),
      ...(native && { native: true }),
      ...(m.repeat && { loop: true }),
      ...(range && { range: [range[0] / 100, range[1] / 100] }),
      ...(draw.size && { draw: [...draw] }),
    }
    scene.tracks = drawTracks(scene.tracks, compound)
    if (scene.text)
      for (const rule of textRules(scene.text)) splitRules.add(rule)
    // These owners need a layout-space clock even when their visual box
    // moves entirely out of view. Ordinary stationary owners still use IO.
    for (const [refs, frames, timing] of [
      ...scene.tracks,
      ...(scene.parts ?? []).flatMap(p => (p.unit ? [] : p.tracks)),
    ])
      if (
        refs.some(([id]) => !id) &&
        ('translate' in frames[0] ||
          'scale' in frames[0] ||
          'rotate' in frames[0])
      ) {
        scene.layout = true
        timing.id = 'cm-layout'
      }
    // A stationary owner can also change position without crossing an IO
    // threshold, when a sibling collapses. Native timelines already observe it.
    if (trigger === 'scroll' && !m.pinPx) scene.layout = true
    if (scene.layout) layoutOwners.add(owner)
    for (const part of scene.parts ?? [])
      part.tracks = drawTracks(part.tracks, compound)
    if (pinChild && m.pinPx) {
      const visual = rendered.get(pinChild)!
      pin!(scene, owner, visual, m.pinPx)
      transformBox(pinChild, visual, scene.child!)
      // shortcut: the margin the script gives a scaled block around the pin stays in print; clear it if a site pins inside one
      // the script's animations read the pin's way from these two; print has no way to go (its least height is in `styles.ts`), and a scene made for one screen stays on one sheet
      if (style.print)
        pinned += `.cm-e${token(owner)}{--p${scene.child}:0px 0px!important;--p${scene.child}y:0px!important}.cm-e${scene.child}{break-inside:avoid}`
    }
    const scenes = byOwner.get(owner)
    if (scenes) scenes.push(scene)
    else byOwner.set(owner, [scene])
    timeline = true
    pinOrLine ||= !!scene.pin || steps.some(s => s.path)
    playbackOnly &&=
      (trigger === 'enter-view' || trigger === 'load') &&
      !scene.layout &&
      !scene.pin &&
      !scene.child &&
      !scene.draw &&
      !scene.native
    const usesReveal = (tracks: Scene['tracks']) => tracks.some(t => !!t[3])
    alpha ||=
      usesReveal(scene.tracks) || !!scene.parts?.some(p => usesReveal(p.tracks))
  }
  // one motion is written as it is, two or more as a list
  for (const [owner, scenes] of byOwner)
    (owner.attrs ??= {})['data-culm-motion'] = JSON.stringify(
      scenes.length > 1 ? scenes : scenes[0],
    )
  if (layoutOwners.size) markFlowInputs(site, layoutOwners)
  const css =
    [...splitRules].join('') +
    (natural.size ? `:where(${[...natural]}){display:inline-block}` : '') +
    (restores.size
      ? '@property --cm-inline{syntax:"*";inherits:false;initial-value:inline}' +
        `:where(${[...restores]}){--cm-inline:inline-block}`
      : '') +
    (pinned && `@media print{${pinned}}`)
  return {
    timeline,
    // which text of the timeline script the page needs: `scenes` has the pin and the line
    profile: pinOrLine
      ? ('scenes' as const)
      : playbackOnly
        ? ('playback' as const)
        : ('triggers' as const),
    alpha,
    css: css ? `@media (prefers-reduced-motion:no-preference){${css}}` : '',
  }
}

type Track = {
  id: number
  selector: string
  targets: HtmlNode[]
  steps: Step[]
  extra: string
  inlineBox: boolean
  inlineRestore: boolean
  clock?: string
  range?: [number, number]
}

/** Where in the view a scroll motion runs, in percent, when it is not the whole way through. */
const rangeOf = (m: StepMotion): [number, number] | undefined =>
  m.startPercent === undefined && m.endPercent === undefined
    ? undefined
    : [m.startPercent ?? 0, m.endPercent ?? 100]

const VIEW = '(animation-timeline:view())'

/** Each step occupies its own interval on one clock. Separate 0/100% keyframes
 * permit discontinuous endpoints; a delay holds the preceding endpoint. */
function sequence(
  steps: Step[],
  nameOf: (step: number, body: string) => { key: string; first: boolean },
  scroll: boolean,
  axes: boolean,
  alpha: boolean,
  [from, to]: [number, number] = [0, 100],
) {
  const total = steps.reduce((ms, s) => ms + (s.delayMs ?? 0) + s.durationMs, 0)
  const animations: string[] = [],
    ranges: string[] = [],
    last: Frame = {}
  let end = 0,
    frames = ''
  for (const [j, s] of steps.entries()) {
    const head = frame(s.from, last, axes, alpha),
      open = clipOf(s.from, last),
      tail = frame(s.to, last, axes, alpha),
      shut = clipOf(s.to, last)
    const stop = (at: number, css: string, clip?: string) =>
      `${at}%{${css}${css && clip ? ';' : ''}${clip ? `clip-path:${clip}` : ''}}`
    // a clip has a frame of its own beside an open end
    const beside = open && shut ? clipFrames(open, shut).slice(1, -1) : []
    const body = `{${stop(0, head, open)}${beside
        .map(([clip, at]) => stop(+(at * 100).toFixed(2), '', clip))
        .join('')}${stop(100, tail, shut)}}`,
      { key, first } = nameOf(j, body),
      start = end + (s.delayMs ?? 0)
    end = start + s.durationMs
    if (first) frames += `@keyframes ${key}${body}`
    animations.push(
      `${key} ${scroll ? 'auto' : `${s.durationMs}ms`} ${easing(s.ease)} ${scroll ? 0 : start}ms ${j ? 'forwards' : 'both'}`,
    )
    const at = (ms: number) => `${from + ((to - from) * ms) / total}%`
    ranges.push(`${at(start)} ${at(end)}`)
  }
  return {
    frames,
    animation: animations.join(','),
    ranges: ranges.join(','),
  }
}

/** CSS's animation shorthand replaces the entire list. Where two programs meet,
 * give each an independently activated slot and join the lists on the actual target. */
function writeTracks(
  tracks: Track[],
  appear: Map<HtmlNode, number>,
  pulse: ReadonlySet<HtmlNode>,
  hostAlpha: boolean,
) {
  const byTarget = new Map<HtmlNode, Track[]>()
  for (const t of tracks)
    for (const el of t.targets) {
      const list = byTarget.get(el) ?? []
      list.push(t)
      byTarget.set(el, list)
    }
  const shared = new Set<Track>(),
    axes = new Set<Track>(),
    alpha = new Set<Track>(),
    groups = new Map<string, string>(),
    joined: string[] = []
  const list = (value: string, count: number) =>
    Array(count).fill(value).join(',')
  for (const [el, ts] of byTarget) {
    const translating = ts.filter(t =>
      t.steps.some(
        ({ from: f }) =>
          f.xPx !== undefined ||
          f.xPercent !== undefined ||
          f.yPx !== undefined ||
          f.yPercent !== undefined,
      ),
    )
    if (
      translating.length > 1 &&
      translating.some(t =>
        t.steps.some(
          s => s.from.yPx !== undefined || s.from.yPercent !== undefined,
        ),
      ) &&
      translating.some(t =>
        t.steps.some(
          s => s.from.xPx !== undefined || s.from.xPercent !== undefined,
        ),
      )
    )
      for (const t of translating) axes.add(t)
    if (appear.has(el))
      for (const t of ts)
        if (t.steps.some(s => s.from.opacity !== undefined)) alpha.add(t)
  }
  // Equal keyframes share the first one's name, but never twice on one element: a browser that finds a name still in the
  // element's list when a trigger changes carries that animation on instead of starting the other one.
  const names = new Map<string, { key: string; on: Set<HtmlNode> }[]>()
  const nameOf = (t: Track) => (step: number, body: string) => {
    const same = names.get(body) ?? []
    names.set(body, same)
    let use = sharing.on
      ? same.find(n => !t.targets.some(el => n.on.has(el)))
      : undefined
    const first = !use
    if (!use) same.push((use = { key: `cm-k${t.id}-${step}`, on: new Set() }))
    for (const el of t.targets) use.on.add(el)
    return { key: use.key, first }
  }
  // Timed tracks name theirs first: a scroll track's keyframes sit inside its @supports, where a timed one could not rely on them.
  const seq = new Map(
    [...tracks.filter(t => !t.clock), ...tracks.filter(t => t.clock)].map(t => [
      t,
      sequence(
        t.steps,
        nameOf(t),
        !!t.clock,
        axes.has(t),
        alpha.has(t),
        t.range,
      ),
    ]),
  )
  for (const [el, ts] of byTarget) {
    const vh = appear.get(el)
    const beating = pulse.has(el)
    if (ts.length === 1 && vh === undefined && !beating) continue
    const key = [ts.map(t => t.id).join('-'), vh ?? '', +beating].join(':')
    let name = groups.get(key)
    if (!name) {
      name = `cm-g${groups.size + 1}`
      groups.set(key, name)
      for (const t of ts) shared.add(t)
      const join = (active: Track[], withAppear: boolean) => {
        const slots = active.map(
          t => `var(--cm-a${t.id},${list('none', t.steps.length)})`,
        )
        const clocks = active.map(t => list(t.clock ?? 'auto', t.steps.length))
        const ranges = active.map(t =>
          t.clock ? seq.get(t)!.ranges : list('normal', t.steps.length),
        )
        // a block's pulse (compile/styles.ts) is one more program on the same shorthand
        if (beating) {
          slots.unshift('var(--s-pu,none)')
          clocks.unshift('auto')
          ranges.unshift('normal')
        }
        if (withAppear) {
          slots.push(
            appearTrack(
              active.some(t => alpha.has(t)) ? 'cm-appear' : 's-appear',
            ),
          )
          clocks.push('scroll(root)')
          ranges.push(appearRange(vh!))
        }
        let css = `animation:${slots.join(',')}`
        if (withAppear || active.some(t => t.clock))
          css += `;animation-timeline:${clocks.join(',')};animation-range:${ranges.join(',')}`
        if (withAppear && active.some(t => alpha.has(t)))
          css += `;${appearProduct}`
        return `.${name}:is(${active.map(t => t.selector).join(',')}){${css}}`
      }
      const timed = ts.filter(t => !t.clock)
      const combine = (ap: boolean) => {
        if (timed.length === ts.length) return join(ts, ap)
        return (
          `@supports ${VIEW}{${join(ts, ap)}}` +
          (timed.length > (ap || beating ? 0 : 1)
            ? `@supports not ${VIEW}{${join(timed, ap)}}`
            : '')
        )
      }
      if (ts.length > 1 || beating) joined.push(combine(false))
      if (vh !== undefined)
        joined.push(`@supports ${APPEAR_SUPPORT}{${combine(true)}}`)
    }
    classOn(el, name)
  }
  // A rule equal to an earlier one but for the class joins its selector list. An element with several programs, or with
  // appearAfter or a pulse, takes its animation from a slot of the track's own number, so such a rule is never equal.
  const heads = new Map<string, string[]>()
  const rules = tracks
    .map(t => {
      const s = seq.get(t)!
      const slot = `--cm-a${t.id}`
      let css = shared.has(t)
        ? `${slot}:${s.animation};animation:var(${slot})`
        : `animation:${s.animation}`
      if (t.clock)
        css += `;animation-timeline:${t.clock};animation-range:${s.ranges}`
      if (axes.has(t)) css += ';translate:var(--cm-x) var(--cm-y)'
      const own: [selectors: string[], css: string][] = []
      const add = (selector: string, css: string) => {
        const form = selector.split(`.cm-t${t.id}`).join('\0')
        const key = `${t.clock ? VIEW : ''}${form}{${css}`
        const head = sharing.on && heads.get(key)
        if (head) return void head.push(selector)
        const selectors = [selector]
        heads.set(key, selectors)
        own.push([selectors, css])
      }
      add(t.selector, css)
      if (t.inlineBox)
        add(
          `:where(${t.selector}.cm-inline:is(span,a))`,
          'display:inline-block',
        )
      if (t.inlineRestore)
        add(`:where(${t.selector}.cm-inline)`, '--cm-inline:inline-block')
      return { clock: t.clock, head: t.extra + s.frames, own }
    })
    // written only now, when every list is complete
    .map(({ clock, head, own }) => {
      const css = head + own.map(([sel, body]) => `${sel}{${body}}`).join('')
      return clock && css ? `@supports ${VIEW}{${css}}` : css
    })
  const property = (name: string, type: string, initial: string) =>
    `@property --cm-${name}{syntax:"<${type}>";inherits:false;initial-value:${initial}}`
  const channels =
    (tracks.some(t => t.inlineRestore)
      ? '@property --cm-inline{syntax:"*";inherits:false;initial-value:inline}'
      : '') +
    (axes.size
      ? property('x', 'length-percentage', '0px') +
        property(
          'y',
          [...axes].some(t => t.steps.some(s => s.from.yPercent !== undefined))
            ? 'length-percentage'
            : 'length',
          '0px',
        )
      : '')
  const opacity =
    (alpha.size || hostAlpha
      ? property('alpha', 'number', '1') + property('in', 'number', '1')
      : '') + (alpha.size ? appearFrames('cm-appear', APPEAR_PART) : '')
  return `@media (prefers-reduced-motion:no-preference){${channels}${opacity}${rules.join('')}${joined.join('')}}`
}

/** The steps with their sideways values turned around. They turn as one, so that a step always starts where the last one ended: a block held to a side by an `inset` (`heldAside`) keeps the whole motion as written, when a step moves it sideways. */
function aside(steps: Step[], w: Node): Step[] {
  const held = steps.some(({ target: t, from, to }) => {
    if (![from, to].some(f => f.xPx ?? f.xPercent)) return false
    const at = typeof t === 'object' ? find(w, t.id) : w
    const on =
      (typeof t === 'object' ? t.part : t) === 'children'
        ? (at?.children ?? [])
        : [at]
    return on.some(n => heldAside(n?.style))
  })
  if (held) return steps
  const flip = (f: Frame): Frame => ({
    ...f,
    ...(f.xPx !== undefined && { xPx: neg(f.xPx) }),
    ...(f.xPercent !== undefined && { xPercent: neg(f.xPercent) }),
    ...((f.clipLeft ?? f.clipRight) !== undefined && {
      clipLeft: f.clipRight,
      clipRight: f.clipLeft,
    }),
  })
  return steps.map(s => ({ ...s, from: flip(s.from), to: flip(s.to) }))
}

/** What a motion moves of a target: the block itself, the units its text is split into, or the line it draws; and the frame a printed page shows of it. */
type Held = {
  node: Node
  part: 'block' | 'units' | 'path'
  end: Frame
  /** A row that its pinned scene moves sideways: the blocks round it, the scene's own first. */
  strip?: Node[]
}
/** One of a block's motions as it is read for a printed page. */
type Read = {
  steps: Step[]
  loops?: boolean
  pinned?: boolean
}

/** The value of a frame's key where nothing is moved. Every key is here but those with no value at rest: one that rests elsewhere than at 0 would print a block unseen. */
const REST: Record<Exclude<keyof Frame, 'color' | 'bg'>, number> = {
  opacity: 1,
  xPx: 0,
  yPx: 0,
  xPercent: 0,
  yPercent: 0,
  scale: 1,
  scaleX: 1,
  scaleY: 1,
  rotateDeg: 0,
  draw: 1,
  blur: 0,
  clipTop: 0,
  clipRight: 0,
  clipBottom: 0,
  clipLeft: 0,
  along: 0,
}
const SHIFTS = ['xPx', 'yPx', 'xPercent', 'yPercent'] as const
const isClip = (k: string) => k.startsWith('clip')
/** Whether a frame leaves nothing of its target to see. */
const unseen = (f: Frame) =>
  [f.opacity, f.scale, f.scaleX, f.scaleY, f.draw].some(x => x === 0) ||
  (f.clipLeft ?? 0) + (f.clipRight ?? 0) >= 100 ||
  (f.clipTop ?? 0) + (f.clipBottom ?? 0) >= 100
const away = (f: Frame) => SHIFTS.some(k => f[k])
/** Keys that set one thing: a later one takes the place of the others. */
const ONE = [
  ['xPx', 'xPercent'],
  ['yPx', 'yPercent'],
  ['scale', 'scaleX'],
  ['scale', 'scaleY'],
]
/** A frame after another one: what it does not name stays. */
function after(last: Frame, f: Frame): Frame {
  const out = { ...last }
  // a scale stays on the axis that the next frame does not name
  if (out.scale !== undefined && (f.scaleX ?? f.scaleY) !== undefined)
    out.scaleX = out.scaleY = out.scale
  for (const k of Object.keys(f))
    for (const set of ONE)
      if (set.includes(k)) for (const x of set) delete out[x as keyof Frame]
  return Object.assign(out, f)
}
/** Whether a block lies over what is beside it, and not after it. */
const lies = (w: Node) => {
  const over = (d?: Decl) =>
    d?.position === 'absolute' || d?.position === 'fixed'
  // where `print` sets a position, its author has laid the page out: that one decides
  return w.style?.print?.position
    ? over(w.style.print)
    : floating(w) || [w.style?.base, w.style?.tablet].some(over)
}
/** Whether a block is drawn up over the one before it by a margin of `by` px or more; less is a nudge, which covers nothing. */
const drawnUp = (w: Node, by = 16) => {
  const m = w.style?.print?.margin ?? w.style?.base?.margin
  const top = Array.isArray(m) ? m[0] : m
  return typeof top === 'number' && top <= -by
}
/** The size of the largest text in a block. One that sets none has what a browser gives its level. */
const textSize = (w: Node, texts: SiteStyles['text']): number => {
  const d = withTextStyle(w, texts).base
  const level = { h1: 32, h2: 24, h3: 19 }[String(w.props?.level)] ?? 16
  return Math.max(
    d?.fluidSize?.max ?? d?.size ?? (w.kind === 'text' ? level : 0),
    ...(w.children ?? []).map(c => textSize(c, texts)),
  )
}
/** Whether a printed page has a block: on a sheet stood up or on its side, or on `both`. What a phone alone shows is on neither. */
const printed = (w: Node, both: boolean) => {
  const hidden = w.style?.print?.hidden
  if (hidden !== undefined || NOT_PRINTED.has(w.kind)) return hidden === false
  const on = (['tablet', 'desktop'] as const).map(x =>
    shownAtLayout({ ...w, style: { ...w.style, sm: undefined } }, x),
  )
  return both ? on.every(Boolean) : on.some(Boolean)
}
const hasMath = (w: Node) =>
  Array.isArray(w.props?.runs) && (w.props.runs as Run[]).some(r => r?.math)
/** How many letters a printed page has of a block. A formula and a chart have words that the document does not hold: one each. */
const letters = (w: Node, both = false): number =>
  printed(w, both)
    ? (w.children ?? []).reduce(
        (n, c) => n + letters(c, both),
        textOf(w).length + +(w.kind === 'island' || hasMath(w)),
      )
    : 0
/** Whether a block has a picture in it, or what is as good as one: a formula, a chart. */
const pictured = (w: Node): boolean =>
  printed(w, false) &&
  (['image', 'shape', 'icon', 'island'].includes(w.kind) ||
    hasMath(w) ||
    !!w.style?.base?.bgImage ||
    (w.children ?? []).some(pictured))
/** Whether a block that lies over its parent fills it. */
const spans = (w: Node) => {
  const d = { ...w.style?.base, ...w.style?.tablet }
  const i = d.inset ?? {}
  const whole = (x: Decl['width']) =>
    x === 'fill' || (typeof x === 'object' && x.unit !== 'px' && x.n >= 100)
  return (
    (whole(d.width) || ((i.left ?? i.start) && (i.right ?? i.end))) &&
    (whole(d.height) || whole(d.minHeight) || (i.top && i.bottom))
  )
}
/** Whether a block is moved by its own size in px. */
const movedOff = (by: number | undefined, size: Decl['width']) =>
  typeof size === 'object' && size.unit === 'px' && Math.abs(by ?? 0) >= size.n
/** How far forward a block is drawn among those beside it. */
const forward = (w: Node) => {
  const { mode } = effectivePlacement(w)
  const d = w.style?.base
  const z = d?.z ?? (d?.position ? 0 : -0.5)
  return z + (mode === 'front' ? 20000 : mode === 'behind' ? -20000 : 0)
}

/**
 * Whether a target that its motion takes away is a cover, which prints opened, as the motion leaves it. The rule is that a printed page shows the most:
 * words that leave are printed (they start seen), but what only covers would hide what is under it, and nobody can open a printed page.
 * So: it lies over something with words or a picture. With neither in it, it is a cover. With words of its own it is one only if it is filled, spans what it
 * lies in, and has no more words than are under it. A block under the words it goes from is their ground, and no cover.
 * `round` is the target and the blocks round it, the nearest first. What takes a target away is for `unseen` and `away` to say.
 * shortcut: sizes are not known here, so a filled label with words that covers a part, and a picture over a picture that does not say it fills, print as they
 * start; measure them if a site hides something so.
 */
function isCover(
  round: Node[],
  { end, start, loops }: { end: Frame; start: Frame; loops?: boolean },
): boolean {
  const node = round[0]!
  const empty = (w: Node) => !letters(w) && !pictured(w)
  for (const [i, w] of round.slice(0, -1).entries()) {
    // slats in a layer: the layer lies over, and has nothing else in it
    if (i && !empty(w)) return false
    if (!lies(w) && !drawnUp(w)) continue
    const beside = round[i + 1]!.children ?? []
    const under = beside.filter(
      (x, j) =>
        x !== w &&
        (forward(x) < forward(w) ||
          (forward(x) === forward(w) && j < beside.indexOf(w))),
    )
    if (under.every(empty) && !round[i + 1]!.style?.base?.bgImage) continue
    // a section in the flow that is drawn up covers the end of the one before it, and not the whole
    const whole = lies(w) && !!spans(w)
    // a small move is a drift, and not an opening, but for what spans
    const opens =
      unseen(end) ||
      Math.abs(end.xPercent ?? 0) >= 100 ||
      Math.abs(end.yPercent ?? 0) >= 100 ||
      movedOff(end.xPx, node.style?.base?.width) ||
      movedOff(end.yPx, node.style?.base?.height) ||
      (whole && away(end) && !away(start))
    if (!opens || (loops && !whole)) return false
    if (empty(node)) return true
    const filled = [node, ...(node.children ?? []).filter(spans)].some(x =>
      hasFill(x.style?.base ?? {}),
    )
    return (
      whole &&
      (filled || !letters(node)) &&
      under.reduce((n, x) => n + letters(x, true), 0) >= letters(node)
    )
  }
  return false
}

/**
 * What the motions of a composed tree that play by themselves or by scrolling move, each with the frame a printed page shows of it (`endCss`). That is where
 * the motion leaves it, but in its own place and no larger than it is, or it would lie over what is beside it or be cut. A target that the motion takes away
 * prints as it starts, unless another one comes in its place or it is a cover (`isCover`); so does a loop, which has no end. A block that goes along a line prints where it stands without it, and a block with words is not cut. `read` gives a node's motions, their steps lowered.
 */
export function startsUnseen(
  tree: Node,
  read: (w: Node) => Read[],
  texts: SiteStyles['text'],
): Held[] {
  type Seen = Held & { owner: Node; start: Frame; loops?: boolean }
  const out = new Map<string, Seen>()
  const above = new Map<Node, Node | null>()
  walk(tree, (w, parent) => {
    above.set(w, parent)
    for (const { steps, loops, pinned } of read(w))
      for (const { target: t, from, to } of steps) {
        const inner = typeof t === 'object' ? (t.part ?? 'self') : t
        const part =
          inner === 'path'
            ? 'path'
            : inner === 'self' || inner === 'children'
              ? 'block'
              : 'units'
        const on = typeof t === 'object' ? find(w, t.id) : w
        for (const node of inner === 'children' ? (on?.children ?? []) : [on]) {
          if (!node) continue
          // a loop beside a motion that ends: each moves things of its own
          const key = `${node.id} ${part} ${!!loops}`
          const held = out.get(key) ?? {
            node,
            part,
            end: {},
            start: {},
            owner: w,
          }
          held.start = after(from, held.start)
          held.end = after(held.end, to)
          held.loops ||= loops
          if (pinned && node !== w && isRow(node) && (to.xPx || to.xPercent))
            held.strip = []
          out.set(key, held)
        }
      }
  })
  const chain = (w: Node, to?: Node | null) => {
    const list: Node[] = []
    for (let a: Node | null | undefined = w; a && a !== to; a = above.get(a))
      list.push(a)
    return list
  }
  const comes = (g: Seen) =>
    (unseen(g.start) || away(g.start)) && !unseen(g.end) && !away(g.end)
  /** Whether `g` comes where `h` was: the two are in one block, and one of them lies over the other. */
  const replaces = (g: Seen, h: Seen) => {
    if (!comes(g)) return false
    const [a, b] = [chain(g.node), chain(h.node)]
    const both = a.find(x => b.includes(x))
    if (!both || both === g.node || both === h.node) return false
    const kids = both.children ?? []
    const [i, j] = [a, b]
      .map(x => kids.indexOf(x[x.indexOf(both) - 1]!))
      .sort((x, y) => x - y) as [number, number]
    if (
      g.owner === h.owner &&
      // by about a line of its own: by less, both can be read
      kids.slice(i + 1, j + 1).every(x => drawnUp(x, 1.2 * textSize(x, texts)))
    )
      return true
    const lie = [a, b].map(x => x.slice(0, x.indexOf(both)).some(lies))
    return g.owner === h.owner ? lie[0]! || lie[1]! : lie[0]! && lie[1]!
  }
  const all = [...out.values()]
  return all.map(h => {
    const start = after(h.end, h.start)
    if (isCover(chain(h.node), { ...h, start })) return h
    const goes = unseen(h.end) || (away(h.end) && !away(h.start))
    if (!h.loops && goes && all.some(g => replaces(g, h))) return h
    const seen = (h.loops ? [start, h.end] : [h.end, start]).find(
      f => !unseen(f),
    )
    const end = { ...(seen ?? h.end) }
    for (const k of Object.keys(end) as (keyof Frame)[])
      if (k === 'color' || k === 'bg') continue
      else if (
        !seen ||
        k === 'along' ||
        (SHIFTS as readonly string[]).includes(k) ||
        (isClip(k) && letters(h.node))
      )
        end[k] = REST[k]
      else if (k.startsWith('scale')) end[k] = Math.min(end[k]!, 1)
    return {
      ...h,
      end,
      ...(h.strip && {
        strip: chain(h.node, above.get(h.owner)).slice(1).reverse(),
      }),
    }
  })
}

/** The frame as print writes it: a running animation wins over all but `!important`. */
const endCss = ({ along, ...f }: Frame) => {
  // the colours are in the block's own print rule (`printedColours`)
  delete f.color
  delete f.bg
  return [
    // the script puts a block on its line with a shift
    frame(along === undefined ? f : { ...f, xPx: 0 }, {}, false, false),
    clipOf(f, {}) && `clip-path:${clipOf(f, {})}`,
  ]
    .join(';')
    .split(';')
    .filter(Boolean)
    .map(d => `${d}!important`)
    .join(';')
}

/** The rules that show each block of a tree on a printed page as its motions leave it; it puts their classes on the elements. */
function printEnds(
  held: Held[],
  rendered: ReadonlyMap<Node, HtmlNode>,
  rules: Map<string, string>,
) {
  const put = (el: HtmlNode, tail: string, css: string) => {
    if (!css) return
    const rule = `${tail}{${css}}`
    const name = rules.get(rule) ?? `cm-p${rules.size + 1}`
    rules.set(rule, name)
    classOn(el, name)
  }
  for (const { node, part, end, strip } of held) {
    const drawn = rendered.get(node)
    if (!drawn) continue
    if (strip) {
      // it wraps, as a row that scrolls does, and what is round it takes the height of its lines
      for (const w of strip) {
        const el = rendered.get(w)
        if (el)
          put(
            el,
            '',
            'overflow:visible!important;height:auto!important;max-height:none!important;break-inside:auto!important',
          )
      }
      put(
        drawn,
        '',
        'flex-wrap:wrap!important;width:auto!important;max-width:100%!important;height:auto!important',
      )
      put(drawn, '>*', 'max-width:100%!important;break-inside:avoid')
    }
    if (part === 'units') {
      const rest: Frame = {}
      for (const k of Object.keys(end) as (keyof Frame)[])
        if (k !== 'color' && k !== 'bg') rest[k] = REST[k]
      put(
        drawn,
        ' .cm-frag',
        [
          endCss(rest),
          // the colour that the whole text prints in, which reads (`printInk`)
          end.color !== undefined && 'color:inherit!important',
          end.bg !== undefined && 'background-color:transparent!important',
        ]
          .filter(Boolean)
          .join(';'),
      )
      // words in lines and letters in words: the end is on the smallest, or it would count twice
      if (endCss(end) !== endCss(rest))
        put(drawn, ' .cm-frag:not(:has(.cm-frag))', endCss(end))
      continue
    }
    const { draw, ...more } = end
    const el = (part === 'path' && directPath(drawn)) || drawn
    const strokes = !!subpaths(String(el.attrs?.d ?? ''))
    // the dashes of a part of a line are for the copies whose length counts as 1 (`prepareCompound`); where no script ran, the original is drawn
    const copies = strokes && draw !== undefined && draw > 0 && draw < 1
    const line =
      draw === undefined
        ? ''
        : // of several strokes, each has a dash of its own (`drawTracks`)
          strokes
          ? `stroke-dasharray:${draw} ${1 - draw}!important`
          : `stroke-dashoffset:${draw === 1 ? 0 : `calc(var(--cm-length)*${1 - draw})`}!important`
    put(el, '', [endCss(more), !copies && line].filter(Boolean).join(';'))
    if (copies) put(el, '>g', line)
  }
}

function lowered(w: Node, m: StepMotion, registry: Registry, rtl?: boolean) {
  // The fallback buys a host even when native CSS is available. Defer only
  // its execution to the host; a host-only program has no CSS branch.
  const { tier, steps } = lowerMotion(
    m.scrollFallback ? { ...m, scrollFallback: undefined } : m,
    registry,
  )
  // `pointer-x` follows the pointer across the glass, whichever way the page reads
  const turned = rtl && !m.physical && m.trigger !== 'pointer-x'
  return { tier, steps: turned ? aside(steps, w) : steps }
}

const effectiveRtl = (
  chain: readonly Node[],
  depth: number,
  pageRtl?: boolean,
): boolean => {
  for (let i = depth; i >= 0; i--) {
    const d = containerDir(chain[i]!)
    if (d) return d === 'rtl'
  }
  return !!pageRtl
}

/** `startsUnseen` of the motions of a composed tree. */
const endsOf = (
  tree: Node,
  registry: Registry,
  o: { rtl?: boolean; texts: SiteStyles['text'] | undefined },
) => {
  const rtlOf = new Map<Node, boolean>()
  walk(tree, (w, parent) => {
    const d = containerDir(w)
    rtlOf.set(
      w,
      d ? d === 'rtl' : ((parent ? rtlOf.get(parent) : undefined) ?? !!o.rtl),
    )
  })
  return startsUnseen(
    tree,
    w =>
      stepMotions(w)
        // a hover, press, pointer or state motion holds nothing at rest
        .filter(m =>
          ['load', 'enter-view', 'scroll'].includes(m.trigger as string),
        )
        .map(m => ({
          steps: lowered(w, m, registry, rtlOf.get(w)).steps,
          loops: !!m.repeat,
          pinned: !!m.pinPx,
        })),
    o.texts ?? [],
  )
}

/** The colours that motions leave blocks in on a printed page, by node id, or those that the block's `print` gives instead. */
export const printedColours = (
  ...[tree, registry, o]: Parameters<typeof endsOf>
): Map<string, Decl> => {
  const out = new Map<string, Decl>()
  for (const { node, part, end } of endsOf(tree, registry, o)) {
    const d = pick(end as Decl, ['color', 'bg'])
    if (part !== 'block' || !Object.keys(d).length) continue
    const st = node.style ?? {}
    // a ground that a motion alone gives such letters is drawn inside them only, and is none
    if (d.bg && st.base?.textFill && !hasOwnBox(st)) d.bg = '#00000000'
    // a motion that repeats is an entry beside the one that ends
    out.set(node.id, {
      ...out.get(node.id),
      ...d,
      ...pick(st.print, Object.keys(d) as (keyof Decl)[]),
    })
  }
  return out
}

/** Emit only after the real builders have chosen their elements. A table's tbody, a
 * button's glyph, or a group's mask are not authored children and never match by accident. */
export function motionCss(
  trees: Node[],
  site: HtmlNode,
  rendered: ReadonlyMap<Node, HtmlNode>,
  registry: Registry,
  style: {
    appearByClass: ReadonlyMap<string, number>
    /** The classes of a side header, each with the narrowest window it is a column in. */
    sideClasses: ReadonlyMap<string, number>
    pulseClasses: ReadonlySet<string>
    inlineRestores: ReadonlySet<string>
    classOf: ReadonlyMap<string, string>
    scheme: Look['dark']
    /** A right-to-left page turns the sideways part of a motion around, as it does a `move`. */
    rtl?: boolean
    /** The site's `print`. */
    print?: boolean
    /** The site's text styles, which may hold the size of a text. */
    texts: SiteStyles['text'] | undefined
  },
) {
  const ends = new Map<string, string>()
  const tracks: Track[] = [],
    problems: Problem[] = []
  const pending: Pending[] = []
  const appear = new Map<HtmlNode, number>(),
    pulse = new Set<HtmlNode>(),
    inline = new Set<HtmlNode>(),
    inlineClasses = new Set<string>()
  let side = Infinity
  for (const el of rendered.values()) {
    const classes = el.attrs?.class
    if (typeof classes === 'string')
      for (const cls of classes.split(' ')) {
        const vh = style.appearByClass.get(cls)
        if (vh !== undefined) appear.set(el, vh)
        side = Math.min(side, style.sideClasses.get(cls) ?? Infinity)
        if (style.pulseClasses.has(cls)) pulse.add(el)
      }
  }
  if (style.print)
    for (const root of trees)
      printEnds(endsOf(root, registry, style), rendered, ends)
  const header = trees[1]
  let conditions: StateConditions | undefined
  for (const root of trees) {
    const chain: Node[] = []
    let blocker: ReturnType<typeof scrollScene> | undefined
    walk(root, (w, _p, depth) => {
      chain[depth] = w
      const owner = rendered.get(w)
      if (owner) for (const m of stepMotions(w)) one(w, m, owner, depth)
    })
    function one(w: Node, m: StepMotion, owner: HtmlNode, depth: number) {
      // a button that a `when` entry or its row disables is off only while that holds
      const turns =
        w.kind === 'button' &&
        (w.bind?.disabled ||
          owner.attrs?.['data-r-set'] !== undefined ||
          w.style?.when?.some(x => x.props?.disabled !== undefined))
      // a disabled block answers no visitor: its hover or press motion is not written, and adds no tab stop
      if (
        (m.trigger === 'hover' || m.trigger === 'press') &&
        isOff(w) &&
        !turns
      )
        return
      // A hover owner inside a link adds no tab stop: the link's focus plays the motion.
      const lk =
        m.trigger === 'hover' ? linkAbove(chain, depth, rendered) : undefined
      const { tier, steps } = lowered(
        w,
        m,
        registry,
        effectiveRtl(chain, depth, style.rtl),
      )
      const state = bindState(m, chain, depth, header, site, rendered)
      const hostOnly = tier === 2 || (m.trigger === 'press' && !cssPress(owner))
      if (lk && (hostOnly || m.scrollFallback)) {
        problems.push({
          code: 'INVALID_NODE',
          nodeId: lk.node.id,
          path: 'props.link',
          message: hoverOnScript(w.id),
        })
        return
      }
      let host: Pending | undefined
      if (hostOnly || m.scrollFallback) {
        let pinChild: Node | undefined
        if (m.pinPx) {
          for (const n of orderedChildren(w)) {
            const el = rendered.get(n)
            if (
              el &&
              visualChild(n, style.scheme, name => {
                const declaration = [
                  n,
                  ...chain.slice(0, depth + 1).reverse(),
                  header,
                ]
                  .flatMap(a => a.state ?? [])
                  .find(s => s.name === name)
                return declaration?.values === 'on-off'
                  ? ['on', 'off']
                  : declaration?.values
              })
            ) {
              pinChild = n
              break
            }
          }
          if (!pinChild) return
        }
        host = { w, motion: m, owner, steps, state, pinChild }
        pending.push(host)
      }
      if (hostOnly) return
      const t = steps[0].target
      const nodes =
        t === 'self'
          ? [w]
          : t === 'children'
            ? (w.children ?? [])
            : typeof t === 'object'
              ? [find(w, t.id)]
              : []
      const targets = nodes.flatMap(v => (v && rendered.get(v)) || [])
      if (!targets.length) return
      if (m.trigger === 'scroll') {
        blocker ??= scrollScene(
          root,
          header,
          site,
          rendered,
          style.classOf,
          style.scheme,
          side,
          (conditions ??= new StateConditions()),
        )
        let obstacle: string | undefined
        try {
          obstacle = blocker(w, nodes)
        } catch (error) {
          if (!(error instanceof StateAnalysisLimit)) throw error
          if (!m.scrollFallback)
            problems.push({
              code: 'RESOURCE_LIMIT_EXCEEDED',
              nodeId: w.id,
              path: 'motion.trigger',
              message:
                'The declared-state conditions are too complex to establish a native viewport timeline. Use the timeline scroll fallback.',
            })
          return
        }
        if (obstacle) {
          if (!m.scrollFallback)
            problems.push({
              code: 'INVALID_NODE',
              nodeId: w.id,
              path: 'motion.trigger',
              message: `The scroll container "${obstacle}" prevents a native viewport timeline. Use the timeline scroll fallback or move this motion outside it.`,
            })
          return
        }
        if (host) host.native = true
      }
      const i = tracks.length + 1,
        name = `cm-t${i}`,
        self = t === 'self'
      let sel = `.${name}`,
        clock = 'view()',
        extra = ''
      const scroll = m.trigger === 'scroll'
      if (m.trigger === 'hover' || m.trigger === 'press') {
        const ownerSel = self ? sel : classOn(owner, `cm-o${i}`)
        const hover = m.trigger === 'hover'
        if (hover && !lk) keyboardOwner(owner)
        sel =
          (lk
            ? `:is(${ownerSel}:hover,${classOn(lk.el, `cm-l${i}`)}:focus-visible ${ownerSel})`
            : ownerSel +
              (turns ? ':not(:disabled)' : '') +
              (hover ? ':is(:hover,:focus-visible)' : ':active')) +
          (self ? '' : ` ${sel}`)
      } else if (typeof m.trigger === 'object') {
        if (!state) return
        const { holder: h, attr, initial, is } = state
        // Group parts bypass ordinary build attributes; install the real declaration
        // only if one is needed here. The header root's attribute lives on the site.
        ;(h.attrs ??= {})[attr] ??= initial
        const same = self && h === owner
        sel =
          (same ? sel : classOn(h, `cm-s${i}`)) +
          `[${attr}="${is}"]` +
          (same ? '' : ` ${sel}`)
      } else if (scroll && !self) {
        // view() on a descendant would measure the wrong subject.
        clock = `--cm-v${i}`
        extra = `${classOn(owner, `cm-o${i}`)}{view-timeline-name:${clock}}`
      }
      let inlineBox = false,
        inlineRestore = false
      if (steps.some(s => moves(s.from)))
        for (const n of nodes) {
          const el = n && rendered.get(n)
          if (!el || !n) continue
          // Core buttons/icons and fallback images already have an atomic display.
          const { natural, restore } = inlineTarget(n, el, style)
          if (!natural && !restore) continue
          inlineBox ||= natural
          if (restore) {
            inlineRestore = true
            inlineClasses.add(restore)
          }
          if (!inline.has(el)) {
            inline.add(el)
            classOn(el, 'cm-inline')
          }
        }
      for (const el of targets) classOn(el, name)
      tracks.push({
        steps,
        id: i,
        selector: sel,
        targets,
        clock: scroll ? clock : undefined,
        range: rangeOf(m),
        extra,
        inlineBox,
        inlineRestore,
      })
    }
  }
  const host = timelines(pending, site, rendered, style, inlineClasses, appear)
  return {
    css:
      (tracks.length || host.alpha
        ? writeTracks(tracks, appear, pulse, host.alpha)
        : '') +
      host.css +
      (ends.size
        ? `@media print{${[...ends].map(([rule, name]) => `.${name}${rule}`).join('')}}`
        : ''),
    hostAlpha: host.alpha,
    timeline: host.timeline,
    profile: host.profile,
    problems,
    nativeScroll: pending.filter(p => p.native).map(p => p.w),
    inlineClasses,
  }
}
