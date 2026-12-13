import { dialogName } from '../document/names.ts'
import type { Node } from '../document/index.ts'

/** A dialog with no name for a screen reader: site-only (`SITE`), so the sentence never reaches a surface's client, which has no dialogs. */
export function checkDialogName(
  w: Node,
  say: (message: string, path: string) => void,
) {
  if (!dialogName(w))
    say(
      'A dialog needs a name: give it a heading, or set labelledBy to the text that names it.',
      'props.labelledBy',
    )
}
