import { escapeInline, escapeMarkdown } from './markdown.ts'

/** The Markdown twin of an html file: `index.html` is `index.html.md`, `about/index.html` is `about/index.html.md`. Culm's own rule. */
export const twinPath = (htmlPath: string): string => `${htmlPath}.md`

/** An address as the target of a Markdown link, with what would end the target written as a percent escape. */
const target = (href: string) =>
  href.replace(/[\s()<>\\]/g, c =>
    c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c),
  )

const fileHref = (path: string) => target(`/${path}`)

/** The address of the twin of the page at `page`, as the host writes that: a full one when the site says where it is published. None beside an address that is no path, or that the host does not give. */
export const twinHref = (
  page: string | undefined,
  url?: string,
): string | undefined => {
  if (page === undefined || /[?#]/.test(page)) return undefined
  const twin = target(
    twinPath(
      page.endsWith('.html') ? page : `${page.replace(/\/$/, '')}/index.html`,
    ),
  )
  return url === undefined ? twin : new URL(twin, url).href
}

/** `href` is the address of the twin, where it is not `/` and `link` of the path. */
type Listed = {
  title: string
  path: string
  href?: string | undefined
  description?: string
}

/** The site's `llms.txt`: an H1 with its name, what its home page says of it, then its pages in order, each linked by `link` of its html path. */
export function llmsIndex(
  site: { name: string; summary?: string; pages: Listed[] },
  link: (path: string) => string = twinPath,
): string {
  const pages = site.pages
    .map(
      p =>
        `- [${escapeInline(p.title)}](${p.href ?? fileHref(link(p.path))})${p.description ? `: ${escapeInline(p.description)}` : ''}\n`,
    )
    .join('')
  return `${opening(site)}## Pages\n\n${pages}`
}

const opening = (site: { name: string; summary?: string }) =>
  `# ${escapeInline(site.name)}\n\n${site.summary ? `> ${escapeMarkdown(site.summary)}\n\n` : ''}`

/** The site's `llms-full.txt`: the twin of each page in order, under a comment with its address. `target` leaves nothing that could end the comment. */
export const llmsFull = (
  site: { name: string; summary?: string },
  twins: { path: string; href?: string | undefined; content: string }[],
): string =>
  opening(site) +
  twins
    .map(t => `<!-- ${t.href ?? fileHref(t.path)} -->\n\n${t.content}`)
    .join('\n')
