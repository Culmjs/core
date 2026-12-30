/** `node` is the `data-id` before the first `~`; `row` the UTF-8 text of the `k<hex>` segment, if any. */
export function nodeOf(dataId: string): { node: string; row?: string } {
  const [node, ...rest] = dataId.split('~') as [string, ...string[]]
  const key = rest.find(s => /^k([0-9a-f]{2})*$/.test(s))
  try {
    if (key)
      return {
        node,
        row: decodeURIComponent(key.slice(1).replace(/../g, '%$&')),
      }
  } catch {
    // not UTF-8: no row
  }
  return { node }
}
