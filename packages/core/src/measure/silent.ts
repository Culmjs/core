import {
  asDrawn,
  changedLanguages,
  languageProblem,
} from '../document/languages.ts'
import type { Links } from '../compile/links.ts'
import { ICON_NAME_RE } from '../compile/siteIcon.ts'
import { pageSource, rowPages, type Data } from '../data/index.ts'
import { madeFromRow } from '../document/each.ts'
import type { Node, Problem, SiteDocument } from '../document/index.ts'
import { ICONS } from '../document/icons.ts'
import { declPaths } from '../document/layers.ts'
import { JOINED, joinsFirst } from '../document/names.ts'
import { isObj, shown } from '../document/rules.ts'
import { hasAddress, idsOn, sectionOf } from '../document/sections.ts'
import { motionsOf, walk } from '../document/tree.ts'
import { shownOn } from '../document/visibility.ts'
import { cut } from '../ops/read.ts'
import { trees } from '../ops/trees.ts'
import { submitsForm } from '../validate/origins.ts'

/** The kinds drawn as a flex box, which `column-count` does nothing to. */
const FLEX = ['row', 'column', 'list']
/** The scripts whose letters join: the page's motion script leaves their text whole (`motionText.ts`). */
const LAYOUTS = ['desktop', 'tablet', 'phone'] as const

/** A document's own text as a message may hold it: in quotes, cut, and with every character that is not shown as an escape. */
const quoted = (s: string) => `"${shown(cut(s, 82))}"`
/** A name `culm add icon` takes: only such a one stands in a command somebody may run. */
const fetchable = (name: string) => name.length <= 80 && ICON_NAME_RE.test(name)

/** Every object inside `v` with its path; a node's children are nodes of their own. */
function objects(
  v: unknown,
  path: string,
  out: [string, object][] = [],
): [string, object][] {
  if (Array.isArray(v))
    for (let i = 0; i < v.length; i++) objects(v[i], `${path}[${i}]`, out)
  else if (isObj(v)) {
    out.push([path, v])
    for (const k of Object.keys(v))
      if (typeof v[k] === 'object')
        objects(v[k], path ? `${path}.${k}` : k, out)
  }
  return out
}
/** Whether the words in a block run through columns, at some width or in some state. */
const columned = (w: Node) =>
  !FLEX.includes(w.kind) &&
  declPaths(w.style).some(([, d]) => d.textColumns !== undefined)
const textIn = (w: Node): string => {
  let out = ''
  walk(w, x => {
    if (Array.isArray(x.props?.runs))
      for (const r of x.props.runs as { text?: unknown }[]) out += r?.text ?? ''
  })
  return out
}

/** Why an icon is not drawn, when its name is one Culm does not have or hold. */
const iconLost = (icon: unknown, icons?: object): string | undefined => {
  if (typeof icon !== 'string' || !icon) return undefined
  const known = icon.includes(':')
    ? (icons ?? (fetchable(icon) ? { [icon]: 0 } : {}))
    : ICONS
  if (Object.hasOwn(known, icon)) return undefined
  return !icon.includes(':')
    ? `Its icon ${quoted(icon)} is not one Culm has, so no icon is drawn. Use a set's name, for example "lucide:${fetchable(`lucide:${icon}`) ? icon : 'camera'}", or a name from Culm's own icon table.`
    : fetchable(icon)
      ? `Its icon "${icon}" is not held in assets/icons, so no icon is drawn. Fetch it with culm add icon ${icon}.`
      : `Its icon ${quoted(icon)} is not a valid <set>:<name> icon name, so no icon is drawn. Write one such as "lucide:camera".`
}

/**
 * What a valid document asks for that its pages leave out: each is accepted, draws nothing and is nobody's mistake to refuse (a page may
 * be written before the one it links to). `data` is the rows and values the site is built with; without it, or with `values: null`, no value is judged. `links` is
 * what the site is compiled with; without it no form is judged. `icons` is the set icons the site holds; without it only a name no
 * set can have is judged.
 */
export function silentLosses(doc: SiteDocument, ...rest: Asked): Problem[] {
  const out = losses(doc, ...rest)
  const said = new Set(out.map(p => JSON.stringify(p)))
  for (const l of changedLanguages(doc))
    for (const p of losses(l.doc, ...rest))
      if (!said.has(JSON.stringify(p))) out.push(languageProblem(l, p))
  return out
}
type Asked = [
  data?: Pick<Data, 'rows'> & { values?: Data['values'] | null },
  links?: Pick<Links, 'form'>,
  icons?: object,
]
function losses(doc: SiteDocument, ...[data, links, icons]: Asked): Problem[] {
  const out: Problem[] = []
  // the pages as they are built, those made from rows among them
  const built = rowPages(doc, data?.rows).doc.pages
  const open = new Set(built.filter(hasAddress).map(p => p.slug))
  const there = (slug: string) =>
    open.has(slug) || (!data && madeFromRow(doc.pages, slug))
  if (data)
    for (const p of doc.pages)
      if (
        p.on &&
        p.each !== undefined &&
        !built.some(b => b.id.startsWith(`${p.id}~`))
      )
        out.push({
          code: 'INVALID_DOCUMENT',
          message: `It is made from each row of "${p.each}", which has no rows, so no page is built.`,
          path: `pages.${p.id}.each`,
        })
  const values = data?.values ?? {}
  const imaged = new Set<string>()
  if (doc.url === undefined)
    for (const p of built)
      if (
        p.on &&
        p.image !== undefined &&
        !p.image.startsWith('https://') &&
        !imaged.has(pageSource(p.id)) &&
        imaged.add(pageSource(p.id))
      )
        out.push({
          code: 'INVALID_DOCUMENT',
          message:
            'Its image is a file of the site, and a share card needs its full address: set url in site.json to where the site is published, such as "https://example.org".',
          path: `pages.${pageSource(p.id)}.image`,
        })
  // an island or an embed may write ids of its own
  const plain = new Map<Node, string>()
  for (const p of built) {
    let own = p.on
    for (const r of [p.root, doc.header, doc.footer])
      walk(r, w => void (own &&= w.kind !== 'island' && w.kind !== 'embed'))
    if (own) plain.set(p.root, p.slug)
  }
  let menuIcons = false
  for (const { root } of trees(doc))
    walk(
      root,
      w => void (menuIcons ||= w.kind === 'menu' && w.props?.icons === 'on'),
    )
  if (menuIcons)
    for (const p of doc.pages) {
      const lost = p.on && (p.inMenu || p.inFooter) && iconLost(p.icon, icons)
      if (lost)
        out.push({
          code: 'INVALID_DOCUMENT',
          message: lost,
          path: `pages.${p.id}.icon`,
        })
    }
  /** Each block's parent; a component's top block has one only where it is used. */
  const above = new Map<Node, Node | null>()
  for (const { tree, root } of trees(doc))
    walk(root, (w, parent) => {
      if (parent || typeof tree === 'string' || 'page' in tree)
        above.set(w, parent)
      const say = (path: string, message: string) =>
        out.push({ code: 'INVALID_NODE', message, nodeId: w.id, path })
      const p = w.props ?? {}
      if (w.kind === 'menu' && p.which === 'page') {
        // the header's menu is empty only where no page has a heading for it; a component's headings are known once the page is drawn
        const roots = doc.pages.some(x => x.root === root)
          ? [root]
          : doc.pages.map(x => x.root)
        const levels = Array.isArray(p.levels) ? p.levels : [2, 3]
        let full = false
        for (const r of roots)
          walk(
            r,
            x =>
              void (full ||=
                x.kind === 'instance' ||
                (x.props?.anchor !== undefined &&
                  levels.some(l => x.props?.level === `h${l}`))),
          )
        if (!full)
          say(
            'props.which',
            `This menu is empty: give the headings of level ${levels.join(', ')} an anchor.`,
          )
      }
      const at = w.kind === 'icon' ? 'name' : 'icon'
      const lost =
        (w.kind === 'icon' || w.kind === 'button') && iconLost(p[at], icons)
      if (lost) say(`props.${at}`, lost)
      for (const [path, o] of objects(
        { props: p, on: w.on, overrides: w.overrides },
        '',
      )) {
        const url = 'url' in o ? o.url : undefined
        const here = plain.get(root)
        const s =
          typeof url === 'string' && url[0] === '#' && here !== undefined
            ? sectionOf(here + url, built)
            : sectionOf(url, built)
        // a part of a component's use has a dot in its id and is known only once the page is drawn
        if (
          s &&
          !s.id.includes('.') &&
          !idsOn({ ...doc, pages: built }, s.slug, asDrawn).has(s.id)
        )
          say(
            path,
            `It links to "${s.id}" on the page "${s.slug}", and that page has no block with that id and no heading with that anchor, so the link leads to no place on it.`,
          )
      }
      for (const [path, o] of objects(p, 'props'))
        if (
          'page' in o &&
          typeof o.page === 'string' &&
          /(^|\.)(link|viewAll)$/.test(path) &&
          !there(o.page)
        )
          say(
            path,
            `It links to "${o.page}", and the site has no such page that is on, so it is drawn as a link that goes nowhere.`,
          )
      if (
        w.hide &&
        !w.hide.tablet &&
        LAYOUTS.every(layout => !shownOn(w, layout))
      )
        say(
          'hide',
          'hide.desktop hides it on a tablet too, and hide.phone on a phone, so it is drawn at no width. For a tablet only, set style hidden: true, tablet hidden: false and phone hidden: true.',
        )
      if (links && w.kind === 'form' && !w.live) {
        const id =
          typeof p.formId === 'string' && p.formId ? p.formId : 'Contact'
        // a form nothing in it can send (a search the page answers itself) needs no address; a component or an island may hold the button
        let sends = false
        walk(
          w,
          x =>
            void (sends ||=
              submitsForm(x) || x.kind === 'instance' || x.kind === 'island'),
        )
        if (sends && links.form?.(id) === undefined)
          say(
            'props.formId',
            `The form "${id}" has no address, so it posts to its own page, which a static host does not answer. Give it one in culm.json: "forms": { ${JSON.stringify(id)}: "https://..." }, or a path of this site such as "/send" where a server answers it.`,
          )
      }
      if (FLEX.includes(w.kind))
        for (const [path, d] of declPaths(w.style))
          if (d.textColumns !== undefined)
            say(
              `${path}.textColumns`,
              `textColumns does nothing on a ${w.kind}, which lays out its children itself. Put the text in a box and set textColumns there.`,
            )
      if (['menu', 'button', 'field'].includes(w.kind))
        for (const [path, d] of declPaths(w.style))
          if (d.links)
            say(
              `${path}.links`,
              `links does nothing on a ${w.kind}: it is for the links in the words of a text.${w.kind === 'menu' ? ' A menu takes "linkHover", and "links": "inherit" in its props.' : ''}`,
            )
      if (w.kind === 'text' && w.style?.current && p.current === undefined) {
        // a list or a column with `current: "auto"` marks the links inside it; what stands round a component is known only where it is used
        let up = above.get(w)
        while (up && up.props?.current === undefined) up = above.get(up)
        if (up === null)
          say(
            'style.current',
            'The current layer does nothing here: nothing marks this text. Set "current": "auto" in its props, or in those of a block around it, to mark the link to the open page or to the part being read, or true to mark it by hand; false says that none is meant, and this line is gone.',
          )
      }
      const cap = declPaths(w.style).find(
        ([, d]) => d.dropCap && d.dropCap !== 'none',
      )
      if (cap && joinsFirst(textIn(w)))
        say(
          `${cap[0]}.dropCap`,
          'dropCap does nothing here: the letters of this script join, so the first letter cannot stand apart.',
        )
      const spans = declPaths(w.style).find(([, d]) => d.spanColumns)
      if (spans) {
        // columns reach the blocks inside plain boxes; a row, a column, a list or a grid lays out its own
        let up = above.get(w)
        while (up?.kind === 'box' && !columned(up)) up = above.get(up)
        if (up !== undefined && (!up || !columned(up)))
          say(
            `${spans[0]}.spanColumns`,
            'spanColumns does nothing here: the block around it has no textColumns.',
          )
      }
      if (
        motionsOf(w).some(
          m => 'steps' in m && m.steps.some(s => s.target === 'letters'),
        ) &&
        JOINED.test(textIn(w))
      )
        say(
          'motion',
          'Its motion moves letters, but the letters of this script join, so that text stays still. Use target: "words".',
        )
      if (data && data.values !== null) {
        for (const [path, o] of objects({ ...w, children: undefined }, ''))
          if (
            'from' in o &&
            o.from === 'site' &&
            'field' in o &&
            typeof o.field === 'string' &&
            !Object.hasOwn(values, o.field)
          )
            say(
              path,
              `It reads "${o.field}" from the program that builds the site, and none is supplied, so it is empty. For a value of the site itself, write from: "value".`,
            )
      }
    })
  return out
}
