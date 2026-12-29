import { escapeInline, escapeMarkdown } from './markdown.ts'

/** The Markdown twin of an html file: `index.html` is `index.html.md`, `about/index.html` is `about/index.html.md`. Culm's own rule. */
export const twinPath = (htmlPath: string): string => `${htmlPath}.md`

/** A path as the target of a Markdown link: root-relative, with what would end the target written as a percent escape. */
const target = (path: string) =>
  `/${path.replace(/[\s()<>\\]/g, c => (c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c)))}`

/** The address a reader is given for a file of the site: the full one when the site says where it is published. */
export const fileHref = (path: string, url?: string): string =>
  url === undefined ? target(path) : new URL(target(path), url).href

type Listed = { title: string; path: string; description?: string }

/** The site's `llms.txt`: an H1 with its name, what its home page says of it, then its pages in order, each linked by `link` of its html path. */
export function llmsIndex(
  site: { name: string; url?: string; summary?: string; pages: Listed[] },
  link: (path: string) => string = twinPath,
): string {
  const pages = site.pages
    .map(
      p =>
        `- [${escapeInline(p.title)}](${fileHref(link(p.path), site.url)})${p.description ? `: ${escapeInline(p.description)}` : ''}\n`,
    )
    .join('')
  return `${opening(site)}## Pages\n\n${pages}`
}

const opening = (site: { name: string; summary?: string }) =>
  `# ${escapeInline(site.name)}\n\n${site.summary ? `> ${escapeMarkdown(site.summary)}\n\n` : ''}`

/** The site's `llms-full.txt`: the twin of each page in order, under a comment with its address. A slug holds nothing that could end the comment. */
export const llmsFull = (
  site: { name: string; url?: string; summary?: string },
  twins: { path: string; content: string }[],
): string =>
  opening(site) +
  twins
    .map(t => `<!-- ${fileHref(t.path, site.url)} -->\n\n${t.content}`)
    .join('\n')
