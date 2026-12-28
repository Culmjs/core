import type { Plugin } from '@culmjs/core'
import { AGENT_SOURCE, MORE_SOURCE } from './agentSource.ts'

/** Experimental. Supplies the script that offers a page's declared tools to the browser. */
const plugin: Plugin = {
  name: 'webmcp',
  version: 1,
  api: [2],
  runs: ['build', 'browser'],
  trust: 'in-page',
  toolScript: { code: AGENT_SOURCE, more: MORE_SOURCE, table: 2 },
}

export default plugin
