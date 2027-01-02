import type { Node } from '../document/index.ts'
import { isObj } from '../document/rules.ts'

/** What a range with a list as its value, a handle for each number, needs beside it. A surface refuses every such field (`surfaceProblems`), so only a site runs this. */
export function checkRangeHandles(
  w: Node,
  say: (message: string, path?: string) => void,
) {
  const p: Record<string, unknown> = isObj(w.props) ? w.props : {}
  if (!Array.isArray(p.value)) return
  if (p.input !== 'range')
    return say('Only a range field takes a list as its value.', 'props.value')
  // a list that is not of numbers is refused with every other prop's type
  const list = p.value as number[]
  if (list.length < 2 || !list.every(Number.isFinite)) return
  const base = isObj(w.style) && isObj(w.style.base) ? w.style.base : {}
  if (list.some((v, i) => i && v < list[i - 1]!))
    say(
      'Its value is not in order: write the numbers from low to high.',
      'props.value',
    )
  else if (list[0]! < (typeof p.min === 'number' ? p.min : 0))
    say('Its value is below its min.', 'props.value')
  else if (list.at(-1)! > (typeof p.max === 'number' ? p.max : 100))
    say('Its value is above its max.', 'props.value')
  else if (base.appearance !== 'none')
    say(
      'A range with more than one handle is drawn from its style, since the line of one browser slider would hide the handles of another: set style.base.appearance to "none".',
      'props.value',
    )
}
