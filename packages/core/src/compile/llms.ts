import { escapeMarkdown } from './markdown.ts'

/** The Markdown twin of an html file: `index.html` is `index.html.md`, `about/index.html` is `about/index.html.md`. Culm's own rule. */
export const twinPath = (htmlPath: string): string => `${htmlPath}.md`

/** A path as the target of a Markdown link: root-relative, with what would end the target written as a percent escape. */
const target = (path: string) =>
  `/${path.replace(/[\s()<>\\]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)}`

/** The site's `llms.txt`: an H1 with its name, then its pages in order, each linked by `link` of its html path. */
export function llmsIndex(
  site: { name: string; pages: { title: string; path: string }[] },
  link: (path: string) => string = twinPath,
): string {
  const pages = site.pages
    .map(p => `- [${escapeMarkdown(p.title)}](${target(link(p.path))})\n`)
    .join('')
  return `# ${escapeMarkdown(site.name)}\n\n## Pages\n\n${pages}`
}
