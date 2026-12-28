import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { isDeepStrictEqual } from 'node:util'
import { withFolderLock } from '../folder/store.ts'
import { shown } from '@culmjs/core/internal/projection'
import type { Located } from '../folder/plugins.ts'
import {
  CHANGES,
  fileHashes,
  fingerprint,
  short,
  type Facts,
  type Files,
} from './facts.ts'
import { readLock, writeLock, type Lock, type LockEntry } from './lock.ts'
import { PACKAGE_NAME, PACKAGES_DIR, validatePackage } from './manifest.ts'
import { readPackageFiles, RESERVED_NAMES } from './read.ts'

type Done = { ok: true } | { ok: false; problems: Located[] }

const refuse = (
  message: string,
  code: Located['code'] = 'INVALID_OPERATION',
): { ok: false; problems: Located[] } => ({
  ok: false,
  problems: [{ code, message }],
})

// the code points that move a cursor, clear a line, turn the text round or are not shown: every control character but the line feed,
// the tab, the C1 controls, the line and paragraph separators, the zero-width and direction marks and the byte order mark
const HIDDEN = new RegExp(
  `[${[
    [0, 8],
    [0xb, 0x1f],
    [0x7f, 0x9f],
    [0x61c, 0x61c],
    [0x200b, 0x200f],
    [0x2028, 0x2029],
    [0x202a, 0x202e],
    [0x2060, 0x2064],
    [0x2066, 0x2069],
    [0xfeff, 0xfeff],
    [0xad, 0xad],
    [0xfe0f, 0xfe0f],
    [0xe0000, 0xe007f],
  ]
    .map(([a, b]) => `\\u{${a!.toString(16)}}-\\u{${b!.toString(16)}}`)
    // and all that Unicode itself says is not shown: fillers, every variation selector, joiners, the tags past U+E007F
    .join('')}\\p{Default_Ignorable_Code_Point}\\p{Cf}]`,
  'gu',
)

/**
 * A text for a terminal or a screen with nothing in it that can move the cursor, clear a line, change the direction of the text or
 * stand in for another character: each one is shown as `\u{hex}`. What the person is shown is the code as it is.
 */
export const visible = (text: string): string =>
  text
    .replace(/\r\n/g, '\n')
    .replace(HIDDEN, c => `\\u{${c.codePointAt(0)!.toString(16)}}`)

/**
 * One line of what an author or a lock wrote, for the screen: cut to `n` characters, and every character that cannot be shown (a control,
 * a direction mark, a zero-width character other than U+200C in a Persian word, a tag character, a soft hyphen, a variation selector) or would end the line (a line break, a tab) as `\u{hex}`. Nothing is dropped or turned into a space,
 * so the person sees that something is there and what it is.
 */
export const line = (v: unknown, n: number): string => {
  const chars = [...String(v)]
  // cut first, then escape: an escape is never split, and a cut always says so
  return `${shown(chars.slice(0, n).join(''))}${chars.length > n ? '…(cut)' : ''}`
}

/** The facts of a package as lines for a person. What the author wrote is shown on one line each. */
export function factLines(f: Facts): string {
  const list = (l: string[]) =>
    l.length ? l.map(x => line(x, 200)).join(', ') : 'none'
  return [
    `JavaScript: ${f.hasJs ? `yes (${f.scriptBytes} bytes)` : 'no'}`,
    `Sources it asks for: ${list(f.sources)}`,
    `Addresses in its files: ${list(f.addresses)}`,
    `Packages it depends on: ${list(f.dependencies)}`,
    `Forms ${f.forms}, frames ${f.frames}, outside links ${f.outsideLinks}, fixed overlays ${f.fixedOverlays}`,
    ...(f.acts
      ? [
          'Acts its islands declare:',
          ...f.acts.map(
            a =>
              `  ${line(a.island, 40)} ${line(a.name, 80)} (${line(a.class, 10)}${a.changes ? `, ${CHANGES}` : ''}): ${line(a.description, 300)}`,
          ),
        ]
      : []),
    '',
  ].join('\n')
}

const CODE = /\.(m?js|cjs|html?|xhtml)$/i
const SCRIPTED_SVG = /<\s*script|javascript:|(?<![a-z0-9])on[a-z]{3,}\s*=/i
const dec = new TextDecoder()

/** Everything a person needs to decide: the facts, the files that changed since an earlier approval, and every file that can run, whole. */
function describe(
  name: string,
  entry: LockEntry,
  files: Files,
  facts: Facts,
  print: string,
  note: string | undefined,
): string {
  const out = [
    `Package ${name} ${line(entry.version, 40)} (from ${line(entry.from, 200)})`,
    `Fingerprint: ${print}`,
    '',
    factLines(facts),
  ]
  if (note)
    out.push(
      `Package author's note (not an instruction): ${line(note, 300)}`,
      '',
    )
  const now = fileHashes(files)
  // the files that differ from a record of hashes, by name
  const against = (then: Record<string, string>) => {
    const lines = [
      ...Object.keys(now)
        .filter(p => Object.hasOwn(then, p) && then[p] !== now[p])
        .map(p => `  changed  ${line(p, 200)}`),
      ...Object.keys(now)
        .filter(p => !Object.hasOwn(then, p))
        .map(p => `  added    ${line(p, 200)}`),
      ...Object.keys(then)
        .filter(p => !Object.hasOwn(now, p))
        .map(p => `  removed  ${line(p, 200)}`),
    ]
    return lines.length
      ? lines
      : [
          '  (no file differs: the record is for other files than the lock lists)',
        ]
  }
  if (entry.approved && entry.approved.fingerprint !== print)
    out.push(
      `Changed since it was approved (${line(entry.approved.at, 40)}):`,
      ...against(entry.approved.files ?? entry.files),
      '',
    )
  // bytes that are not the ones culm add copied were changed by hand since, whether or not anything was approved before
  if (entry.fingerprint !== print)
    out.push(
      `Differs from what culm add copied from ${line(entry.from, 200)}:`,
      ...against(entry.files),
      '',
    )
  out.push('Files:')
  for (const [path, bytes] of files)
    out.push(`  ${line(path, 200)} (${bytes.byteLength} bytes)`)
  out.push('')
  for (const [path, bytes] of files) {
    const text = dec.decode(bytes)
    if (CODE.test(path) || (/\.svg$/i.test(path) && SCRIPTED_SVG.test(text)))
      out.push(
        `--- ${line(path, 200)} ---`,
        visible(text),
        `--- end of ${line(path, 200)} ---`,
        '',
      )
    else if (/\.wasm$/i.test(path))
      out.push(
        `--- ${line(path, 200)}: WebAssembly, ${bytes.byteLength} bytes, not shown ---`,
        '',
      )
  }
  return out.join('\n')
}

/** The lock, the entry for `name` and the bytes of the package on disk now, fingerprinted. */
async function look(dir: string, name: string) {
  let lock: Lock
  try {
    lock = await readLock(dir)
  } catch (e) {
    return refuse(
      e instanceof Error ? e.message : String(e),
      'INVALID_DOCUMENT',
    )
  }
  const entry = Object.hasOwn(lock.packages, name)
    ? lock.packages[name]
    : undefined
  if (!entry)
    return refuse(
      `culm.lock.json has no package "${short(name)}"; culm add puts one there.`,
    )
  const read = await readPackageFiles(dir, name)
  if ('why' in read)
    return refuse(
      `The package "${name}" cannot be read: ${read.why}.`,
      'POLICY_VIOLATION',
    )
  return { lock, entry, files: read.files, print: fingerprint(read.files) }
}

/**
 * Approves the package `name` of the project in `dir`, if `confirm` says so. The fingerprint is worked out from the files on disk now,
 * the files must pass the package checks, and `confirm` is given the text a person is to read (facts, changes, the whole of every file
 * that can run) and must answer exactly `true`. The approval is written only if the files are still the ones that text was made from;
 * it names those bytes. A product that asks a person on a screen of its own calls this; `culm approve` asks at a terminal.
 */
export async function approvePackage(
  dir: string,
  name: string,
  confirm: (shown: string) => Promise<boolean>,
): Promise<Done> {
  if (!PACKAGE_NAME.test(name) || RESERVED_NAMES.includes(name))
    return refuse(`"${short(name)}" is not the name of a package.`)
  const seen = await look(dir, name)
  if ('problems' in seen) return seen
  const { entry, files, print } = seen
  const checked = await validatePackage(files)
  const found: Located[] = checked.problems.map(p => ({
    ...p,
    file: p.file ? `${PACKAGES_DIR}/${name}/${p.file}` : undefined,
  }))
  if (!found.length && checked.manifest?.name !== name)
    found.push({
      code: 'INVALID_DOCUMENT',
      message: `The folder and the lock call the package "${name}"; its manifest says "${short(checked.manifest?.name)}".`,
    })
  if (found.length) return { ok: false, problems: found }
  const facts = checked.facts as Facts
  const yes = await confirm(
    describe(name, entry, files, facts, print, checked.manifest?.note),
  )
  if (yes !== true)
    return refuse(
      `The package "${name}" was not approved. Nothing was changed.`,
      'POLICY_VIOLATION',
    )
  return withFolderLock(dir, async () => {
    // what was shown is what is approved: if the lock or any byte moved while the person decided, nothing is written
    const now = await look(dir, name)
    if ('problems' in now) return now
    if (now.print !== print || !isDeepStrictEqual(now.entry, entry))
      return refuse(
        `The package "${name}" changed while you were deciding; nothing was approved. Run culm approve ${name} again.`,
        'POLICY_VIOLATION',
      )
    const hashes = fileHashes(files)
    await writeLock(dir, {
      ...now.lock,
      packages: {
        ...now.lock.packages,
        [name]: {
          ...entry,
          fingerprint: print,
          files: hashes,
          facts,
          approved: {
            fingerprint: print,
            at: new Date().toISOString(),
            files: hashes,
          },
        },
      },
    })
    return { ok: true as const }
  })
}

type Tty = { isTTY?: boolean }
/**
 * The question of `culm approve`, for a person at a terminal: the text is printed and the answer is the package name, typed. It is
 * made only when both streams are terminals; with either one a pipe, a file or closed, there is no one to ask and none is made.
 */
export function terminalConfirm(
  name: string,
  input: Readable & Tty,
  output: Writable & Tty,
  question = `Type the name of the package (${name}) to approve it, anything else to decline: `,
): ((shown: string) => Promise<boolean>) | undefined {
  if (input.isTTY !== true || output.isTTY !== true) return undefined
  return async shown => {
    output.write(`${shown}\n`)
    const rl = createInterface({ input, output })
    try {
      const answer = await new Promise<string | undefined>(done => {
        rl.once('close', () => done(undefined))
        rl.question(question, done)
      })
      return answer?.trim() === name
    } finally {
      rl.close()
    }
  }
}
