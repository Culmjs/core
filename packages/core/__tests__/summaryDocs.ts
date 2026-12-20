import type { Node } from '../src/document/index.ts'
import { n } from './surfaceKit.ts'
import { fs, put } from './validate/helpers.ts'

const answer = (id: string): Node =>
  n(id, 'text', { props: { level: 'p', runs: [{ text: 'Yes.' }] } })

/** The two documents whose output at 44d1871f `summaryBefore.ts` holds: a plain details, and four marked ones with layers, an opening and a phone rule. */
export const BEFORE_DOCS = () => {
  const d = (id: string, props: object, style?: object): Node => ({
    ...n(id, 'details', {
      props: { summary: `Q ${id}`, ...props },
      ...(style ? { style } : {}),
      children: [answer(`a${id}`)],
    }),
    slot: fs(),
  })
  return {
    plain: put(d('d1', {})),
    marked: put(
      d(
        'd1',
        { marker: 'chevron', markerMs: 200, foldOn: 'phone' },
        {
          hover: { bg: 'bg' },
          open: { bg: 'ink', color: 'bg' },
          dark: { bg: 'ink' },
          base: {
            padding: 8,
            transition: { what: 'all', ms: 200, ease: 'smooth', opening: true },
          },
        },
      ),
      d('d2', { marker: 'plus', markerMs: 100 }),
      d('d3', { marker: 'chevron-end' }),
      d('d4', { marker: 'none' }, { phone: { padding: 4 } }),
    ),
  }
}
