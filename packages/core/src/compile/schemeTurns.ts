import { walk, type Node, type SiteDocument } from '../document/index.ts'
import { runsIn } from '../registry/island.ts'
import { toolPlans } from '../validate/index.ts'
import type { CompileOptions } from './page.ts'
import { SITE_PARTS, type SiteParts } from './siteParts.ts'

/** Whether something on a page may change the site's scheme: a scheme button, and maybe a script that is not Culm's, which is a host's, a plug-in's tool script (`tools`) or an island in the page (a frame is a document of its own). */
export function schemeTurns(
  shell: Node,
  o: CompileOptions,
  tools: boolean,
): boolean {
  let turns = tools || !!o.hostScripts?.length
  const islands = new Map(o.registry.islands().map(i => [i.name, i]))
  walk(shell, w => {
    const def =
      w.kind === 'island' ? islands.get(w.props?.island as string) : undefined
    turns ||=
      !!w.on?.some(t => 'scheme' in t.do) ||
      (!!def && !def.drawn && runsIn(def, w.props) === 'page')
  })
  return turns
}

/** `SITE_PARTS` for one page, whose code is coloured for the schemes a visitor can see there. */
export const pageParts = (
  doc: SiteDocument,
  pageId: string,
  o: CompileOptions,
): SiteParts => ({
  ...SITE_PARTS,
  colourCode: (root, look, styles) =>
    SITE_PARTS.colourCode(
      root,
      look,
      styles,
      schemeTurns(
        root,
        o,
        // the tools the page declares: which of them it draws is known once it is written
        doc.agents?.tools === true &&
          !!o.registry.toolScript() &&
          toolPlans(doc, o.registry, pageId).length > 0,
      ),
    ),
})
