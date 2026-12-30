import type { Code, Node, PropField, Problem } from '../document/index.ts'
import { walk } from '../document/tree.ts'
import { isObj } from '../document/rules.ts'
import {
  actName,
  isToolName,
  textBad,
  TOOL_NAME_RULE,
} from '../document/tools.ts'
import {
  islandProblems,
  type RegisteredIsland,
  type Setting,
} from '../registry/index.ts'
import { isKept, runsIn, withMountAsValue } from '../registry/island.ts'
import {
  idOf,
  only,
  type Bad,
  type Ctx,
  type Entry,
  type Tree,
  type TCtx,
} from './common.ts'
import { whenBad } from './live.ts'

type Say = (message: string, path?: string, code?: Code) => void
/** The check of one prop value against a field, as the tree checks give it. */
type Check = (f: PropField, v: unknown, key: string) => Bad | null

/** The field a setting of an island is checked as. */
function fieldOf(s: Setting): PropField {
  switch (s.type) {
    case 'number':
      return { type: 'number', min: s.min, max: s.max }
    case 'switch':
      return { type: 'switch' }
    case 'select':
      return { type: 'select', options: (s.options ?? []).map(o => o.value) }
    case 'color':
      return { type: 'text', maxLength: 40 }
    case 'link':
    case 'asset':
    case 'textarea':
      return { type: s.type }
    default:
      return { type: 'text', maxLength: 500 }
  }
}

/**
 * What an island node names and takes: that the island is registered and declared whole, that its module fits its budget, that it may
 * run in the page, that its settings are the ones it declares and that the sources it loads from are the site's. Shared by the authored
 * node and by the node a component use puts together (an override can change which island a part names, or its settings). Core only
 * measures the module; it is never read as code here.
 */
export function islandBad(
  c: Ctx,
  w: Node,
  say: Say,
  check: Check,
  push: (p: Omit<Problem, 'nodeId'>) => void,
  t?: Tree,
): boolean {
  const pr = isObj(w.props) ? w.props : {}
  const name = pr.island
  if (typeof name !== 'string') return false
  const shown = name.slice(0, 40)
  const at = 'props.island'
  const def = c.reg.island(name)
  if (!def) {
    push({
      code: 'UNKNOWN_BLOCK',
      message: `No island "${shown}" is registered.`,
      path: at,
      allowed: c.reg
        .islands()
        .filter(i => i.drawn !== 'host')
        .slice(0, 50)
        .map(i => i.name),
    })
    return false
  }
  const declared = islandProblems(def)
  for (const p of declared)
    push({
      code: p.code,
      message: `Island "${shown}": ${p.message}`,
      path: at,
      ...(p.measured === undefined ? {} : { measured: p.measured }),
      ...(p.limit === undefined ? {} : { limit: p.limit }),
    })
  if (declared.length) return false
  if (def.drawn === 'host') {
    if (c.site)
      say(
        `The island "${shown}" is drawn by the host of a surface; a page has none.`,
        at,
      )
    else if (pr.run !== undefined)
      say('The host draws it, so it has no run: remove run.', 'props.run')
    else settingsBad(def, pr, say, check)
    return !c.site
  }
  if (def.surface && pr.run === 'framed')
    say('A surface runs in the page: remove run.', 'props.run')
  const where = runsIn(def, pr)
  if (where === 'refused') {
    if (def.trust === 'framed')
      say(
        `Island "${shown}" is from the package "${def.plugin.slice(0, 60)}", which this project has not approved to run in the page, so it cannot run in-page${t && c.signIn(t.root) ? '; this page has sign-in, and code in the page can read the key' : ''}. Leave "run" out and it runs in a frame.`,
        'props.run',
        'POLICY_VIOLATION',
      )
    else
      say(
        `Island "${shown}" comes from a plug-in with trust "${def.trust}"; only in-page and framed plug-ins draw islands.`,
        at,
        'POLICY_VIOLATION',
      )
    return false
  }
  if (where === 'frame') {
    if (def.persistent)
      say(
        'A framed island cannot be persistent: moving a frame reloads it.',
        at,
        'UNSUPPORTED_CAPABILITY',
      )
    if (withMountAsValue(def.module) === undefined)
      say(
        `Island "${shown}" runs in a frame, so its module needs a default export: "export default ..." or "export { name as default }".`,
        at,
      )
  }
  settingsBad(def, pr, say, check)
  if (Array.isArray(w.acts)) {
    if (where !== 'page') say('Only an in-page island can offer acts.', 'acts')
    else
      for (const a of w.acts)
        if (!def.acts?.some(d => d.name === actName(a)))
          say(
            `Island "${shown}" has no act "${String(actName(a) ?? '?').slice(0, 40)}".`,
            'acts',
          )
  }
  for (const s of def.sources ?? [])
    if (!c.app.sources.has(s))
      say(
        `Island "${shown}" loads the live source "${s}", which the site has not declared.`,
        at,
        'UNKNOWN_SOURCE',
      )
  return true
}

function settingsBad(
  def: RegisteredIsland,
  pr: Record<string, unknown>,
  say: Say,
  check: Check,
) {
  const shown = def.name
  if (isObj(pr.settings)) {
    const declaredKeys = new Map((def.settings ?? []).map(s => [s.key, s]))
    for (const [k, v] of Object.entries(pr.settings)) {
      const s = declaredKeys.get(k)
      const path = `props.settings.${k.slice(0, 40)}`
      if (!s) say(`Island "${shown}" has no setting "${k.slice(0, 40)}".`, path)
      else {
        const b = check(fieldOf(s), v, k)
        if (b) say(`Its setting "${k}" ${b.message}`, path, b.code)
      }
    }
  }
}

/** The checks of an authored island node: `islandBad`, then where it sits and, for a persistent island, what has to hold for the page to keep it as it is. */
export function checkIsland(c: Ctx, t: TCtx, e: Entry, say: Say, check: Check) {
  const { w } = e
  if (w.acts !== undefined) {
    const acts: unknown = w.acts
    if (w.kind !== 'island')
      say('Only an in-page island can offer acts.', 'acts')
    else if (w.tool !== undefined)
      say('A node has acts or a tool, not both.', 'acts')
    else if (!Array.isArray(acts) || !acts.length)
      say('Its acts must be a list of at least one act name.', 'acts')
    else
      acts.forEach((a: unknown, i) => {
        if (!isObj(a)) return
        const when = a.when
        if (
          !only(a, ['act', 'name', 'description', 'when']) ||
          typeof a.act !== 'string' ||
          (when !== undefined &&
            !(
              isObj(when) &&
              only(when, ['state', 'is']) &&
              typeof when.state === 'string' &&
              typeof when.is === 'string'
            ))
        )
          return say(
            'An act it offers is its name, or { act, name, description, when: { state, is } }.',
            `acts.${i}`,
          )
        if (a.name !== undefined && !isToolName(a.name))
          say(TOOL_NAME_RULE, `acts.${i}.name`)
        if (a.description !== undefined && textBad(a.description))
          say(
            'A tool description must be plain text, and not empty.',
            `acts.${i}.description`,
          )
        const m =
          isObj(when) &&
          whenBad(c, t, e, when as { state: string; is: string }, 'act')
        if (m) say(m.message, `acts.${i}.when`)
        // its tools are what the island offers, and the page takes none of those off
        else if (
          when !== undefined &&
          c.reg
            .island(w.props?.island as string)
            ?.acts?.some(x => x.name === a.act && x.changes)
        )
          say(
            'An act with changes: true takes no when: the island itself says what it offers now.',
            `acts.${i}.when`,
          )
      })
  }
  if (w.kind !== 'island') return
  if (
    !islandBad(c, w, say, check, p => c.out.push({ ...p, nodeId: idOf(w) }), t)
  )
    return
  for (let a = e.parent; a; a = a.parent)
    if (a.w.kind === 'island') {
      say("An island cannot sit inside another island's fallback.")
      break
    }
  const def = c.reg.island(w.props?.island as string)
  if (def && isKept(def, w.props)) persistent(c, t, e, def.name, say)
}

/** What a page needs to keep an island across a change of page: one such island of the name, nothing repeated, and no trigger inside it. */
function persistent(c: Ctx, t: TCtx, e: Entry, name: string, say: Say) {
  const { w } = e
  for (let a: Entry | null = e; a; a = a.parent)
    if (a.w.repeat !== undefined) {
      say(`The persistent island "${name}" cannot sit inside a repeating node.`)
      break
    }
  // The kept element is moved, not rebuilt, and the states script runs again over the whole document: a second set of listeners would go on it.
  walk(w, n => {
    if (
      (Array.isArray(n.on) && n.on.length) ||
      n.live !== undefined ||
      n.kind === 'instance'
    )
      say(
        `The persistent island "${name}" holds a trigger, a live setting or a component use${n === w ? '' : ` (in "${idOf(n)}")`}; a kept island has none.`,
        n === w ? 'on' : undefined,
      )
  })
  const same = (x: Entry) =>
    x.w !== w &&
    x.w.kind === 'island' &&
    isObj(x.w.props) &&
    x.w.props.island === w.props?.island
  const chrome =
    t.which === 'page'
      ? [c.header, c.footer]
      : t.which === 'footer'
        ? [c.header]
        : []
  if (
    chrome.some(h => h?.entries.some(same)) ||
    t.entries.slice(0, t.entries.indexOf(e)).some(same)
  )
    say(
      `The persistent island "${name}" is used twice on one page (with the header or footer, or twice in the page); a page keeps one.`,
    )
}
