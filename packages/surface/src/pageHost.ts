// The module of an island that holds a surface in a Culm page. It ships as `page.js`, made by `npm run gen:scripts` with the mount in it.
import { mountSurface } from './mountHost.ts'
import type { Patch, SurfaceEvent } from './types.ts'

type Settings = Record<string, unknown>
type Ctx = {
  load(source: string, send: object): Promise<unknown[]>
  on(event: 'size', listener: () => void): void
  size: { w: number }
}
/** Tried once for this file: a later file has another address. */
const RELOADED = 'culm-reload ' + import.meta.url

/**
 * The page has an older module than its server: a new page has the new one. Once in a tab, so an answer no module can draw does not reload
 * for ever; with storage blocked, not at all.
 */
const reload = () => {
  try {
    if (sessionStorage.getItem(RELOADED)) return
    sessionStorage.setItem(RELOADED, '1')
    location.reload()
  } catch {
    /* storage blocked */
  }
}

export default async function mount(
  el: HTMLElement,
  settings: Settings,
  ctx: Ctx,
) {
  // the loader lists exactly one
  const source = el.getAttribute('data-i-src')!
  const host = document.createElement('div')
  const line = document.createElement('div')
  line.setAttribute('role', 'status')
  const site = el.closest('.s-site')!
  const layout = () =>
    ctx.size.w < 600 ? 'phone' : ctx.size.w < 900 ? 'tablet' : 'desktop'
  let at: { surface?: string; v?: number } = {}
  let shown = layout()
  let gone = false
  let queue: Promise<unknown> = Promise.resolve()

  /** One request at a time, so each says what the answer before it drew. */
  const ask = (event?: SurfaceEvent) => {
    const now = queue.then(async () => {
      if (gone) return
      shown = layout()
      const patches = (await ctx.load(source, {
        settings,
        layout: shown,
        ...at,
        event,
      })) as Patch[]
      if (gone) return
      for (const p of patches) {
        let drawn
        try {
          drawn = view.patch(p)
        } catch (e) {
          reload()
          throw e
        }
        if (!drawn) throw Error('A patch is missing.')
        at = { surface: p.surface, v: p.v }
      }
      line.textContent = ''
    })
    queue = now.catch(() => {})
    return now
  }
  /** Whether the server answered. */
  const send = (event?: SurfaceEvent) =>
    ask(event).then(
      () => true,
      () => {
        // the next answer is a full state
        at.v = 0
        line.textContent =
          (settings.failed as string) ||
          'This part of the page could not reach the server. Try again.'
        return false
      },
    )

  const view = mountSurface(host, {
    onAction(e) {
      if (e.kind !== 'goTo') return void send(e)
      // as a click on a link of the page, which may change the page in place
      const a = document.createElement('a')
      a.href = e.href
      el.append(a)
      a.click()
      a.remove()
    },
  })
  const follow = () =>
    view.setScheme(
      (/s-scheme-(light|dark)/.exec(site.className)?.[1] ?? 'auto') as 'auto',
    )
  // the children stay until there is something to show in their place, and for good if there never is
  try {
    await ask()
  } catch (e) {
    view.destroy()
    throw e
  }
  follow()
  el.replaceChildren(host, line)
  const watch = new MutationObserver(follow)
  watch.observe(site, { attributeFilter: ['class'] })
  ctx.on('size', () => {
    // a hidden island has no width
    if (ctx.size.w && layout() !== shown) void send()
  })
  return () => {
    gone = true
    watch.disconnect()
    view.destroy()
  }
}
