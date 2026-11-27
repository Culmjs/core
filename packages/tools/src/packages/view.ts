import type { Registry } from '@culmjs/core'
import type { Files } from './facts.ts'
import type { PackageManifest } from './manifest.ts'

/**
 * Where a package stands against the project: `approved` (the bytes on disk are the bytes a person approved, and they pass the checks),
 * `unapproved` (nobody has approved it), `changed` (an approval exists for other bytes than the ones on disk) or `invalid` (approved, but
 * the files no longer pass the checks). Only `approved` is ever used.
 */
export type Status = 'approved' | 'unapproved' | 'changed' | 'invalid'

export type PackageState = {
  name: string
  version: string
  status: Status
  /** The fingerprint of the files on disk when the project was opened, and the one a person approved (if any). */
  current: string
  approved?: string
  /** Why a package is `changed` when its files could not be read at all. */
  why?: string
  /** An approved package only: its manifest and its files, read once, which the project loads from. */
  manifest?: PackageManifest
  files?: Files
  /** The live sources the package asks for, and how culm.json binds each to a source of the site. */
  asks: string[]
  sources: Record<string, string>
}

/**
 * What a registry knows of the packages of its project. The loader that built the registry sets it, so a load with that registry (the
 * project, the history store, a check of a written file) resolves `{ "use": "shop/price-table" }` the same way.
 */
const held = new WeakMap<Registry, ReadonlyMap<string, PackageState>>()
export const setPackages = (
  r: Registry,
  m: ReadonlyMap<string, PackageState>,
) => void held.set(r, m)
export const packagesOf = (r: Registry): ReadonlyMap<string, PackageState> =>
  held.get(r) ?? new Map()

/** `packages/<name>/<file>`: the package and the path inside it. */
export const packageFile = (path: string) => {
  const m = /^packages\/([^/]+)\/(.+)$/.exec(path)
  return m ? { name: m[1]!, file: m[2]! } : undefined
}

/** Why a package cannot be used yet, as a sentence that names the package and the command a person runs. */
export function notUsable(p: PackageState): string {
  const n = p.name
  if (p.status === 'unapproved')
    return `The package "${n}" is not approved, so it cannot be used. A person approves it with: culm approve ${n}`
  if (p.status === 'changed')
    return `The package "${n}" is not the one that was approved (approved ${p.approved}, now ${p.current || 'unreadable'}), so it cannot be used. A person approves what is there now with: culm approve ${n}`
  return `The package "${n}" no longer passes its checks, so it cannot be used; culm approve ${n} says why.`
}
