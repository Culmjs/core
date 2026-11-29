// The chart: one bar for each row the page's "items" source answers. With no key the read is refused and the fallback stays.
export default async function (el, s, ctx) {
  const rows = await ctx.load('items')
  rows.forEach(r => {
    const b = document.createElement('div')
    b.style.cssText = `height:8px;margin:2px;background:#25a;width:${r.title.length * 6}px`
    el.append(b)
  })
  el.addEventListener('culm-act', e => {
    const { name, input, reply } = e.detail
    if (name != 'highlight') return
    e.preventDefault()
    const bar = el.children[input.row]
    if (bar) bar.style.background = '#e60'
    reply({ found: !!bar })
  })
}
