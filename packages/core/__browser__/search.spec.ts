import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { compileSite, type Node } from '../src/index.ts'
import { node, sampleRegistry, siteWith, text } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'

let browser: Browser
before(async () => {
  const b = await openBrowser()
  assert.ok(b.ok, JSON.stringify(b))
  browser = b.browser
})
after(() => browser?.close())

const origin = 'https://site.culm.invalid'
const bound = (id: string, field: string, link = false): Node => ({
  ...text(id, ''),
  props: {
    level: 'p',
    runs: [
      {
        text: '',
        bind: { from: 'item', field },
        ...(link && { bindHref: { from: 'item', field: 'url' } }),
      },
    ],
  },
})
const heading = (id: string, words: string): Node => ({
  ...text(id, words),
  props: { level: 'h2', anchor: id, runs: [{ text: words }] },
})

/** Texts that folding makes longer or shorter, or that have no spaces: what is typed, the word as the page writes it, and the text with it at its end. */
const EXCERPTS: [
  id: string,
  typed: string,
  shown: string,
  around: string,
  end: string,
][] = [
  ['ko', '충돌', '충돌', '두 기기가 서로 맞춥니다. ', '여기서 충돌 해결.'],
  ['pe', 'پایانه', 'پایانه', 'می‌خواهم نوشته‌ها را ببینم. ', 'این پایانه است.'],
  ['ar', 'خاتمة', 'خَاتِمَةٌ', 'كَتَبَ الطَّالِبُ دَرْسًا. ', 'هُنَا خَاتِمَةٌ لَهُ.'],
  [
    'ja',
    '衝突',
    '衝突',
    'データがプログラムで同期されます。',
    'ここで衝突を直す。',
  ],
  ['th', 'ขัดแย้ง', 'ขัดแย้ง', 'อุปกรณ์สองเครื่องซิงค์กันที่นี่', 'แก้ข้อขัดแย้งตรงนี้'],
]

/** A site that swaps, with its search in a dialog of the header. */
function site() {
  const doc = siteWith([text('home', 'Home page')], { navigation: 'swap' })
  const home = doc.pages[0]!
  doc.header.children = [
    {
      ...node('open', 'button'),
      props: { label: 'Search', opens: 'find', command: 'show-modal' },
    },
    {
      ...node('find', 'box', [
        {
          ...text('ft', 'Search'),
          props: { level: 'h2', runs: [{ text: 'Search' }] },
        },
        {
          ...node('q', 'field'),
          props: { input: 'search', label: 'Search the docs' },
        },
        {
          ...node('hits', 'list', [
            node('hit', 'column', [
              bound('ht', 'title', true),
              bound('hp', 'page'),
              bound('hx', 'text'),
            ]),
          ]),
          props: {
            search: {
              field: 'q',
              max: 3,
              under: '/docs',
              keys: ['/', 'mod+k'],
            },
          },
        },
      ]),
      props: { layer: 'dialog' },
    },
  ]
  const page = (id: string, title: string, kids: Node[]) => ({
    ...home,
    id,
    title,
    slug: `/docs/${id}`,
    root: node(`r${id}`, 'column', kids),
  })
  doc.pages = [
    home,
    page('sync', 'Sync', [
      text(
        's1',
        `Two devices agree. ${'Word after word. '.repeat(30)}Then a café opens and a conflict ends here.`,
      ),
      heading('merge', 'Merge a conflict'),
      text('s2', 'The later edit wins.'),
    ]),
    page('fa', 'راهنما', [text('f1', 'این یک كتاب فارسي است و می‌خواهم.')]),
    page('c', 'Third', [text('c1', 'conflict one')]),
    page('d', 'Fourth', [text('d1', 'conflict two <b>& more')]),
    ...EXCERPTS.map(([id, , , around, end]) =>
      page(id, id, [text(`${id}1`, around.repeat(80) + end)]),
    ),
    page('letters', 'Letters', [
      text('l1', 'Die Straße, Oslo sjø, سـلام, سال ۱۴۰۴'),
    ]),
    page('unsafe', 'data:text/html,unsafe', [text('u1', 'x')]),
    { ...page('blog', 'Blog', [text('b1', 'a conflict')]), slug: '/blog' },
  ]
  return doc
}

async function open(
  run: (p: Page, asked: string[]) => Promise<void>,
  broken = { on: false },
) {
  const s = compileSite(site(), { registry: sampleRegistry() })
  assert.deepEqual(s.problems, [])
  const files = new Map(
    s.files.map(f => [
      `${origin}/${f.path.replace(/\/?index\.html$/, '')}`,
      f.content,
    ]),
  )
  const asked: string[] = []
  const p = await browser.newPage()
  await p.answer(async u => {
    asked.push(u.slice(origin.length))
    const body = files.get(u)
    if (u.endsWith('.json') && broken.on)
      return { type: 'text/html', body: '<p>Not found' }
    return body === undefined
      ? { type: 'image/x-icon', body: '' }
      : {
          type: u.endsWith('.js')
            ? 'text/javascript'
            : u.endsWith('.json')
              ? 'application/json'
              : 'text/html',
          body,
        }
  })
  try {
    await p.setViewport(900, 700)
    await p.setReducedMotion(true)
    assert.ok((await p.goto(`${origin}/`, 15000)).ok)
    await run(p, asked)
    assert.deepEqual(p.errors, [])
  } finally {
    await p.close()
  }
}
const js = <T>(p: Page, x: string) => p.evaluate<T>(x)
const press = async (p: Page, k: Parameters<Page['key']>[0]) => {
  await p.key(k, true)
  await p.key(k, false)
}
const until = async (p: Page, x: string) => {
  for (let i = 0; i < 100; i++) {
    if (await js<boolean>(p, `!!(${x})`)) return
    await new Promise(r => setTimeout(r, 50))
  }
  assert.fail(
    `never: ${x}; ${await js<string>(p, `document.querySelector('.s-header').innerText`)}`,
  )
}
const Q = `document.getElementById('w-q')`
const said = `document.querySelector('[role=status]').textContent`
const type = async (p: Page, words: string) => {
  await js(p, `${said.replace('textContent', "textContent = '-'")}`)
  await js(
    p,
    `${Q}.focus(), ${Q}.value = ${JSON.stringify(words)}, ${Q}.dispatchEvent(new Event('input', { bubbles: true }))`,
  )
  await until(p, `${said} !== '-'`)
}
const hits = (p: Page) =>
  js<string>(
    p,
    `JSON.stringify([...document.querySelectorAll('[data-q] > li')].map(l => l.innerText.split(/\\n+/)))`,
  ).then(s => JSON.parse(s) as string[][])
const chord = (p: Page, key: string, more = '') =>
  js(
    p,
    `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ${more} }))`,
  )

test('a key opens the dialog, the index is fetched once, every word has to match and a title comes first', () =>
  open(async (p, asked) => {
    assert.ok(!asked.some(u => u.includes('.json')))
    await chord(p, 'k', 'metaKey: true')
    await until(
      p,
      `${Q}.closest('dialog').open && document.activeElement === ${Q}`,
    )
    // nothing typed: the first pages, as the page was built
    assert.deepEqual(
      (await hits(p)).map(h => h[0]),
      ['Sync', 'راهنما', 'Third'],
    )
    await type(p, 'conflict')
    // the title first, then page order; /blog is not under /docs, and three rows are the most
    assert.deepEqual(
      (await hits(p)).map(h => h[0]),
      ['Merge a conflict', 'Sync', 'Third'],
    )
    assert.equal(await js(p, said), 'Results: 4')
    const [, page, words] = (await hits(p))[1]!
    assert.equal(page, 'Sync')
    assert.match(words!, /^….*a conflict ends here\.$/)
    assert.ok(words!.length < 145)
    await type(p, 'CONFLICT  more')
    assert.deepEqual(await hits(p), [
      ['Fourth', 'Fourth', 'conflict two <b>& more'],
    ])
    // marks are folded
    await type(p, 'cafe')
    assert.deepEqual(
      (await hits(p)).map(h => h[0]),
      ['Sync'],
    )
    // the Arabic and the Persian letters are one, and a joiner need not be typed
    await type(p, 'کتاب فارسی میخواهم')
    assert.deepEqual(
      (await hits(p)).map(h => h[0]),
      ['راهنما'],
    )
    await type(p, 'كتاب فارسي ميخواهم')
    assert.deepEqual(
      (await hits(p)).map(h => h[0]),
      ['راهنما'],
    )
    await type(p, 'nowhere')
    assert.deepEqual(await hits(p), [])
    assert.equal(await js(p, said), 'No results')
    await type(p, '')
    assert.equal((await hits(p)).length, 3)
    assert.equal(asked.filter(u => u.includes('.json')).length, 1)
    await press(p, 'Escape')
    await press(p, 'Escape')
    await until(p, `!${Q}.closest('dialog').open`)
  }))

test('the arrows move through the hits and back, Enter opens the first, and the search works again after the swap', () =>
  open(async (p, asked) => {
    await js(p, `window.kept = 1`)
    await chord(p, '/')
    await type(p, 'conflict')
    const on = `document.activeElement.innerText`
    await press(p, 'ArrowDown')
    assert.equal(await js(p, on), 'Merge a conflict')
    await press(p, 'ArrowDown')
    assert.equal(await js(p, on), 'Sync')
    await press(p, 'ArrowUp')
    await press(p, 'ArrowUp')
    assert.equal(await js(p, `document.activeElement === ${Q}`), true)
    // a slash typed in the field is a slash
    await chord(p, '/')
    await press(p, 'Enter')
    await until(
      p,
      `location.pathname + location.hash === '/docs/sync#merge' && document.title.includes('Sync')`,
    )
    assert.equal(await js(p, 'window.kept'), 1)
    // the header is new: its search starts, and the index is not fetched again
    await chord(p, '/')
    await until(p, `${Q}.closest('dialog').open`)
    await type(p, 'merge')
    assert.deepEqual(
      (await hits(p)).map(h => h[0]),
      ['Merge a conflict'],
    )
    assert.equal(asked.filter(u => u.includes('.json')).length, 1)
    // a hit on the open page closes the dialog
    await press(p, 'Enter')
    await until(p, `!${Q}.closest('dialog').open`)
    assert.equal(await js(p, `document.querySelectorAll('.s-q').length`), 1)
  }))

test('an index that does not load says so, and the next word asks again', async () => {
  const broken = { on: true }
  await open(async p => {
    await chord(p, '/')
    await type(p, 'merge')
    assert.match(await js<string>(p, said), /did not load/)
    broken.on = false
    await type(p, 'merge')
    assert.equal(await js(p, said), 'Results: 1')
  }, broken)
})

test('the excerpt shows the word that was found, whatever folding does to the text', () =>
  open(async p => {
    await chord(p, '/')
    const wrong: string[] = []
    for (const [id, typed, shown] of EXCERPTS) {
      await type(p, typed)
      const [first] = await hits(p)
      assert.equal(first?.[0], id)
      if (!first[2]!.includes(shown)) wrong.push(`${id}: ${first[2]}`)
      assert.ok(first[2]!.length < 145, id)
      assert.doesNotMatch(first[2]!, /^…\p{M}/u)
    }
    assert.deepEqual(wrong, [])
  }))

test('digits of Persian and Arabic, letters that hold no mark and a joining line are found', () =>
  open(async p => {
    await chord(p, '/')
    for (const typed of [
      '۱۴۰۴',
      '١٤٠٤',
      '1404',
      'strasse',
      'oslo sjo',
      'سلام',
      '\u200fسلام\u200e',
    ])
      assert.deepEqual(
        (await type(p, typed), (await hits(p)).map(h => h[0])),
        ['Letters'],
        typed,
      )
  }))

test('an emptied field asks for no index, Enter in it sends no form, and a hit opened in a new tab leaves the dialog open', async () => {
  const broken = { on: true }
  await open(async (p, asked) => {
    const times = () => asked.filter(u => u.includes('.json')).length
    await chord(p, '/')
    await type(p, 'merge')
    const before = times()
    await type(p, '')
    assert.equal(times(), before)
    assert.equal(
      await js(
        p,
        `!${Q}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`,
      ),
      true,
    )
    broken.on = false
    await type(p, 'merge')
    const click = (more: string) =>
      js(
        p,
        `document.querySelector('[data-q] a').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ${more} })), ${Q}.closest('dialog').open`,
      )
    await js(p, `addEventListener('click', e => e.preventDefault(), true)`)
    assert.equal(await click('metaKey: true'), true)
    assert.equal(await click('ctrlKey: true'), true)
    assert.equal(await click(''), false)
  }, broken)
})

test('the key opens the search that this width shows, and a key pressed on the document does no harm', () =>
  open(async p => {
    // a copy that a narrow screen hides, before the one that shows
    await js(
      p,
      `(() => { const b = document.createElement('div'), l = document.querySelector('[data-q]'); b.style.display = 'none'; b.innerHTML = '<input id="w-other"><ul><template><li><a href="/_culm/-u-">x</a></li></template></ul>'; b.lastChild.dataset.q = JSON.stringify({ ...JSON.parse(l.dataset.q), f: 'w-other' }); document.body.prepend(b); document.dispatchEvent(new Event('culm:nav')) })()`,
    )
    await js(
      p,
      `document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }))`,
    )
    await until(
      p,
      `${Q}.closest('dialog').open && document.activeElement === ${Q}`,
    )
  }))

test('a list that has an action of its own is searched too, and a hit whose address is a script is none', () =>
  open(async p => {
    // what the list tools leave on every element with an action
    await js(
      p,
      `(() => { const l = document.querySelector('[data-q]').cloneNode(true); l._u = 1; l.querySelector('template').innerHTML = '<li><a href="/_culm/-u-">ok</a></li>'; const i = document.createElement('input'); i.id = 'w-two'; l.dataset.q = JSON.stringify({ ...JSON.parse(l.dataset.q), f: 'w-two', k: [], u: undefined, s: '/other' }); const entry = u => ({ t: 'unsafe', p: '', g: '', x: '', u }); window.fetch = async () => ({ ok: true, json: async () => ['javascript:1', 'Java\\nscript:1', 'data:text/html,1', '/docs/a:b', 'https://a.test/'].map(entry) }); document.body.append(i, l); document.dispatchEvent(new Event('culm:nav')) })()`,
    )
    await js(
      p,
      `(i => { i.value = 'unsafe'; i.dispatchEvent(new Event('input')) })(document.getElementById('w-two'))`,
    )
    await until(p, `document.querySelector('body > ul a')`)
    assert.deepEqual(
      await js(
        p,
        `[...document.querySelectorAll('body > ul a')].map(a => a.getAttribute('href'))`,
      ),
      ['/docs/a:b', 'https://a.test/'],
    )
  }))

test('a comma is no word, and an answer with an error is a failure whatever it holds', () =>
  open(async p => {
    await chord(p, '/')
    await type(p, 'conflict, agree')
    assert.deepEqual(
      (await hits(p)).map(h => h[0]),
      ['Sync'],
    )
    const before = await js(
      p,
      `document.querySelectorAll('[data-q] li').length`,
    )
    await js(
      p,
      `(i => { i.value = ','; i.dispatchEvent(new Event('input')) })(${Q})`,
    )
    await until(p, `${said} === ''`)
    assert.ok(before)
    await js(
      p,
      `(() => { const l = document.querySelector('[data-q]').cloneNode(true); const i = document.createElement('input'); i.id = 'w-two'; l.dataset.q = JSON.stringify({ ...JSON.parse(l.dataset.q), f: 'w-two', k: [], s: '/other', e: 'It failed' }); window.fetch = async () => ({ ok: false, json: async () => [] }); document.body.append(i, l); document.dispatchEvent(new Event('culm:nav')); i.value = 'x'; i.dispatchEvent(new Event('input')) })()`,
    )
    await until(
      p,
      `document.querySelector('body > [role=status]')?.textContent === 'It failed'`,
    )
  }))
