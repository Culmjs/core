// What the page tools and the list tools share; each shipped file holds its own copy.
// eslint-disable-next-line no-restricted-globals -- a page script: only gen-scripts.ts reads this file
export const d = document
// eslint-disable-next-line no-restricted-globals -- the same
export const w = window
/** The words of a `data-s-` attribute, or none. */
export const ga = (e: Element, k: string) => e.getAttribute('data-s-' + k) || ''
export const label = (e: Element) =>
  (e.querySelector('[data-s-label]') || e) as HTMLElement

/** Every action on the page: its element, verb, node and value, and whether `mark` has not wired the element yet. */
export function each<E extends HTMLElement>(
  mark: string,
  f: (e: E, verb: string, arg: string, by: string, fresh: boolean) => void,
) {
  d.querySelectorAll<E>('[data-s-on]').forEach(e => {
    const fresh = !(e as unknown as Record<string, unknown>)[mark]
    ga(e, 'on')
      .split(' ')
      .forEach(s => {
        const [, v, a, b] = s.split(':')
        f(e, v, a, b, fresh)
      })
    ;(e as unknown as Record<string, unknown>)[mark] = 1
  })
}
