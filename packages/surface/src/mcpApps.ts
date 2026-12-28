// A surface as an MCP Apps view (apps.mdx, 2026-01-26): the UI resource that holds the frame document, and the one tool the view calls.
import { FRAME_SOURCE } from './frameSource.ts'

/** The only tool the view calls: every event of the surface, as `{ event }`. frameHost.ts holds the same name. */
export const MCP_APPS_ACTION_TOOL = 'culm_surface_event'

const text = { type: 'string' }
/** Which event it is, and the surface and state it was made on. */
const state = {
  id: text,
  surface: text,
  v: { type: 'integer', minimum: 0 },
  revision: { type: 'integer', minimum: 0 },
}

/** The action tool's definition. App-only (apps.mdx l.394-401): the host keeps it out of the model's tool list. */
export function mcpAppsActionTool() {
  return {
    name: MCP_APPS_ACTION_TOOL,
    description: 'An event from the surface the view draws.',
    inputSchema: {
      type: 'object',
      properties: {
        // one SurfaceEvent (types.ts)
        event: {
          oneOf: [
            {
              type: 'object',
              properties: {
                kind: { const: 'submit' },
                node: text,
                row: text,
                action: text,
                ...state,
                input: {
                  type: 'object',
                  additionalProperties: {
                    type: ['string', 'number', 'boolean'],
                  },
                },
              },
              required: ['kind', 'node', 'action', 'input'],
              additionalProperties: false,
            },
            {
              type: 'object',
              properties: {
                kind: { const: 'press' },
                node: text,
                row: text,
                action: text,
                value: text,
                ...state,
              },
              required: ['kind', 'node', 'action'],
              additionalProperties: false,
            },
            {
              type: 'object',
              properties: {
                kind: { const: 'change' },
                node: text,
                row: text,
                action: text,
                key: text,
                value: { type: ['string', 'number', 'boolean', 'null'] },
                ...state,
              },
              required: ['kind', 'node', 'action', 'value'],
              additionalProperties: false,
            },
            {
              type: 'object',
              properties: {
                kind: { const: 'state' },
                node: text,
                row: text,
                action: text,
                state: text,
                value: text,
                ...state,
              },
              required: ['kind', 'node', 'action', 'state', 'value'],
              additionalProperties: false,
            },
            {
              type: 'object',
              properties: {
                kind: { const: 'move' },
                node: text,
                row: text,
                action: text,
                after: text,
                before: text,
                ...state,
              },
              required: ['kind', 'node', 'row', 'action'],
              additionalProperties: false,
            },
            {
              type: 'object',
              properties: { kind: { const: 'goTo' }, href: text, ...state },
              required: ['kind', 'href'],
              additionalProperties: false,
            },
          ],
        },
      },
      required: ['event'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] as ['app'] } },
  }
}

const LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?'
const ORIGIN = new RegExp(
  `^https:\\/\\/(?:\\*\\.(?=${LABEL}\\.${LABEL}))?${LABEL}(?:\\.${LABEL})*(?::\\d{1,5})?$`,
)

/** This machine's own two names, on any port: a server under development has no certificate. Nothing else is taken over http. */
const LOCAL = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/

/** The UI resource: the frame document, and a policy that lets images and fonts load from `origin` (apps.mdx l.240-284; the default allows `img-src 'self' data:` only). */
export function mcpAppsResource(o: {
  origin: string
  /** How what a later answer adds comes in; left out, nothing moves. */
  appear?: 'fade' | 'rise'
}): {
  uri: string
  mimeType: 'text/html;profile=mcp-app'
  text: string
  _meta: { ui: { csp: { resourceDomains: string[] } } }
} {
  // the host writes it into the view's policy, so anything but a bare https host could widen that policy:
  // letters, digits, hyphens and dots, an optional port, and at most one leading `*.` in front of two or more labels, or this machine over http
  if (
    typeof o?.origin !== 'string' ||
    !(ORIGIN.test(o.origin) || LOCAL.test(o.origin)) ||
    !URL.canParse(o.origin)
  )
    throw new TypeError(
      `The origin must be an https origin with no path, such as https://example.com or https://*.example.com (http://localhost[:port] and http://127.0.0.1[:port] work while you develop), not ${String(JSON.stringify(o?.origin)).slice(0, 100)}.`,
    )
  if (o.appear !== undefined && !['fade', 'rise'].includes(o.appear))
    throw new TypeError('appear is "fade" or "rise".')
  return {
    uri: 'ui://culm/surface',
    mimeType: 'text/html;profile=mcp-app',
    text: o.appear
      ? FRAME_SOURCE.replace('<body>', `<body data-appear=${o.appear}>`)
      : FRAME_SOURCE,
    _meta: { ui: { csp: { resourceDomains: [o.origin] } } },
  }
}
