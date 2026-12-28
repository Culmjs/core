// The header and the footer in a second language, through everything that reads them. Each test changes the words, a picture, an
// icon or a link in English only, so a reader that takes the header as written fails it.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  buildIdentity,
  compilePage,
  compileSite,
  compileSubtree,
} from '@culmjs/core/compile'
import { silentLosses } from '@culmjs/core/measure'
import { plan } from '@culmjs/core/ops'
import type { SiteDocument } from '@culmjs/core'
import { hasSignIn } from '../../../core/src/document/app.ts'
import {
  asDrawn,
  chromeRoots,
  inLanguage,
} from '../../../core/src/document/languages.ts'
import { onlyScheme } from '../../../core/src/document/scheme.ts'
import { idsOn, sectionsAsked } from '../../../core/src/document/sections.ts'
import { unrolledTrees } from '../../../core/src/measure/unrolled.ts'
import { textOf } from '../../../core/src/style/scripts.ts'
import { BLANK_SITE } from '../../src/cli/blank.ts'
import { formatLocated } from '../../src/cli/print.ts'
import { parseFile } from '../../src/folder/jsonc.ts'
import { loadFiles } from '../../src/folder/load.ts'
import { loadPlugins } from '../../src/folder/plugins.ts'
import { fileEdits } from '../../src/folder/write.ts'
import { skippedStates } from '../../src/measure/run.ts'
import { nodesWithin } from '../../src/render/render.ts'

type Obj = Record<string, unknown>
const J = (v: unknown) => JSON.stringify(v, null, 1)
const text = (id: string, words: string, o: Obj = {}) => ({
  id,
  kind: 'text',
  props: { runs: [{ text: words }] },
  ...o,
})
const page = (id: string, slug: string, o: Obj = {}, children: Obj[] = []) =>
  J({
    id,
    title: id,
    slug,
    ...o,
    root: { id: `${id}r`, kind: 'column', children },
  })
const cta = {
  id: 'cta',
  settings: [
    { key: 'words', label: 'Words', type: 'text', part: 'b', field: 'label' },
    {
      key: 'tone',
      label: 'Tone',
      type: 'choice',
      options: ['calm', 'loud'],
      default: 'calm',
    },
  ],
  variants: [
    {
      when: { tone: 'loud' },
      patch: { b: { props: { icon: 'star' } } },
    },
  ],
  root: {
    id: 'c',
    kind: 'column',
    children: [
      { id: 'b', kind: 'button', props: { label: 'x', link: { page: '/' } } },
      text('note', 'note'),
    ],
  },
}

/** A site in Persian and English: `header` and `footer` are written once, and `en` is what English changes in them. */
async function load(
  en: Obj | undefined,
  header: Obj[],
  footer: Obj[] = [text('foot', 'foot')],
  more: Obj = {},
  home: Obj[] = [],
  english: Obj[] = [],
) {
  const site = parseFile(BLANK_SITE['site.json']!).value as Obj
  const files = new Map<string, string>(
    Object.entries({
      ...BLANK_SITE,
      'site.json': J({
        ...site,
        languages: [
          { code: 'fa', name: 'فارسی', dir: 'rtl' },
          { code: 'en', name: 'English', ...(en && { overrides: en }) },
        ],
        pages: ['home.json', 'en.json'],
        header: { id: 'header', kind: 'row', children: header },
        footer: { id: 'footer', kind: 'column', children: footer },
        ...more,
      }),
      'pages/home.json': page('home', '/', {}, home),
      'pages/en.json': page(
        'en',
        '/en',
        { lang: 'en', translationOf: 'home' },
        english,
      ),
      'pieces/cta.json': J(cta),
    }) as [string, string][],
  )
  const { registry, problems } = await loadPlugins('/nonexistent', files)
  const l = await loadFiles(files, registry)
  return { ...l, registry, problems: [...problems, ...l.problems] }
}
type Site = Awaited<ReturnType<typeof load>>
async function sound(...a: Parameters<typeof load>) {
  const l = await load(...a)
  assert.deepEqual(l.problems.map(formatLocated), [])
  return { ...l, doc: l.doc! }
}
const html = (l: Site, id: string, o: Obj = {}) => {
  const r = compilePage(l.doc!, id, { registry: l.registry, ...o })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  return r
}
const part = (h: string, tag: string) =>
  new RegExp(`<${tag}[ >][\\s\\S]*</${tag}>`).exec(h)?.[0] ?? ''

const nav = [
  text('brand', 'خانه'),
  { id: 'go', kind: 'button', props: { label: 'رزرو', link: { page: '/' } } },
  { use: './pieces/cta.json', id: 'cta', words: 'بیشتر' },
]

test('one header is written once, and each language has its own words, links, settings and parts in it', async () => {
  const l = await sound(
    {
      brand: { text: 'Home' },
      go: { props: { label: 'Book', link: { page: '/en' } } },
      cta: { set: { words: 'More', tone: 'loud' } },
      'cta.note': { text: 'a note' },
      foot: { hide: { phone: true }, style: { base: { size: 20 } } },
    },
    nav,
  )
  const fa = html(l, 'home').html
  const en = html(l, 'en').html
  for (const w of ['خانه', 'رزرو', 'بیشتر', '>note<'])
    assert.ok(part(fa, 'header').includes(w), w)
  for (const w of ['>Home<', 'Book', 'More', '>a note<', 'href="/en"', '<svg'])
    assert.ok(part(en, 'header').includes(w), `${w}\n${part(en, 'header')}`)
  assert.doesNotMatch(part(en, 'header'), /[\u0600-\u06ff]/)
  assert.doesNotMatch(part(fa, 'header'), /Home|Book|More/)
})

test('a language that changes nothing gets the same objects and the same page', async () => {
  const plain = await sound(undefined, nav)
  assert.equal(inLanguage(plain.doc, 'en'), plain.doc)
  const changed = await sound({ brand: { text: 'Home' } }, nav)
  assert.equal(inLanguage(changed.doc, 'fa'), changed.doc)
  assert.equal(html(plain, 'home').html, html(changed, 'home').html)
  // asked again of the site in one language, the answer is the site's
  const en = inLanguage(changed.doc, 'en')
  assert.equal(inLanguage(en, 'fa'), changed.doc)
  assert.deepEqual(inLanguage(en, 'en').header, en.header)
  assert.equal(asDrawn(en, { lang: 'fa' }), en)
  assert.equal(chromeRoots(en).length, chromeRoots(changed.doc).length)
})

test('fonts, pictures and icons that only one language uses are on its pages', async () => {
  const l = await sound(
    {
      brand: { style: { base: { font: 'cat:lora' } } },
      pic: { props: { src: 'https://example.org/en.png', alt: 'Sign' } },
      sign: { props: { name: 'star' } },
    },
    [
      ...nav,
      {
        id: 'pic',
        kind: 'image',
        props: { src: 'https://example.org/fa.png', alt: 'x' },
      },
      { id: 'sign', kind: 'icon', props: { name: 'menu' } },
    ],
    undefined,
    { fonts: ['sys:sans', 'cat:lora'] },
  )
  const fa = html(l, 'home').html
  const en = html(l, 'en').html
  assert.match(en, /@font-face[^}]*Lora/i)
  assert.doesNotMatch(fa, /@font-face[^}]*Lora/i)
  assert.match(en, /example\.org\/en\.png/)
  assert.doesNotMatch(en, /example\.org\/fa\.png/)
  const icon = (h: string) => /<svg[\s\S]*?<\/svg>/g.exec(part(h, 'header'))
  assert.notEqual(String(icon(en)), String(icon(fa)))
})

test('a picture, an icon and a link that only one language has are judged, and told at the language', async () => {
  const far = await load(
    { pic: { props: { src: 'https://other.example/en.png' } } },
    [
      {
        id: 'pic',
        kind: 'image',
        props: { src: 'https://example.org/fa.png', alt: 'x' },
      },
    ],
    undefined,
    { origins: { img: ['https://example.org'] } },
  )
  assert.equal(far.problems.length, 1)
  assert.equal(far.problems[0]!.path, 'languages.1.overrides.pic.props.src')
  assert.equal(far.problems[0]!.file, 'site.json')

  const l = await sound(
    {
      go: { props: { icon: 'lucide:nothing', link: { page: '/nowhere' } } },
      brand: {
        props: {
          runs: [{ text: 'Home', link: { url: '/en#missing' } }],
        },
      },
    },
    nav,
  )
  const lost = silentLosses(l.doc, { rows: {} }, undefined, {})
  assert.deepEqual(
    lost.map(p => p.path).sort(),
    [
      'languages.1.overrides.brand.props.runs[0].link',
      'languages.1.overrides.go.props.icon',
      'languages.1.overrides.go.props.link',
    ],
    J(lost),
  )
})

test('a link in one language gives the block it names an id, and an address of that language is found on its page', async () => {
  const l = await sound(
    {
      go: { props: { link: { url: '/#deep' } } },
      title: { props: { anchor: 'prices' } },
    },
    [
      ...nav,
      text('title', 'x', { props: { runs: [{ text: 'x' }], level: 'h2' } }),
    ],
    undefined,
    {},
    [text('deep', 'deep')],
  )
  assert.ok(sectionsAsked(l.doc).get('/')?.has('deep'))
  assert.match(html(l, 'home').html, /id="w-deep"/)
  assert.equal(idsOn(l.doc, '/en', asDrawn).get('prices'), 'anchor')
  assert.equal(idsOn(l.doc, '/', asDrawn).get('prices'), undefined)
})

test('a form in the footer is in the language of its page, and its fields are judged in it', async () => {
  const form = {
    id: 'news',
    kind: 'form',
    children: [
      { id: 'mail', kind: 'field', props: { label: 'ایمیل', input: 'email' } },
      { id: 'who', kind: 'field', props: { label: 'نام', post: 'who' } },
      { id: 'send', kind: 'button', props: { label: 'بفرست', type: 'submit' } },
    ],
  }
  const words = {
    mail: { props: { label: 'Email' } },
    who: { props: { label: 'Name' } },
    send: { props: { label: 'Send' } },
  }
  const l = await sound(words, nav, [form])
  const en = part(html(l, 'en').html, 'footer')
  for (const w of ['Email', 'Name', 'Send']) assert.ok(en.includes(w), en)
  assert.doesNotMatch(en, /[\u0600-\u06ff]/)
  const twice = await load({ who: { props: { post: 'form' } } }, nav, [form])
  assert.deepEqual(
    twice.problems.map(p => p.path),
    ['languages.1.overrides.who.props.post'],
  )
  const secret = await load({ who: { props: { input: 'password' } } }, nav, [
    form,
  ])
  const doc = secret.doc as SiteDocument
  assert.equal(hasSignIn(doc), true)
  assert.equal(
    hasSignIn(
      doc,
      doc.pages.find(p => p.id === 'en'),
    ),
    true,
  )
  assert.equal(
    hasSignIn(
      doc,
      doc.pages.find(p => p.id === 'home'),
    ),
    false,
  )
})

test('a text that moves letter by letter moves the letters of its language', async () => {
  const l = await sound({ brand: { text: 'Hey' } }, [
    text('brand', 'سلام', {
      motion: {
        trigger: 'load',
        steps: [
          {
            target: 'letters',
            from: { opacity: 0 },
            to: { opacity: 1 },
            durationMs: 300,
            ease: 'ease-out',
            staggerMs: 40,
          },
        ],
      },
    }),
  ])
  assert.match(part(html(l, 'en').html, 'header'), /H[\s\S]*e[\s\S]*y/)
  assert.doesNotMatch(part(html(l, 'en').html, 'header'), /[\u0600-\u06ff]/)
})

test('the scripts of a page are those its language asks for', async () => {
  const l = await sound(
    {
      brand: {
        style: {
          when: [{ state: 'site.busy', is: 'true', decl: { color: 'accent' } }],
        },
      },
    },
    nav,
    undefined,
    {
      values: [{ name: 'busy', type: 'boolean', initial: false, keep: 'view' }],
      look: {
        ...((parseFile(BLANK_SITE['site.json']!).value as Obj).look as Obj),
        dark: 'light',
      },
    },
  )
  assert.match(html(l, 'en').html, /data-v-busy/)
  assert.doesNotMatch(html(l, 'home').html, /data-v-busy/)
  assert.deepEqual(skippedStates(l.doc, 'en'), ['value:busy=true'])
  assert.deepEqual(skippedStates(l.doc, 'home'), [])
  assert.equal(onlyScheme(l.doc), 'light')
  const choice = structuredClone(l.doc)
  choice.languages![1]!.overrides = {
    go: { props: { scheme: 'toggle' } },
  }
  assert.equal(onlyScheme(choice), undefined)
})

test('the Markdown twin of a page has the words of its language', async () => {
  const l = await sound({ foot: { text: 'All rights kept' } }, nav)
  const r = compileSite(l.doc, { registry: l.registry }, { llms: true })
  assert.deepEqual(r.problems, [])
  const twins = r.files.filter(f => f.path.endsWith('.md'))
  assert.ok(twins.length >= 2, r.files.map(f => f.path).join())
  const en = r.files.find(f => f.path === 'en/index.html')!.content
  assert.ok(part(en, 'footer').includes('All rights kept'))
})

test('the check measures the header the page draws, and the editor redraws it', async () => {
  const l = await sound(
    { brand: { text: 'Home' }, cta: { set: { words: 'More' } } },
    nav,
  )
  const words = (id: string) =>
    unrolledTrees(l.doc, id, l.registry)
      .flatMap(function all(n): string[] {
        return [textOf(n), ...(n.children ?? []).flatMap(all)]
      })
      .join(' ')
  assert.match(words('en'), /Home/)
  assert.match(words('en'), /More/)
  assert.doesNotMatch(words('home'), /Home|More/)
  const sub = compileSubtree(l.doc, 'en', 'brand', { registry: l.registry })
  assert.ok(sub.ok && sub.html.includes('Home'))
  assert.ok(
    nodesWithin(l.doc, 'en', 'cta', undefined, l.registry)?.has('cta.b'),
  )
})

test('another word in one language is another build', async () => {
  const id = async (en: Obj) => {
    const l = await sound(en, nav)
    return buildIdentity(l.doc, { rows: {} }, l.registry)
  }
  assert.notEqual(
    await id({ brand: { text: 'Home' } }),
    await id({ brand: { text: 'Start' } }),
  )
})

test('what a language changes is refused where it cannot be, with the place in site.json', async () => {
  const cases: [Obj, string, RegExp][] = [
    [
      { 'nav-hom': { text: 'x' } },
      'languages.1.overrides.nav-hom',
      /^The language "en" changes "nav-hom", which is no block of the header or the footer\. Write the id of one, or take it out of its overrides\.$/,
    ],
    [
      { go: { on: [] } },
      'languages.1.overrides.go.on',
      /"go" has "on"\. It takes "props", "style", "hide", "text" and "set"\.$/,
    ],
    [
      { brand: { set: { words: 'x' } } },
      'languages.1.overrides.brand.set',
      /^"set" is for a use of a piece, and "brand" is a block of kind "text"/,
    ],
    [
      { cta: { props: { label: 'x' } } },
      'languages.1.overrides.cta.props',
      /name the part: "cta\.<part>"/,
    ],
    [
      { go: { text: 'x' } },
      'languages.1.overrides.go.text',
      /^The language "en" gives "go" a "text"/,
    ],
    [
      { brand: { text: 'x', props: { runs: [] } } },
      'languages.1.overrides.brand.text',
      /Keep one\.$/,
    ],
    [
      { 'cta.nope': { props: { label: 'x' } } },
      'languages.1.overrides.cta.nope',
      /nope/,
    ],
    [
      { brand: { style: { base: { size: 4 } } } },
      'languages.1.overrides.brand.style.base.size',
      /./,
    ],
    [
      { cta: { set: { wrds: 'x' } } },
      'languages.1.overrides.cta.set.wrds',
      /wrds/,
    ],
  ]
  for (const [en, path, message] of cases) {
    const l = await load(en, nav)
    assert.equal(l.problems.length, 1, l.problems.map(formatLocated).join('\n'))
    const p = l.problems[0]!
    assert.equal(p.path, path, p.message)
    assert.match(p.message, message)
    assert.equal(p.file, 'site.json')
    const lines = l.files.find(f => f.path === 'site.json')!.text.split('\n')
    assert.match(
      lines[p.line! - 1]!,
      new RegExp(
        `"${path
          .split('.')
          .filter(s => lines.some(x => x.includes(`"${s}"`)))
          .at(-1)}"|"${Object.keys(en)[0]}"`,
      ),
    )
  }
  // a language cannot hide what must stay, or what is around it
  const kept = await load({ box: { hide: { phone: true } } }, [
    {
      id: 'box',
      kind: 'column',
      children: [text('law', 'law', { required: true })],
    },
  ])
  assert.deepEqual(
    kept.problems.map(p => [p.rule, p.path]),
    [['required', 'languages.1.overrides.box']],
  )
  const many = Object.fromEntries(
    Array.from({ length: 101 }, (_, i) => [`a${i}`, { text: 'x' }]),
  )
  assert.match((await load(many, nav)).problems[0]!.message, /at most 100/)
})

test('an anchor of the header is judged on the pages that draw that header', async () => {
  const heading = (id: string, anchor?: string) =>
    text(id, id, {
      props: { level: 'h2', runs: [{ text: id }], ...(anchor && { anchor }) },
    })
  const prices = { hh: { props: { anchor: 'prices' } } }
  const problems = async (...a: Parameters<typeof load>) =>
    (await load(...a)).problems.map(p => [p.message.slice(0, 32), p.path])
  const twice = '"hh" has the anchor "prices" on '
  // the English header is on English pages only
  const faPage = [heading('ph', 'prices')]
  assert.deepEqual(
    await problems(prices, [heading('hh')], undefined, {}, faPage),
    [],
  )
  // the same page as the header that has it, is refused
  assert.deepEqual(
    await problems(prices, [heading('hh')], undefined, {}, [], faPage),
    [[twice, 'languages.1.overrides']],
  )
  // a language that lists no change is judged as one without the list
  assert.deepEqual(
    (
      await problems(
        {},
        [],
        undefined,
        {},
        [],
        [...faPage, heading('q', 'prices')],
      )
    ).length,
    1,
  )
  // the anchor of the header as written, on a page whose language gives it another
  const written = [heading('hh', 'prices')]
  const other = { hh: { props: { anchor: 'rates' } } }
  assert.deepEqual(
    await problems(other, written, undefined, {}, [], faPage),
    [],
  )
  assert.deepEqual(
    (await problems(other, written, undefined, {}, faPage)).length,
    1,
  )
})

test('an agent writes it with setSite, is told of a link it broke, and an id it names is written in the header', async () => {
  const l = await sound(undefined, [
    { kind: 'button', props: { label: 'رزرو', link: { page: '/' } } },
  ])
  const id = l.doc.header.children![0]!.id
  const languages = [
    l.doc.languages![0],
    {
      ...l.doc.languages![1],
      overrides: { [id]: { props: { label: 'Book', link: { page: '/no' } } } },
    },
  ]
  const r = plan(l.doc, l.registry, {
    site: 's',
    baseRevision: 0,
    key: 'k',
    ops: [{ op: 'setSite', languages } as never],
  })
  assert.ok(r.ok, JSON.stringify(!r.ok && r.problems))
  assert.match(JSON.stringify(r), /now lead to no page/)
  const out = fileEdits(l.doc, r.doc, l, l.registry)
  assert.deepEqual(out.problems, [])
  const written = out.write['site.json']!
  assert.match(written, new RegExp(`"id": "${id}"`))
  const files = new Map([...l.files.map(f => [f.path, f.text] as const)])
  files.set('site.json', written)
  const again = await loadFiles(files, l.registry)
  assert.deepEqual(again.problems.map(formatLocated), [])
  // and by hand, an id that is not written is asked for
  files.set('site.json', written.replace(`"id": "${id}"`, '"name": "Go"'))
  const [p] = (await loadFiles(files, l.registry)).problems
  assert.match(p!.message, /has no written id; write an "id" on it/)
})

test('a change in one language adds to what the header holds, and never writes into the site', async () => {
  const l = await sound(
    {
      brand: { style: { base: { size: 30 } } },
      cta: { set: { tone: 'loud' } },
      'cta.note': { text: 'a note' },
    },
    [
      { ...nav[0], style: { base: { size: 20, opacity: 0.5 } } },
      nav[1]!,
      { ...nav[2], overrides: { note: { style: { base: { size: 40 } } } } },
    ],
  )
  const [brand, , use] = inLanguage(l.doc, 'en').header.children!
  assert.deepEqual(brand!.style!.base, { size: 30, opacity: 0.5 })
  assert.deepEqual(use!.set, { words: 'بیشتر', tone: 'loud' })
  assert.deepEqual(use!.overrides!.note!.style, { base: { size: 40 } })
  assert.deepEqual(use!.overrides!.note!.props!.runs, [{ text: 'a note' }])
  // the site is as its file says, whatever has read it in English by now
  const [first, , cta] = l.doc.header.children!
  assert.deepEqual(first!.style!.base, { size: 20, opacity: 0.5 })
  assert.deepEqual(cta!.set, { words: 'بیشتر' })
  assert.deepEqual(cta!.overrides, { note: { style: { base: { size: 40 } } } })
})

test('a page brings the script its other language needs', async () => {
  const more = {
    values: [{ name: 'busy', type: 'boolean', initial: false, keep: 'view' }],
  }
  const press = {
    id: 'go',
    kind: 'button',
    props: { label: 'x' },
    on: [{ on: 'click', do: { value: 'busy', to: true } }],
  }
  const gone = {
    style: {
      when: [{ state: 'site.busy', is: 'true', decl: { hidden: true } }],
    },
  }
  // a visitor goes from one language to the other without a load, so the first page brings the script the second needs
  const scripts = async (en: Obj) => {
    const l = await sound(en, [press], undefined, more)
    return html(l, 'home').html.match(/<script>[\s\S]*?<\/script>/g)
  }
  assert.notDeepEqual(
    await scripts({ go: gone }),
    await scripts({ go: { props: { label: 'y' } } }),
  )
})

test('the editor asks for a block of the header in a language, and a loss of the header as written is said once', async () => {
  const l = await sound({ brand: { text: 'Home' } }, [
    ...nav,
    { id: 'far', kind: 'button', props: { label: 'x', link: '/nowhere' } },
  ])
  const words = (lang?: string) => {
    const r = compileSubtree(l.doc, 'home', 'brand', {
      registry: l.registry,
      ...(lang && { lang }),
    })
    assert.ok(r.ok)
    return r.html
  }
  assert.match(words('en'), /Home/)
  assert.match(words(), /خانه/)
  assert.deepEqual(
    silentLosses(l.doc, { rows: {} }, undefined, {}).map(p => [
      p.nodeId,
      p.path,
    ]),
    [['far', 'props.link']],
  )
})
