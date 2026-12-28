import type { SurfaceProfile } from '@culmjs/core'
import { listen, type Surface } from './create.ts'
import type { Patch, SurfaceEvent } from './types.ts'

type Layout = NonNullable<SurfaceProfile['layout']>
export type AnswerPageOptions = {
  /** Makes the surface of a visitor who has none yet. `settings` are the island's, but they come from the visitor: check them. */
  open(request: {
    settings: Record<string, unknown>
    layout: Layout
  }): Surface | Promise<Surface>
  /** Does what the visitor asked for, by changing the surface, once for each event: one the page sends again after a lost answer (`event.id`) is not given to it again. The event has the shape of its kind and is otherwise the visitor's word: check it. */
  onEvent(surface: Surface, event: SurfaceEvent): void | Promise<void>
  /** How many surfaces stay in memory, the last used. 500 when left out. */
  keep?: number
}

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown) => typeof v === 'string'
/** The texts each kind of event has; a `goTo` stays in the page. */
const TEXTS: Record<string, string[]> = {
  submit: ['node', 'action'],
  press: ['node', 'action'],
  change: ['node', 'action'],
  state: ['node', 'action', 'state', 'value'],
  move: ['node', 'action', 'row'],
}
const isValue = (v: unknown) =>
  ['string', 'number', 'boolean'].includes(typeof v)
const isEvent = (v: unknown): v is SurfaceEvent =>
  isPlain(v) &&
  isText(v.kind) &&
  Object.hasOwn(TEXTS, v.kind as string) &&
  TEXTS[v.kind as string]!.every(k => isText(v[k])) &&
  ['row', 'key', 'after', 'before'].every(
    k => v[k] === undefined || isText(v[k]),
  ) &&
  Number.isInteger(v.v) &&
  (v.id === undefined || (isText(v.id) && (v.id as string).length <= 64)) &&
  (v.revision === undefined || Number.isInteger(v.revision)) &&
  (v.kind !== 'press' || v.value === undefined || isText(v.value)) &&
  (v.kind !== 'change' || v.value === null || isValue(v.value)) &&
  (v.kind !== 'submit' ||
    (isPlain(v.input) && Object.values(v.input).every(isValue)))

/**
 * The server of a surface in a Culm page: give it each request's JSON body and send back what it resolves to, as JSON. The surfaces are held
 * in this process. Decide who may open one before you call it: whoever has a surface's id can use that surface.
 */
export function answerPage({
  open,
  onEvent,
  keep = 500,
}: AnswerPageOptions): (body: unknown) => Promise<Patch[]> {
  if (!Number.isInteger(keep) || keep < 1)
    throw new TypeError('keep is a whole number, 1 or more.')
  type Held = {
    surface: Surface
    layout: Layout
    queue: Promise<unknown>
    /** The ids of the last events that were done. */
    done: Set<string>
  }
  // the last used is last
  const held = new Map<string, Held>()

  return async body => {
    if (
      !isPlain(body) ||
      !isPlain(body.settings) ||
      !['desktop', 'tablet', 'phone'].includes(body.layout as string) ||
      !(body.surface === undefined || isText(body.surface)) ||
      !(body.v === undefined || Number.isInteger(body.v)) ||
      !(body.event === undefined || isEvent(body.event))
    )
      throw new TypeError('The request is not one of a surface page.')
    const layout = body.layout as Layout
    const event = body.event as SurfaceEvent | undefined
    const id = body.surface as string | undefined
    const known = id === undefined ? undefined : held.get(id)
    if (!known) {
      // an event of a surface that is gone was about something else
      const surface = await open({ settings: body.settings, layout })
      if (held.has(surface.id))
        throw new Error(
          "Two surfaces have one id, so one visitor would see the other's. Leave id out of createSurface.",
        )
      held.set(surface.id, {
        surface,
        layout,
        queue: Promise.resolve(),
        done: new Set(),
      })
      if (held.size > keep) held.delete(held.keys().next().value!)
      return [surface.snapshot()]
    }
    held.delete(id!)
    held.set(id!, known)
    const work = known.queue.then(async () => {
      const { surface, done } = known
      const patches: Patch[] = []
      const current = body.v === surface.v
      const stop = listen(surface, p => patches.push(p))
      try {
        if (layout !== known.layout) {
          surface.setLayout(layout)
          known.layout = layout
        }
        if (event && !(event.id && done.has(event.id))) {
          await onEvent(surface, event)
          if (event.id) done.add(event.id)
          if (done.size > 100) done.delete(done.values().next().value!)
        }
      } finally {
        stop()
      }
      // the page drew another state than the one these start from
      return current ? patches : [surface.snapshot()]
    })
    known.queue = work.catch(() => {})
    return work
  }
}
