import type { SurfaceProfile } from '@culmjs/core'
import { listen, type Surface } from './create.ts'
import type { Patch, SurfaceEvent } from './types.ts'

type Layout = NonNullable<SurfaceProfile['layout']>
export type AnswerPageOptions = {
  /** Makes the surface of a visitor who has none yet. `settings` are the island's, but they come from the visitor: check them. */
  open(request: {
    settings: Record<string, unknown>
    layout: Layout
    /** Who is signed in, as you gave it with the request. */
    person?: string
  }): Surface | Promise<Surface>
  /** Does what the visitor asked for, by changing the surface, once for each event: one the page sends again after a lost answer (`event.id`) is not given to it again. The event has the shape of its kind and is otherwise the visitor's word: check it. */
  onEvent(surface: Surface, event: SurfaceEvent): void | Promise<void>
  /**
   * How many surfaces stay in memory, the last used. 500 when left out. When they are too many, one person who has more than a tenth of
   * them, or the visitors with no `person`, together, more than half, lose their own first.
   */
  keep?: number
}

/** An `onEvent` that takes longer than this no longer holds up the next request. */
const STUCK = 60_000
/** The most requests about one surface that wait or are not answered yet. A page sends one at a time. */
const WAITING = 20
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
  (v.surface === undefined || isText(v.surface)) &&
  // a mount before 0.0.1-beta.11 sends none
  (v.v === undefined || Number.isInteger(v.v)) &&
  (v.id === undefined || (isText(v.id) && (v.id as string).length <= 64)) &&
  (v.revision === undefined || Number.isInteger(v.revision)) &&
  (v.kind !== 'press' || v.value === undefined || isText(v.value)) &&
  (v.kind !== 'change' || v.value === null || isValue(v.value)) &&
  (v.kind !== 'submit' ||
    (isPlain(v.input) && Object.values(v.input).every(isValue)))

/** All of a surface for a page that may still hold what was typed on another one: every field is put back. */
const cleared = (surface: Surface): Patch => {
  const full = surface.snapshot()
  return {
    ...full,
    reset: Object.fromEntries(Object.keys(full.nodes).map(n => [n, full.v])),
  }
}

/**
 * The server of a surface in a Culm page: give it each request's JSON body and send back what it resolves to, as JSON. The surfaces are held
 * in this process. Decide who may open one before you call it, and say who is signed in: a surface answers only the `person` it was made for.
 * Without one, whoever has a surface's id can use that surface.
 */
export function answerPage({
  open,
  onEvent,
  keep = 500,
}: AnswerPageOptions): (body: unknown, person?: string) => Promise<Patch[]> {
  if (!Number.isInteger(keep) || keep < 1)
    throw new TypeError('keep is a whole number, 1 or more.')
  type Held = {
    surface: Surface
    layout: Layout
    person: string | undefined
    queue: Promise<unknown>
    waiting: number
    /** The ids of the last events that were done, or are being done. */
    done: Set<string>
  }
  // the last used is last
  const held = new Map<string, Held>()
  /** The surface to give up: nobody can push out everyone else's by opening many. */
  const extra = () => {
    const counts = new Map<string | undefined, number>()
    for (const { person } of held.values())
      counts.set(person, (counts.get(person) ?? 0) + 1)
    for (const [id, { person }] of held)
      if (
        counts.get(person)! >
        Math.max(1, keep / (person === undefined ? 2 : 10))
      )
        return id
    return held.keys().next().value!
  }

  return async (body, person) => {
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
    if (!known || known.person !== person) {
      // an event of a surface that is gone was about something else
      const surface = await open({
        settings: body.settings,
        layout,
        person,
      })
      if (held.has(surface.id))
        throw new Error(
          "Two surfaces have one id, so one visitor would see the other's. Leave id out of createSurface.",
        )
      held.set(surface.id, {
        surface,
        layout,
        person,
        queue: Promise.resolve(),
        waiting: 0,
        done: new Set(),
      })
      if (held.size > keep) held.delete(extra())
      // a surface nobody knows any more may have been another person's too
      return [id === undefined ? surface.snapshot() : cleared(surface)]
    }
    if (known.waiting >= WAITING)
      throw new Error('Too many requests about one surface wait for an answer.')
    known.waiting++
    held.delete(id!)
    held.set(id!, known)
    const work = async () => {
      const { surface, done } = known
      const patches: Patch[] = []
      // the mount of an event with no `v` refuses style edits, so it gets the whole state
      const current = body.v === surface.v && !(event && event.v === undefined)
      const other = event?.surface !== undefined && event.surface !== id
      const stop = listen(surface, p => patches.push(p))
      try {
        // one that is refused now may fit later
        if (layout !== known.layout && surface.setLayout(layout).ok)
          known.layout = layout
        if (event && !other && !(event.id && done.has(event.id))) {
          if (event.id) done.add(event.id)
          if (done.size > 100) done.delete(done.values().next().value!)
          try {
            await onEvent(surface, event)
          } catch (e) {
            // it is not done: sent again, it runs again
            if (event.id) done.delete(event.id)
            throw e
          }
        }
      } finally {
        stop()
      }
      if (other) return [cleared(surface)]
      // the page drew another state than the one these start from, or the request after this one, which did not wait any longer, has the rest
      return current && (patches.at(-1)?.v ?? body.v) === surface.v
        ? patches
        : [surface.snapshot()]
    }
    return new Promise<Patch[]>((yes, no) => {
      known.queue = known.queue.then(async () => {
        let timer: ReturnType<typeof setTimeout>
        await Promise.race([
          // one that is stuck still counts, so that they do not pile up
          work()
            .then(yes, no)
            .finally(() => known.waiting--),
          new Promise(r => (timer = setTimeout(r, STUCK))),
        ])
        clearTimeout(timer!)
      })
    })
  }
}
