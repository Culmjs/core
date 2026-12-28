import { whenDecls } from '../document/layers.ts'
import type { Layout, Node, SiteDocument } from '../document/index.ts'
import type { Registry } from '../registry/index.ts'
import { shownOn, styleHidden } from '../document/visibility.ts'
import { WIDTH_OF } from './checks.ts'
import { unrolledTrees } from './unrolled.ts'
import type { Cell, Finding, FindingStatus, Profile, Report } from './types.ts'

export const MEASURE_PROFILE = 1

type PerPage = {
  page: string
  findings: Finding[]
  measured: Cell[]
  incomplete: Report['incomplete']
  blocked: string[]
  skipped: string[]
}

export function buildReport(
  revision: number,
  identity: string,
  profile: Profile & { browser: string },
  perPage: PerPage[],
  plugins: { name: string; version: number }[] = [],
): Report {
  return {
    revision,
    build: identity,
    profile: profile.version,
    browser: profile.browser,
    findings: perPage.flatMap(p => p.findings),
    measured: perPage.flatMap(p => p.measured),
    incomplete: perPage.flatMap(p => p.incomplete),
    blocked: [...new Set(perPage.flatMap(p => p.blocked))],
    skipped: [...new Set(perPage.flatMap(p => p.skipped))],
    // left out when none ran, so a site without measure plug-ins has the report it had before them
    ...(plugins.length ? { plugins } : {}),
  }
}

/** The state a cell or a finding was measured in. */
const stateOf = (c: { state?: string }) => c.state ?? 'default'
const same = (a: Partial<Cell>, b: Cell) =>
  (['page', 'width', 'theme', 'dir'] as const).every(
    k => a[k] === undefined || a[k] === b[k],
  )

/** Hidden at a layout/scheme: by `hide` (tablet follows desktop) or by style `hidden` (unless a `when` state or an `atWidth` entry reveals it). */
const hiddenAt = (n: Node, layout: Layout, dark = false) =>
  !shownOn(n, layout) ||
  (!n.style?.when?.some(x =>
    whenDecls(x).some(([, d]) => d.hidden === false),
  ) &&
    !n.style?.atWidth?.some(x => x.decl?.hidden === false) &&
    styleHidden(n.style, layout, dark))

/** Each node of the page, header and footer (after instances are unrolled) not hidden at `layout` and scheme, itself or through an ancestor. */
function observable(
  doc: SiteDocument,
  page: string,
  layout: Layout,
  dark = false,
  registry?: Registry,
) {
  const seen = new Set<string>()
  const go = (n: Node, hidden: boolean) => {
    const h = hidden || hiddenAt(n, layout, dark)
    if (!h) seen.add(n.id)
    for (const k of n.children ?? []) go(k, h)
  }
  for (const r of unrolledTrees(doc, page, registry)) go(r, false)
  return seen
}

const layoutOf = (width: number): Layout =>
  (Object.keys(WIDTH_OF) as Layout[]).find(l => WIDTH_OF[l] === width) ??
  'desktop'

/**
 * Each earlier finding gets the first status that applies: unchecked (its cell is absent or incomplete in `after`),
 * unless it is a compile problem of a page that was compiled again, unobservable (every node of it is gone or hidden at its width), present (same key in `after`), fixed. A finding of another state
 * than the opening one is unchecked rather than fixed when that state was not measured again; its key does not say the state.
 * A plug-in finding (its check has a `.`) is unchecked rather than fixed when the two reports ran different measure plug-ins.
 * An incomplete entry that names a plug-in covers only that plug-in's findings (`<namespace>.`, the namespace the entry itself carries, else the one `registry` holds for it, else the name).
 */
export function compareReports(
  before: Report,
  after: Report,
  afterDoc: SiteDocument,
  registry?: Registry,
): { was: { finding: Finding; status: FindingStatus }[]; added: Finding[] } {
  const keys = new Set(after.findings.map(f => f.key))
  const namespace = new Map(
    registry?.measures().map(m => [m.plugin, m.namespace]),
  )
  const covers = (i: Report['incomplete'][number], f: Finding) =>
    same(i, f) &&
    (i.plugin === undefined ||
      f.check.startsWith(
        `${i.namespace ?? namespace.get(i.plugin) ?? i.plugin}.`,
      ))
  const otherPlugins =
    JSON.stringify(before.plugins ?? []) !== JSON.stringify(after.plugins ?? [])
  const shown = new Map<string, Set<string>>()
  const status = (f: Finding): FindingStatus => {
    const again = after.measured.filter(m => same(f, m))
    const state = stateOf(f)
    const opening = state === 'default'
    const compiled = f.class === 1 && after.compiled?.includes(f.page)
    if (compiled && !after.incomplete.some(i => covers(i, f)))
      return keys.has(f.key) ? 'present' : 'fixed'
    if (
      !again.some(m => !opening || stateOf(m) === state) ||
      after.incomplete.some(i => covers(i, f))
    )
      return 'unchecked'
    const dark = f.theme === 'dark'
    const k = `${f.page}|${layoutOf(f.width)}|${dark ? 'd' : 'l'}`
    if (!shown.has(k))
      shown.set(
        k,
        observable(afterDoc, f.page, layoutOf(f.width), dark, registry),
      )
    if (f.nodes.length > 0 && !f.nodes.some(id => shown.get(k)!.has(id)))
      return 'unobservable'
    if (keys.has(f.key)) return 'present'
    if (!again.some(m => stateOf(m) === state)) return 'unchecked'
    return otherPlugins && f.check.includes('.') ? 'unchecked' : 'fixed'
  }
  const old = new Set(before.findings.map(f => f.key))
  return {
    was: before.findings.map(finding => ({ finding, status: status(finding) })),
    // a state there was no time for before may have had the fault then
    added: after.findings.filter(
      f => !old.has(f.key) && !before.late?.includes(`${f.page} ${f.state}`),
    ),
  }
}
