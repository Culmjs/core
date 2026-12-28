// The view side of an MCP Apps frame (apps.mdx, 2026-01-26): the mount, talking JSON-RPC 2.0 with the host over postMessage.
// Not a module of the package: `npm run gen:scripts` bundles it with the mount into FRAME_SOURCE (frameSource.ts).
// Kept minimal (owner ruling 5): no tool-input-partial (apps.mdx l.1120-1142: a view MUST NOT rely on partial arguments), no theme, no busy mark.
import { mountSurface } from './mountHost.ts'
import type { Patch } from './types.ts'

type Result = { isError?: boolean; structuredContent?: Patch }
const NOTE = 'ui/notifications/'
const TEARDOWN = 'ui/resource-teardown'
let next = 0
let dead = false
let ro: ResizeObserver | undefined
let lw: number | undefined
let lh: number | undefined
const waiting = new Map<number, (r: Result) => void>()
const post = (m: object) => parent.postMessage({ jsonrpc: '2.0', ...m }, '*')
const send = (method: string, params: object, reply?: (r: Result) => void) =>
  post(
    reply
      ? (waiting.set(++next, reply), { id: next, method, params })
      : { method, params },
  )
const draw = (r?: Result) =>
  !dead &&
  !r?.isError &&
  r?.structuredContent &&
  view.patch(r.structuredContent)
// the body's margin is a constructable sheet, not a <style> or style=: a host with style-src 'self' blocks both
const page = new CSSStyleSheet()
page.replaceSync('body{margin:0}')
document.adoptedStyleSheets = [page]
const view = mountSurface(
  document.body.appendChild(document.createElement('div')),
  {
    // every event leaves through the one app-only tool (mcpApps.ts MCP_APPS_ACTION_TOOL): an action name is never a tool name, a goTo never a ui/open-link
    onAction: event =>
      send(
        'tools/call',
        { name: 'culm_surface_event', arguments: { event } },
        draw,
      ),
    appear: document.body.getAttribute('data-appear') as 'fade',
  },
)
addEventListener('message', ({ source, data: m }) => {
  if (source !== parent || parent === window || m?.jsonrpc !== '2.0') return
  const { id, method } = m
  if (method === NOTE + 'tool-result') draw(m.params)
  else if (method === undefined) {
    // a response to one of ours: only responses carry no method; an error result is dropped
    const reply = waiting.get(id)
    waiting.delete(id)
    if (m.result) reply?.(m.result)
  } else if (id !== undefined) {
    // a host request: ping and ui/resource-teardown are answered; teardown disconnects and destroys first
    const end = method === TEARDOWN
    if (end) {
      dead = true
      ro?.disconnect()
      waiting.clear()
      view.destroy()
    }
    post(
      end || method === 'ping'
        ? { id, result: {} }
        : { id, error: { code: -32601, message: 'Method not found' } },
    )
  }
})
// the fields ext-apps 2.0.4's App sends; the version is its LATEST_PROTOCOL_VERSION
send(
  'ui/initialize',
  {
    appInfo: { name: 'culm-surface', version: '0.0.1-beta.10' },
    appCapabilities: {},
    protocolVersion: '2026-01-26',
  },
  () => {
    if (dead) return
    send(NOTE + 'initialized', {})
    const d = document.documentElement
    ;(ro = new ResizeObserver(() => {
      const width = d.scrollWidth
      // the body's: the root's is at least the frame's own height, so a frame the host sized never shrinks
      const height = document.body.scrollHeight
      // nothing is drawn yet: a host that did as told would close the frame
      if ((height || lh) && (width !== lw || height !== lh))
        send(NOTE + 'size-changed', {
          width: (lw = width),
          height: (lh = height),
        })
    })).observe(d)
  },
)
