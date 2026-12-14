import { dialogName } from '../document/names.ts'
import type { Node } from '../document/index.ts'

/**
 * A dialog with no name for a screen reader: site-only (`SITE`), so the sentences never reach a surface's client, which has no dialogs.
 * `has` finds a node the way the compiler does (`targets`), so a name the compiler would not write is refused.
 */
export function checkDialogName(
  w: Node,
  has: (id: string) => boolean,
  say: (message: string, path: string) => void,
) {
  if (dialogName(w, has)) return
  if (w.kind === 'free')
    return say('A dialog needs a name: give it a heading.', 'props.layer')
  const by = w.props?.labelledBy
  say(
    typeof by === 'string'
      ? `A dialog's labelledBy names ${by}, which is not on this page, so the dialog has no name: point labelledBy at the text that names it, or give the dialog a heading.`
      : 'A dialog needs a name: give it a heading, or set labelledBy to the text that names it.',
    'props.labelledBy',
  )
}
