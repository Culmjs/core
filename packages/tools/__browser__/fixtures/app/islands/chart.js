// The chart: one bar for each row the page's "items" source answers. With no key the read is refused and the fallback stays.
export default async function (el, s, ctx) {
  const rows = await ctx.load('items')
  rows.forEach(r => {
    const b = document.createElement('div')
    b.style.cssText = `height:8px;margin:2px;background:#25a;width:${r.title.length * 6}px`
    el.append(b)
  })
}
