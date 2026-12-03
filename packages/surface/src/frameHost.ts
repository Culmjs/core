// The view side of an MCP Apps frame (apps.mdx, 2026-01-26): the mount, talking JSON-RPC 2.0 with the host over postMessage.
// Not a module of the package: `npm run gen:scripts` bundles it with the mount into FRAME_SOURCE (frameSource.ts).
// Kept minimal (owner ruling 5): no tool-input-partial (apps.mdx l.1120-1142: a view MUST NOT rely on partial arguments), no theme, no busy mark.
import { mountSurface } from './mountHost.ts'
import type { Patch } from './types.ts'

type Result = { structuredContent?: Patch }
let next = 0
const waiting = new Map<number, (r: Result) => void>()
const post = (m: object) => parent.postMessage({ jsonrpc: '2.0', ...m }, '*')
const send = (method: string, params: object, reply?: (r: Result) => void) =>
  post(
    reply
      ? (waiting.set(++next, reply), { id: next, method, params })
      : { method, params },
  )
const draw = (r?: Result) =>
  r?.structuredContent && view.patch(r.structuredContent)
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
  },
)
addEventListener('message', ({ source, data: m }) => {
  if (source !== parent || m?.jsonrpc !== '2.0') return
  const { id, method } = m
  if (method === 'ui/notifications/tool-result') draw(m.params)
  else if (method === undefined) {
    // a response to one of ours: only responses carry no method; an error result is dropped
    const reply = waiting.get(id)
    waiting.delete(id)
    if (m.result) reply?.(m.result)
  } else if (id !== undefined) {
    // a host request: ping and ui/resource-teardown are answered; teardown destroys the view first
    if (method === 'ui/resource-teardown') view.destroy()
    post(
      method === 'ping' || method === 'ui/resource-teardown'
        ? { id, result: {} }
        : { id, error: { code: -32601, message: 'Method not found' } },
    )
  }
})
// the fields ext-apps 2.0.4's App sends; the version is its LATEST_PROTOCOL_VERSION
send(
  'ui/initialize',
  {
    appInfo: { name: 'culm-surface', version: '0.0.0' },
    appCapabilities: {},
    protocolVersion: '2026-01-26',
  },
  () => {
    send('ui/notifications/initialized', {})
    const d = document.documentElement
    new ResizeObserver(() =>
      send('ui/notifications/size-changed', {
        width: d.scrollWidth,
        height: d.scrollHeight,
      }),
    ).observe(d)
  },
)
