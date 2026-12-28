/** `node` is the `data-id` before the first `~`; `row` the UTF-8 text of the `k<hex>` segment, if any. */
export function nodeOf(dataId: string): { node: string; row?: string } {
  const [node, ...rest] = dataId.split('~') as [string, ...string[]]
  for (const s of rest) {
    const hex = /^k((?:[0-9a-f]{2})*)$/.exec(s)?.[1]
    if (hex !== undefined)
      try {
        return {
          node,
          row: new TextDecoder('utf-8', { fatal: true }).decode(
            Uint8Array.from(hex.match(/../g) ?? [], h => parseInt(h, 16)),
          ),
        }
      } catch {
        return { node } // not UTF-8: no row
      }
  }
  return { node }
}
