import { isObj } from './rules.ts'

/** The one colour scheme a visitor can get, or undefined when there are two: the look is `auto`, or a button sets the scheme. */
export function onlyScheme(site: unknown): 'light' | 'dark' | undefined {
  if (!isObj(site) || !isObj(site.look)) return undefined
  const { dark } = site.look
  if (dark !== 'light' && dark !== 'dark') return undefined
  // it is asked of documents not yet judged, so it assumes no shape and bounds nothing by depth
  const seen = new Set<unknown>()
  const todo: unknown[] = [
    site.header,
    site.footer,
    site.pages,
    site.components,
    // a language may change the button
    site.languages,
  ]
  while (todo.length) {
    const v = todo.pop()
    if (typeof v !== 'object' || v === null || seen.has(v)) continue
    seen.add(v)
    if (typeof (v as { scheme?: unknown }).scheme === 'string') return undefined
    for (const x of Object.values(v)) todo.push(x)
  }
  return dark
}
