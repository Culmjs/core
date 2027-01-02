import { canonicalJson } from '../document/hash.ts'
import type { Page, SiteDocument } from '../document/index.ts'
import type { HtmlNode } from './html.ts'
import { knownMedia, type Links } from './links.ts'

type Site = Pick<SiteDocument, 'name' | 'url'>

/** The full address of a page, or undefined when the site has no `url`. */
export const pageUrl = (doc: Site, page: Pick<Page, 'slug'>, links: Links) => {
  const path = links.page(page.slug)
  return doc.url === undefined || path === undefined
    ? undefined
    : new URL(path, doc.url).href
}

/** The full address of a page's share picture: a service that shows a link reads it from outside the site. `known: false`: the site has no such file. */
export function shareImage(
  doc: Site,
  page: Pick<Page, 'image'>,
  links: Pick<Links, 'file'>,
  available?: ReadonlySet<string>,
): { url?: string; known: boolean } {
  const { image } = page
  if (image === undefined || image.startsWith('https://'))
    return { url: image, known: true }
  // the address of a file, as an image's `src` takes it, or its name
  const path = image.startsWith('/') ? image : links.file(image)
  if (
    path === undefined ||
    (available && path.startsWith('/') && !knownMedia(path, available))
  )
    return { known: false }
  if (/^https:/.test(path)) return { url: path, known: true }
  return {
    url: doc.url === undefined ? undefined : new URL(path, doc.url).href,
    known: true,
  }
}

const keyOf = ({ tag, attrs }: HtmlNode) =>
  tag === 'meta'
    ? (attrs?.name ?? attrs?.property)
    : tag === 'link' && attrs?.rel === 'canonical'
      ? 'canonical'
      : undefined

/** What a page says of itself in its `<head>`: its description, address, share card and structured data. A tag the host writes itself (`host`) is left to the host. A page that sets none of it, on a site with no `url`, gets none. */
export function pageTags(
  doc: Site,
  page: Page,
  links: Links,
  host: readonly HtmlNode[] = [],
  available?: ReadonlySet<string>,
): HtmlNode[] {
  const url = page.notFound ? undefined : pageUrl(doc, page, links)
  const image = shareImage(doc, page, links, available).url
  const { description } = page
  const meta = (name: string, content: string | undefined): HtmlNode[] =>
    content === undefined
      ? []
      : [
          {
            tag: 'meta',
            attrs: {
              [name.startsWith('og:') ? 'property' : 'name']: name,
              content,
            },
          },
        ]
  const card = url ?? image ?? description
  const theirs = new Set(host.map(keyOf))
  const data = page.jsonLd === undefined ? [] : [page.jsonLd].flat()
  return [
    ...meta('description', description),
    // an unknown address answers with this page: no search engine is to list it
    ...meta('robots', page.notFound ? 'noindex' : undefined),
    ...(url ? [{ tag: 'link', attrs: { rel: 'canonical', href: url } }] : []),
    ...(card === undefined || page.notFound
      ? []
      : [
          ...meta('og:type', 'website'),
          ...meta('og:site_name', doc.name || undefined),
          ...meta('og:title', page.title),
          ...meta('og:description', description),
          ...meta('og:url', url),
          ...meta('og:image', image),
          ...meta('twitter:card', image ? 'summary_large_image' : 'summary'),
        ]),
  ]
    .filter(t => !theirs.has(keyOf(t)))
    .concat(
      data.map(d => ({
        tag: 'script',
        attrs: { type: 'application/ld+json' },
        raw: { kind: 'json' as const, content: canonicalJson(d) },
      })),
    )
}

/** A text inside XML, without the characters XML cannot hold: control characters, and half a character. */
export const xml = (s: string) =>
  s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\p{Cs}]/gu, '').replace(
    /[&<>"']/g,
    c =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[c]!,
  )
/** The site's `sitemap.xml`: the full address of every page a visitor can open, with the page in each language where there are several. */
export function sitemap(
  pages: { url: string; alternates?: { code: string; href: string }[] }[],
): string {
  const ns = pages.some(p => p.alternates)
    ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"'
    : ''
  const entry = (p: (typeof pages)[number]) =>
    `  <url><loc>${xml(p.url)}</loc>${(p.alternates ?? [])
      .map(
        a =>
          `<xhtml:link rel="alternate" hreflang="${xml(a.code)}" href="${xml(a.href)}"/>`,
      )
      .join('')}</url>\n`
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${ns}>\n${pages.map(entry).join('')}</urlset>\n`
}
