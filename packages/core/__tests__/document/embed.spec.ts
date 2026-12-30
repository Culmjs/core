import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EMBEDS, EMBED_ORIGINS, embedUrl } from '../../src/document/embed.ts'
import { KINDS } from '../../src/document/kinds.ts'

test('embedUrl builds each address from the table after the id passes', () => {
  assert.equal(
    embedUrl('youtube', 'dQw4w9WgXcQ'),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  )
  assert.equal(
    embedUrl('youtube', 'dQw4w9WgXcQ', 'src'),
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1',
  )
  assert.equal(
    embedUrl('youtube', 'dQw4w9WgXcQ', 'poster'),
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  )
  assert.equal(embedUrl('vimeo', '123456789', 'poster'), null)
  assert.equal(
    embedUrl('google-maps', 'Kyoto, Japan', 'page'),
    'https://www.google.com/maps?q=Kyoto%2C%20Japan',
  )
})

test('embedUrl refuses an id outside the pattern and a provider outside the table', () => {
  assert.equal(embedUrl('youtube', '"><script>'), null)
  assert.equal(embedUrl('toString', 'x'), null)
  assert.equal(embedUrl('youtube', 5), null)
})

test('the frame origins are the table origins, once each', () => {
  assert.ok(EMBED_ORIGINS.includes('https://www.youtube-nocookie.com'))
  assert.equal(new Set(EMBED_ORIGINS).size, EMBED_ORIGINS.length)
})

// Sample IDs in the vendors' shapes: Google Forms 56 characters starting 1FAIpQLS, Tally a short code.
const FORM_IDS: Record<string, string> = {
  'google-forms': '1FAIpQLSd9a8b7c6d5e4f3g2h1i0jKlMnOpQrStUvWxYz0123456789a',
  tally: 'wMqXoQ',
  calendly: 'jane-doe/30min',
}

test('the form and scheduling providers take an id in their vendor shape, and are marked as forms', () => {
  assert.equal(FORM_IDS['google-forms'].length, 56)
  assert.equal(
    embedUrl('google-forms', FORM_IDS['google-forms'], 'src'),
    `https://docs.google.com/forms/d/e/${FORM_IDS['google-forms']}/viewform?embedded=true`,
  )
  assert.equal(
    embedUrl('google-forms', FORM_IDS['google-forms']),
    `https://docs.google.com/forms/d/e/${FORM_IDS['google-forms']}/viewform`,
  )
  assert.equal(
    embedUrl('tally', 'wMqXoQ', 'src'),
    'https://tally.so/embed/wMqXoQ?transparentBackground=1',
  )
  assert.equal(embedUrl('tally', 'wMqXoQ'), 'https://tally.so/r/wMqXoQ')
  assert.equal(
    embedUrl('calendly', 'jane-doe/30min', 'src'),
    'https://calendly.com/jane-doe/30min',
  )
  assert.equal(
    embedUrl('calendly', 'jane-doe/30min'),
    'https://calendly.com/jane-doe/30min',
  )
  for (const p of Object.keys(FORM_IDS)) {
    assert.equal(EMBEDS[p].form, true, p)
    assert.equal(EMBEDS[p].allow, '', p)
    assert.equal(embedUrl(p, FORM_IDS[p], 'poster'), null, p)
  }
  assert.equal(EMBEDS['google-forms'].h, 800)
  assert.equal(EMBEDS.tally.h, 500)
  assert.equal(EMBEDS.calendly.h, 700)
  assert.equal(EMBEDS.youtube.form, undefined)
})

test('the form and scheduling providers refuse a path, a query, a fragment, an escape, a line break and nothing', () => {
  for (const p of Object.keys(FORM_IDS))
    for (const id of ['../x', 'a?b=1', 'a#b', 'a%2Fb', 'a\nb', ''])
      assert.equal(embedUrl(p, id, 'src'), null, `${p} ${JSON.stringify(id)}`)
  assert.equal(embedUrl('calendly', 'a/b/c'), null)
})

test('a host reads the provider table through the public entries, and cannot change it', async () => {
  const doc = await import('@culmjs/core/document')
  const root = await import('@culmjs/core')
  for (const m of [doc, root]) {
    assert.equal(m.EMBEDS, EMBEDS)
    assert.equal(m.EMBED_ORIGINS, EMBED_ORIGINS)
    assert.equal(m.embedUrl, embedUrl)
    assert.equal(typeof m.embedIdOk, 'function')
    assert.ok(m.EMBED_PROVIDERS.includes('calendly'))
  }
  const before = EMBEDS.youtube.src
  assert.throws(() => {
    ;(EMBEDS.youtube as { src: string }).src = 'https://evil.example/{id}'
  }, TypeError)
  assert.throws(() => {
    ;(EMBEDS as Record<string, unknown>).evil = { ...EMBEDS.youtube }
  }, TypeError)
  assert.throws(() => {
    delete (EMBEDS as Record<string, unknown>).youtube
  }, TypeError)
  assert.throws(() => (EMBED_ORIGINS as string[]).push('https://evil.example'))
  assert.throws(() => (doc.EMBED_PROVIDERS as string[]).push('evil'))
  assert.equal(EMBEDS.youtube.src, before)
})

test('internet-archive builds frame and link URLs for a valid id and refuses invalid ones', () => {
  assert.equal(
    embedUrl('internet-archive', 'penneys_toys', 'src'),
    'https://archive.org/embed/penneys_toys',
  )
  assert.equal(
    embedUrl('internet-archive', 'penneys_toys'),
    'https://archive.org/details/penneys_toys',
  )
  assert.equal(
    embedUrl('internet-archive', 'my.book-1', 'src'),
    'https://archive.org/embed/my.book-1',
  )
  assert.equal(embedUrl('internet-archive', 'penneys_toys', 'poster'), null)
  assert.ok(EMBED_ORIGINS.includes('https://archive.org'))

  for (const id of [
    '.',
    '..',
    '.item',
    '-item',
    '_item',
    '../x',
    'a?b=1',
    'a#b',
    'a/b',
    'a'.repeat(101),
    '',
  ])
    assert.equal(
      embedUrl('internet-archive', id, 'src'),
      null,
      JSON.stringify(id),
    )
})

test('ted builds its frame and talk addresses from a talk slug and refuses bad ids', () => {
  const id = 'brene_brown_the_power_of_vulnerability'
  assert.equal(embedUrl('ted', id, 'src'), `https://embed.ted.com/talks/${id}`)
  assert.equal(embedUrl('ted', id), `https://www.ted.com/talks/${id}`)
  const hyphenAndDoubleUnderscore = 'crassh__stage_x_tour_showcase'
  assert.equal(
    embedUrl('ted', hyphenAndDoubleUnderscore, 'src'),
    `https://embed.ted.com/talks/${hyphenAndDoubleUnderscore}`,
  )
  assert.ok(EMBED_ORIGINS.includes('https://embed.ted.com'))
  for (const bad of [
    '../x',
    'a?b=1',
    'a#b',
    'a/b',
    'a%2Fb',
    'a\nb',
    '"><script>',
    '',
  ])
    assert.equal(embedUrl('ted', bad, 'src'), null, JSON.stringify(bad))
})

test('the id of an embed may be as long as the longest pattern of a provider allows', () => {
  const longest = Math.max(
    ...Object.values(EMBEDS).flatMap(e =>
      [...e.re.matchAll(/\{(?:\d+,)?(\d+)\}/g)].map(m => Number(m[1])),
    ),
  )
  assert.equal(
    (KINDS.embed.props.id as { maxLength: number }).maxLength,
    longest,
  )
})
