import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isObj } from '../shared.ts'
import { writeAtomic } from '../folder/store.ts'
import type { Facts } from './facts.ts'

export const LOCK_FILE = 'culm.lock.json'

/**
 * What the project knows of each package it holds. `approved` is a person's: only `culm approve` writes it (Task 10), `add` never
 * does, and an update carries the old one over as it was, so it names the old fingerprint and no longer matches.
 */
export type LockEntry = {
  from: string
  version: string
  fingerprint: string
  files: Record<string, string>
  facts: Facts
  approved?: { fingerprint: string; at: string }
}
export type Lock = { packages: Record<string, LockEntry> }

const entryOk = (e: unknown) =>
  isObj(e) &&
  typeof e.from === 'string' &&
  typeof e.version === 'string' &&
  typeof e.fingerprint === 'string' &&
  isObj(e.files) &&
  isObj(e.facts) &&
  (e.approved === undefined ||
    (isObj(e.approved) &&
      typeof e.approved.fingerprint === 'string' &&
      typeof e.approved.at === 'string'))

/** The lock of a project folder: empty when there is none. A lock that does not parse, or is not a lock, is an error and is never replaced. */
export async function readLock(dir: string): Promise<Lock> {
  let text: string
  try {
    text = await readFile(join(dir, LOCK_FILE), 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { packages: {} }
    throw e
  }
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch (e) {
    throw new Error(
      `${LOCK_FILE} is not valid JSON (${e instanceof Error ? e.message : String(e)}); fix or remove it.`,
    )
  }
  if (
    !isObj(v) ||
    !isObj(v.packages) ||
    !Object.values(v.packages).every(entryOk)
  )
    throw new Error(
      `${LOCK_FILE} is not a lock file: it holds { "packages": { name: { from, version, fingerprint, files, facts } } }.`,
    )
  return v as unknown as Lock
}

/** Writes the lock whole, in name order, through a temporary file and a rename. */
export async function writeLock(dir: string, lock: Lock): Promise<void> {
  const packages = Object.fromEntries(
    Object.entries(lock.packages).sort(([a], [b]) => (a < b ? -1 : 1)),
  )
  await writeAtomic(
    dir,
    LOCK_FILE,
    `${JSON.stringify({ ...lock, packages }, null, 2)}\n`,
  )
}
