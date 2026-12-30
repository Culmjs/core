// The module of an island that holds a surface in a Culm page. It ships as `page.js`, made by `npm run gen:scripts` with the mount in it.
import type { SurfaceView } from './mount.js'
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

/** With no answer after this long the page says so, and the visitor may press again. */
const WAIT = 30_000
/** What a visitor wrote or chose is still in its field when an answer fails, so it is sent again; a press is theirs to make again. */
const stands = (e?: SurfaceEvent) => e?.kind === 'change' || e?.kind === 'state'
/** What was done, whenever it was. */
const deed = (e: SurfaceEvent) =>
  JSON.stringify({ ...e, id: 0, v: 0, revision: 0 })

export default function mount(el: HTMLElement, settings: Settings, ctx: Ctx) {
  // the loader lists exactly one
  const source = el.getAttribute('data-i-src')!
  const fallback = [...el.childNodes]
  const high = el.style.minHeight
  const layout = () =>
    ctx.size.w < 600 ? 'phone' : ctx.size.w < 900 ? 'tablet' : 'desktop'

  /** The surface of one person: `leave` when its island goes, `end` when the person does. */
  const start = () => {
    const host = document.createElement('div')
    const line = document.createElement('div')
    line.setAttribute('role', 'status')
    let at: { surface?: string; v?: number } = {}
    let shown = layout()
    let drawn = false
    let over = false
    let ended = false
    // the visitor typed or pressed something on this surface
    let did = false
    host.oninput = () => void (did = true)
    let busy = true
    let waiting: (SurfaceEvent | undefined)[] = []
    // sent, with no answer: the same press again is the same event, which the server may have done
    let lost: SurfaceEvent | undefined
    const tried = new Set<string | undefined>()

    /**
     * For the script of tools, which a page loads before the islands: the view when it is drawn and when another surface takes its place, and none
     * when it goes. The view of the next surface is the same object, so whoever makes tools of a surface drops all its old ones each time it hears this,
     * before it makes new ones. On `document`, as an island that has left the page has nothing above it. `asks`, for the script of this package alone:
     * whether a request is on its way, the events that wait for their answer, and the ids of those that were answered or are on their way.
     */
    const tell = (view?: SurfaceView) =>
      document.dispatchEvent(
        new CustomEvent('culm:surface', {
          detail: { el, view, asks: () => [busy, waiting, tried] },
        }),
      )

    const ask = async (event?: SurfaceEvent) => {
      shown = layout()
      let timer: ReturnType<typeof setTimeout>
      const patches = (await Promise.race([
        ctx.load(source, { settings, layout: shown, ...at, event }),
        new Promise((_, no) => (timer = setTimeout(no, WAIT))),
      ]).finally(() => clearTimeout(timer))) as Patch[]
      if (over) return
      const was = at.surface
      for (const p of patches) {
        let took
        try {
          took = view.patch(p)
        } catch (e) {
          reload()
          throw e
        }
        if (!took) throw Error('A patch is missing.')
        const other = at.surface && at.surface !== p.surface
        at = { surface: p.surface, v: p.v }
        if (other) tell(view)
      }
      if (!at.surface) throw Error('Nothing is drawn.')
      const again =
        (settings.restarted as string) ||
        'This part of the page had to start again. Nothing was sent. Please type it again.'
      if (did && was !== at.surface) {
        line.textContent = again
        did = false
      }
      // an answer to a new width is none to what the visitor did
      else if (event || line.textContent !== again) line.textContent = ''
    }
    /** One request at a time, so each says what the answer before it drew. */
    const send = async (event?: SurfaceEvent) => {
      did ||= !!event
      if (event && lost && deed(event) === deed(lost)) event.id = lost.id
      waiting.push(event)
      await run()
    }
    const run = async () => {
      if (busy) return
      busy = true
      while (waiting.length) {
        const e = waiting[0]
        // made on a surface that another has taken the place of
        if (e && e.surface !== at.surface) {
          waiting.shift()
          continue
        }
        tried.add(e?.id)
        try {
          await ask(e)
          lost = undefined
          waiting.shift()
        } catch (why) {
          // whoever this was is signed out for the server
          if (!over && (why as { s?: number } | undefined)?.s === 401)
            return end()
          // the next answer is a full state
          at.v = 0
          line.textContent =
            (settings.failed as string) ||
            'This part of the page could not reach the server. Try again.'
          lost = waiting.find(x => x && !stands(x) && tried.has(x.id)) ?? lost
          // lost, or to be sent again
          for (const x of waiting) tried.delete(x?.id)
          waiting = waiting.filter(stands)
          if (!over) break
          // no answer will be drawn: each is tried once, and then it is lost
          waiting = waiting.filter(x => x !== e)
        }
      }
      busy = false
    }

    const view = mountSurface(host, {
      onAction(e) {
        if (ended) return
        if (e.kind !== 'goTo') return void send(e)
        // as a click on a link of the page, which may change the page in place
        const a = document.createElement('a')
        a.href = e.href
        el.append(a)
        a.click()
        a.remove()
      },
    })
    const leave = () => {
      // what was typed last is told now, and what waits is still sent
      view.destroy()
      over = true
      void run()
      tell()
    }
    // the children stay until there is something to show in their place, and for good if there never is
    ask().then(
      () => {
        busy = false
        if (over) return
        drawn = true
        el.style.minHeight = high
        el.replaceChildren(host, line)
        follow()
        tell(view)
      },
      () => {
        if (over) return
        leave()
        // the height kept for the surface is let go
        el.style.minHeight = '0'
      },
    )
    const end = () => {
      ended = true
      waiting = []
      leave()
      el.replaceChildren(...fallback)
    }
    return {
      leave,
      end,
      follow: (scheme: 'auto') => view.setScheme(scheme),
      resize() {
        // a hidden island has no width
        if (drawn && ctx.size.w && layout() !== shown) void send()
      },
    }
  }

  let now: ReturnType<typeof start>
  const watch = new MutationObserver(() => follow())
  /** The light or dark of the page, whose root another page may have replaced. */
  const follow = () => {
    const site = el.closest('.s-site')
    if (!site) return
    watch.disconnect()
    watch.observe(site, { attributeFilter: ['class'] })
    now.follow(
      (/s-scheme-(light|dark)/.exec(site.className)?.[1] ?? 'auto') as 'auto',
    )
  }

  // the sign-in keys that go to this server: the live script marks <html> each time one changes, also from one person's to another's
  const live = JSON.parse(
    document.getElementById('culm-live')!.textContent!,
  ) as {
    s: Record<string, unknown[]>
    v: Record<string, unknown[]>
  }
  const keys = Object.entries(live.v).filter(
    ([, v]) => v[3] && v[3] === live.s[source]![0],
  )
  /** The keys as the browser keeps them, which another page of the tab may have changed. */
  const kept = () =>
    JSON.stringify(
      keys.map(([n, v]) => {
        try {
          return (
            v[2] === 'tab'
              ? sessionStorage
              : v[2] === 'visits'
                ? localStorage
                : null
          )?.getItem('culm-v-' + n)
        } catch {
          return // storage blocked
        }
      }),
    )
  let mine = kept()
  now = start()
  const person = new MutationObserver(() => {
    mine = kept()
    now.end()
    now = start()
  })
  if (keys.length)
    person.observe(document.documentElement, {
      attributeFilter: keys.map(([n]) => 'data-v-' + n),
    })
  const back = (e: PageTransitionEvent) => {
    // the page was kept as it was left, with its keys: only a new one has those of now
    if (!e.persisted || kept() === mine) return
    now.end()
    location.reload()
  }
  addEventListener('pageshow', back)
  document.addEventListener('culm:nav', follow)
  ctx.on('size', () => now.resize())
  return () => {
    watch.disconnect()
    person.disconnect()
    removeEventListener('pageshow', back)
    document.removeEventListener('culm:nav', follow)
    now.leave()
  }
}
