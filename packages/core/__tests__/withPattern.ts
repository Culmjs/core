import { createHash } from 'node:crypto'
import { BASE_SCRIPT, SCHEME_SCRIPT } from '../src/scripts/scriptsMin.ts'

const hash = (s: string) =>
  `&#39;sha256-${createHash('sha256').update(s).digest('base64')}&#39;`

/**
 * A page as it was before beta.11, when every page carried the pattern script: the same page with that script at the start of its
 * inline script, or as the only one, and its hash in the policy. A stored page from before is compared with this.
 */
export function withPattern(html: string): string {
  // the editor's page has no script and no policy
  if (html.includes(BASE_SCRIPT) || !html.includes('Content-Security-Policy'))
    return html
  for (const [tag, text] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    if (text === SCHEME_SCRIPT || !html.includes(hash(text!))) continue
    const joined = BASE_SCRIPT + (text!.startsWith(';') ? '' : ';') + text
    return html
      .replace(tag, () => `<script>${joined}</script>`)
      .replace(hash(text!), () => hash(joined))
  }
  const at = html.search(/<script (type="application|defer)|<\/body>/)
  return (
    html.slice(0, at) +
    `<script>${BASE_SCRIPT}</script>` +
    html.slice(at)
  ).replace(/script-src (&#39;none&#39;)?/, (_, none) =>
    none
      ? `script-src ${hash(BASE_SCRIPT)}`
      : `script-src ${hash(BASE_SCRIPT)} `,
  )
}
