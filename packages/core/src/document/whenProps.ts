import { isObj } from './rules.ts'
import type { Node, Run } from './types.ts'

/** The props a `when` entry may change, each with the kinds that take it. */
export const WHEN_PROPS: Readonly<Record<string, readonly string[]>> = {
  disabled: ['button', 'field'],
  current: ['button', 'text'],
  label: ['button'],
  runs: ['text'],
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

type Wording = { i: number; runs?: Run[]; label?: string }
/** The words a text or a button shows in place of its own while a `when` entry holds: the entry's place, and its runs or its label. */
export const wordings = (w: Pick<Node, 'kind' | 'style'>): Wording[] =>
  list(w.style?.when).flatMap((x, i): Wording[] => {
    const p = isObj(x) && isObj(x.props) ? x.props : {}
    return w.kind === 'text' && Array.isArray(p.runs)
      ? [{ i, runs: p.runs as Run[] }]
      : w.kind === 'button' && typeof p.label === 'string'
        ? [{ i, label: p.label }]
        : []
  })

/** Every list of runs a node holds, with its path: its own, then one for each `when` entry that has words. */
export const runLists = (
  w: Pick<Node, 'kind' | 'style' | 'props'>,
): [string, Run[]][] => [
  ['props.runs', list(w.props?.runs) as Run[]],
  ...wordings(w).flatMap(({ i, runs }): [string, Run[]][] =>
    runs ? [[`style.when.${i}.props.runs`, runs]] : [],
  ),
]

/** A run of a compiled text that has words for a state: which wording it is part of, 0 for the text's own. */
export type WordRun = Run & { w?: number }

/** The tree with the words of each `when` entry put after a text's own, so that whatever styles, links or finds the fonts of a run sees them all. */
export function withWordings(w: Node): Node {
  const children = w.children?.map(withWordings)
  const same = !children || children.every((c, i) => c === w.children![i])
  const lists = w.kind === 'text' ? runLists(w) : []
  if (same && lists.length < 2) return w
  return {
    ...w,
    ...(children && { children }),
    ...(lists.length > 1 && {
      props: {
        ...w.props,
        runs: lists.flatMap(([, runs], k) =>
          runs.map((r): WordRun => ({ ...r, w: k })),
        ),
      },
    }),
  }
}
