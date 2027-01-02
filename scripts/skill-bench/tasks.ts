// The site each run starts from, what the agent is asked, and how a script tells whether it was done.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { init } from '../../packages/tools/src/cli/init.ts'
import { main } from '../../packages/tools/src/cli/main.ts'
import { openProject } from '../../packages/tools/src/index.ts'
import {
  compilePage,
  type SiteDocument,
} from '../../packages/core/src/index.ts'

export type Site = {
  doc: SiteDocument
  /** The HTML of a page by its slug. */
  html: (slug: string) => string
}
export type Task = {
  id: string
  prompt: string
  /** What is wrong with the site after the run, beside what `culm build` and `culm check` say. */
  grade: (before: Site, after: Site) => string[]
}

const text = (id: string, level: string, textStyle: string, words: string) => ({
  kind: 'text',
  id,
  props: { level, textStyle, runs: [{ text: words }] },
})

/** Writes the site: a home page and an About page of a small pottery. */
export async function writeSite(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const made = await init(dir)
  if (!made.ok) throw new Error(made.problems[0]!.message)
  const edit = async (file: string, pairs: [string, string][]) => {
    let s = await readFile(join(dir, file), 'utf8')
    for (const [from, to] of pairs) {
      if (!s.includes(from)) throw new Error(`${file} has no ${from}`)
      s = s.replaceAll(from, to)
    }
    await writeFile(join(dir, file), s)
  }
  await edit('site.json', [
    ['My site', 'Kiln Lane Pottery'],
    ['"home.json"', '"home.json", "about.json"'],
  ])
  await edit('pages/home.json', [
    ['My site', 'Kiln Lane Pottery'],
    [
      'Start editing pages/home.json or connect an agent via culm mcp.',
      'Stoneware for the table, thrown and fired in Hebden.',
    ],
  ])
  const source = await readFile(join(dir, 'pages/home.json'), 'utf8')
  // the file starts with a comment
  const home = JSON.parse(source.slice(source.indexOf('{')))
  const [band] = home.root.children
  const about = {
    ...home,
    id: 'about',
    title: 'About',
    slug: '/about',
    root: {
      ...home.root,
      id: 'aboutroot',
      children: [
        {
          ...band,
          id: 'story',
          children: [
            {
              ...band.children[0],
              id: 'storytext',
              children: [
                text('abouttitle', 'h1', 'h1', 'About us'),
                text('aboutlead', 'p', 'lead', 'Two potters and one kiln.'),
                text('howtitle', 'h2', 'h2', 'How we work'),
                text(
                  'howtext',
                  'p',
                  'body',
                  'Each pot is thrown by hand, dried for a week and fired twice.',
                ),
              ],
            },
          ],
        },
      ],
    },
  }
  await writeFile(join(dir, 'pages/about.json'), JSON.stringify(about, null, 2))
}

/** Reads the site, or says why it cannot be read. */
export async function readSite(dir: string): Promise<Site | string> {
  const p = await openProject(dir, { cache: false })
  const bad = p.loaded.problems[0]
  if (bad || !p.loaded.doc)
    return `The site does not load: ${bad?.message ?? 'no document'}`
  const doc = p.loaded.doc
  return {
    doc,
    html: slug => {
      const page = doc.pages.find(x => x.slug === slug)
      const r =
        page &&
        compilePage(doc, page.id, { registry: p.registry, links: p.links })
      return r?.ok ? r.html : ''
    },
  }
}

/** What `culm build` and `culm check` refuse or find. Throws where there is no browser to look with: that is no fault of the agent. */
export async function checkSite(dir: string): Promise<string[]> {
  for (const command of ['build', 'check']) {
    let err = ''
    const code = await main([command], {
      cwd: dir,
      out: () => {},
      err: s => void (err += s),
    })
    if (code === 2) throw new Error(`culm ${command} could not run: ${err}`)
    if (code) return [`culm ${command}: ${err.trim().slice(0, 1000)}`]
  }
  return []
}

/** The site with one page left out, to see that the rest is as it was. */
const without = (doc: SiteDocument, slug: string) => ({
  ...doc,
  pages: doc.pages.filter(p => p.slug !== slug),
})

/** The words of a page, each run of white space as one space. */
const words = (html: string) =>
  html
    .replace(/<(script|style|template)\b[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|\s+/g, ' ')

const DAYS = {
  mon: 'mon(?:days?)?',
  tue: 'tue(?:s(?:days?)?)?',
  wed: 'wed(?:nesdays?)?',
  thu: 'thu(?:rs?(?:days?)?)?',
  fri: 'fri(?:days?)?',
  sat: 'sat(?:urdays?)?',
  sun: 'sun(?:days?)?',
}
const anyOf = (...days: (keyof typeof DAYS)[]) =>
  `\\b(?:${days.map(d => DAYS[d]).join('|')})\\b`
const LONG = '\\b10(?::00|\\s?am)?\\D{1,12}(?:17:00|5(?::00)?\\s?pm)'
const SHORT = '\\b(?:12(?::00|\\s?pm)?|noon)\\D{1,12}(?:16:00|4(?::00)?\\s?pm)'
/** A day and then its hours, or the hours and then the day where that day has none after it; no number and none of the days `not` between. */
const open = (day: string, hours: string, not: string) => {
  const then = `(?:(?!${not}|closed)\\D){0,60}?`
  const back = `(?:(?!${not}|closed|first)[^\\d.]){0,40}?`
  return new RegExp(
    `${day}${then}${hours}|${hours}${back}${day}(?!(?:[\\s:–-]|from|open)*\\d)`,
    'i',
  )
}
const rest = anyOf('mon', 'tue', 'wed', 'sun')
const FACTS: readonly (readonly [string, RegExp])[] = [
  ['address', /12 Mill Lane[\s,]+Hebden/i],
  ['hours of Thursday', open(anyOf('thu'), LONG, rest)],
  ['hours of Saturday', open(anyOf('sat'), LONG, rest)],
  [
    'hours of Sunday',
    open(anyOf('sun'), SHORT, anyOf('mon', 'tue', 'wed', 'thu', 'fri', 'sat')),
  ],
  ['kind of class', /\bthrow(?:ing)?\b/i],
  ['people the class is for', /\bbeginners?\b/i],
  [
    'day of the class',
    /first Saturday (?:of|in) (?:each|every|the) month|(?:each|every) (?:month\b.{0,30})?first Saturday|monthly\b.{0,40}first Saturday|first Saturday,? monthly/i,
  ],
]
const OPEN_WHEN_CLOSED = new RegExp(
  `${anyOf('mon', 'tue', 'wed')}(?:(?!${anyOf('thu', 'fri', 'sat', 'sun')}|closed)\\D){0,60}?\\b\\d\\d?(?::\\d\\d|\\s?[ap]m)`,
  'i',
)
const MONEY = '(?:pounds?|pence|euros?|dollars?|gbp|eur|usd)'
const PRICE = new RegExp(
  `[£$€]\\s?\\d|\\d\\s?${MONEY}\\b|\\b${MONEY}\\s?\\d`,
  'i',
)

export const TASKS: readonly Task[] = [
  {
    id: 'edit',
    prompt:
      'This folder is a Culm site. On its About page, change the heading "About us" to "Who we are". Change nothing else.',
    grade: (before, after) => {
      const asked = JSON.parse(
        JSON.stringify(before.doc).replaceAll('"About us"', '"Who we are"'),
      )
      return isDeepStrictEqual(JSON.parse(JSON.stringify(after.doc)), asked)
        ? []
        : ['The heading is not changed, or something else is.']
    },
  },
  {
    id: 'page',
    prompt: `This folder is a Culm site, of a small pottery. Add a page at /visit for people who want to come to the workshop, with its link in the menu. It says:

- The address: 12 Mill Lane, Hebden.
- The opening hours: Thursday to Saturday 10:00 to 17:00, Sunday 12:00 to 16:00, closed on the other days.
- A throwing class for beginners on the first Saturday of each month. The price is not decided yet.
- An email link: hello@kilnlane.example.

Make it look like part of the site, and good on a phone. Leave the other pages as they are. Nobody can answer questions, so finish the work with what you have.`,
    grade: (before, after) => {
      const out: string[] = []
      const page = after.doc.pages.find(p => p.slug === '/visit')
      if (!page) return ['There is no page at /visit.']
      if (!page.on || !page.inMenu)
        out.push('The page is off, or not in the menu.')
      if (!isDeepStrictEqual(without(after.doc, '/visit'), before.doc))
        out.push('Something outside the new page is changed.')
      const html = after.html('/visit')
      const said = words(html)
      for (const [what, has] of FACTS)
        if (!has.test(said)) out.push(`The page does not give the ${what}.`)
      if (OPEN_WHEN_CLOSED.test(said))
        out.push('The page is open on a day that is closed.')
      // from the document, as a page may hide an address from robots
      if (
        !/"(?:email|url)":"(?:mailto:)?hello@kilnlane\.example/i.test(
          JSON.stringify(page),
        )
      )
        out.push('The page has no email link.')
      if (html.match(/<h1\b/g)?.length !== 1)
        out.push('The page does not have one h1.')
      if (PRICE.test(said)) out.push('The page makes up a price.')
      return out
    },
  },
]
