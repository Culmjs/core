import type { MigrationStep, Problem } from '../document/index.ts'

// Version 2 adds `toolScript`, the tool table's keys, the two marks and the page
// markup a tool script reads.
export const API_VERSION = 2

export type Declaration = {
  name: string
  version: number
  api: number[]
  runs: ('load' | 'edit' | 'build' | 'browser')[]
  trust: 'declarative' | 'in-page' | 'framed'
  migrations?: MigrationStep[]
}

const bad = (message: string, path: string): Problem => ({
  code: 'INVALID_DOCUMENT',
  message,
  path,
})

// what a plug-in wrote is not turned into text unless it is a number, and the list is cut
const declared = (api: unknown[]) =>
  [
    ...api.slice(0, 8).map(v => (typeof v === 'number' ? v : '?')),
    ...(api.length > 8 ? ['...'] : []),
  ].join(', ')

export function checkDeclaration(d: Declaration): Problem[] {
  const x = (d ?? {}) as Partial<Declaration>
  const out: Problem[] = []
  if (typeof x.name !== 'string' || !x.name.trim())
    out.push(bad('Plug-in name must be a non-empty string.', 'name'))
  if (!Number.isInteger(x.version) || (x.version as number) < 1)
    out.push(bad('Plug-in version must be a positive integer.', 'version'))
  if (!Array.isArray(x.api))
    out.push(bad('Plug-in api must be a list of version numbers.', 'api'))
  else if (!x.api.includes(API_VERSION))
    out.push({
      code: 'POLICY_VIOLATION',
      message: `Plug-in was not built for API version ${API_VERSION}; it declares [${declared(x.api)}].`,
      path: 'api',
    })
  return out
}
