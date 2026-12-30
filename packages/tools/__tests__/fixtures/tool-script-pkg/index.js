// A tool script that only shows it ran: it writes the tool names of the page's table on <html>.
const code = `(() => {
  const table = document.getElementById('culm-tools')
  if (!table) return
  const names = JSON.parse(table.textContent).map(t => (t.m ?? t).n)
  document.documentElement.setAttribute('data-culm-tool-names', names.join(' '))
})()`

export default {
  name: 'tool-script-pkg',
  version: 1,
  api: [2],
  runs: ['build', 'browser'],
  trust: 'in-page',
  // a form that waits for the visitor needs a second one, which here does nothing
  toolScript: { code, more: ';', table: 2 },
}
