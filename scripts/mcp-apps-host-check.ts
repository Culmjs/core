// A small MCP server for trying a Culm surface as an MCP Apps view in a real host (Claude, ChatGPT, VS Code).
//   stdio (VS Code, Claude Desktop):  node --conditions=@culmjs/source --import tsx scripts/mcp-apps-host-check.ts
//   http  (hosts that need a URL):    node --conditions=@culmjs/source --import tsx scripts/mcp-apps-host-check.ts --http 3939
// The tool `show_surface` returns a surface and points at the view; the view's presses and form submits come back through the
// app-only tool `culm_surface_event`, and each answer is a full snapshot (the contract in docs/app/generative-ui.md). Logs go to stderr.
import { createServer } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import {
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server'
import { z } from 'zod'
import type { SurfaceOp } from '@culmjs/core'
import {
  MCP_APPS_ACTION_TOOL,
  mcpAppsActionTool,
  mcpAppsResource,
} from '../packages/surface/src/mcpApps.ts'
import type { SurfaceEvent } from '../packages/surface/src/index.ts'
import { make } from '../packages/surface/__tests__/kit.ts'

const log = (...a: unknown[]) => console.error('[culm-mcp-apps]', ...a)
const text = (id: string, t: string, level?: string) => ({
  id,
  kind: 'text',
  props: { ...(level && { level }), runs: [{ text: t }] },
})
const START = [
  {
    op: 'add',
    parent: 'homeroot',
    index: 0,
    node: text('title', 'Culm surface in an MCP Apps view', 'h1'),
  },
  {
    op: 'add',
    parent: 'homeroot',
    index: 1,
    node: text('status', 'Press the button or send the form.'),
  },
  {
    op: 'add',
    parent: 'homeroot',
    index: 2,
    node: { id: 'ping', kind: 'button', props: { label: 'Press me' } },
  },
  {
    op: 'setAction',
    id: 'ping',
    action: { name: 'ping', description: 'A press' },
  },
  {
    op: 'add',
    parent: 'homeroot',
    index: 3,
    node: {
      id: 'form',
      kind: 'form',
      children: [
        {
          id: 'who',
          kind: 'field',
          props: { name: 'name', key: 'who', label: 'Your name' },
        },
        { id: 'send', kind: 'button', props: { label: 'Send' } },
      ],
    },
  },
  {
    op: 'setAction',
    id: 'form',
    action: { name: 'send', description: 'Send the name' },
  },
] as SurfaceOp[]

function build() {
  const surface = make({ id: 'hostcheck' })
  const tree = { page: 'home' as const }
  const first = surface.apply(START.map(o => ({ ...o, tree })) as SurfaceOp[])
  if (!first.ok)
    throw new Error(
      `the start surface was refused: ${JSON.stringify(first.problems)}`,
    )
  let presses = 0
  const answer = (note: string) => ({
    content: [{ type: 'text' as const, text: note }],
    structuredContent: surface.snapshot() as unknown as Record<string, unknown>,
  })
  const server = new McpServer({
    name: 'culm-mcp-apps-host-check',
    version: '0.0.0',
  })
  const uri = 'ui://culm/surface'
  const origin = process.env.CULM_ORIGIN ?? 'https://example.com'

  registerAppTool(
    server,
    'show_surface',
    {
      title: 'Show the Culm surface',
      description:
        'Shows an interactive Culm surface with a button and a form.',
      inputSchema: {},
      _meta: { ui: { resourceUri: uri } },
    },
    async () => answer('A Culm surface with a button and a form is shown.'),
  )
  registerAppTool(
    server,
    MCP_APPS_ACTION_TOOL,
    {
      title: 'Culm surface event',
      description: mcpAppsActionTool().description,
      inputSchema: { event: z.any() },
      _meta: mcpAppsActionTool()._meta,
    },
    async (args: { event?: unknown }) => {
      const e = args.event as Partial<SurfaceEvent> | undefined
      log('event', JSON.stringify(e))
      let said = 'Event not understood.'
      if (e?.kind === 'press' && e.action === 'ping')
        said = `Pressed ${++presses} time${presses === 1 ? '' : 's'}.`
      else if (e?.kind === 'submit' && e.action === 'send')
        said = `Sent: ${String(e.input?.who ?? '').slice(0, 80) || '(nothing)'}`
      else if (e?.kind === 'goTo') said = 'A link was followed.'
      const r = surface.apply([
        { op: 'setText', id: 'status', text: said, tree },
      ])
      if (!r.ok) log('refused', JSON.stringify(r.problems))
      return answer(said)
    },
  )
  const view = mcpAppsResource({ origin })
  registerAppResource(server, 'Culm surface', uri, {}, async () => ({
    contents: [
      { uri, mimeType: view.mimeType, text: view.text, _meta: view._meta },
    ],
  }))
  return server
}

const http = process.argv.indexOf('--http')
if (http < 0) {
  await build().connect(new StdioServerTransport())
  log('stdio server ready')
} else {
  const port = Number(process.argv[http + 1] ?? 3939)
  createServer(async (req, res) => {
    if (req.url !== '/mcp') return void res.writeHead(404).end()
    const server = build()
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    })
    res.on('close', () => void transport.close())
    await server.connect(transport)
    const body = await new Promise<string>(ok => {
      let b = ''
      req.on('data', c => (b += c))
      req.on('end', () => ok(b))
    })
    await transport.handleRequest(req, res, body ? JSON.parse(body) : undefined)
  }).listen(port, '127.0.0.1', () =>
    log(
      `http server on http://127.0.0.1:${port}/mcp (stateless; one surface per request, so presses count from 0 each time)`,
    ),
  )
}
