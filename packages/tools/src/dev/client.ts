/** Appears in the served pages and in no file `culm build` writes. */
export const CLIENT_MARKER = 'culm-dev-client'

/**
 * The browser side of `culm dev`: reloads on `reload`, and on `problems` draws an overlay of file:line:column, the message and the allowed values.
 * A call the site's policy blocks (`securitypolicyviolation`) is listed at the foot of the page with the blocked address and the nearest `data-id`.
 * Every piece of text goes in with textContent, so a message cannot inject HTML.
 */
export const CLIENT_SCRIPT = `/* ${CLIENT_MARKER} */
(function () {
  // a page that changes in place runs its inline scripts again: one event stream is enough, and the browser allows six
  if (window.__culmDev) return
  window.__culmDev = 1
  var box = null
  function clear() {
    if (box) box.remove()
    box = null
  }
  function line(parent, text, css) {
    var d = document.createElement('div')
    d.textContent = text
    d.style.cssText = css || ''
    parent.appendChild(d)
  }
  function draw(problems) {
    clear()
    box = document.createElement('div')
    box.id = 'culm-dev-overlay'
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;overflow:auto;padding:24px;background:rgba(20,20,20,.95);color:#fff;font:14px/1.5 ui-monospace,monospace'
    line(box, 'Culm: ' + problems.length + ' problem' + (problems.length === 1 ? '' : 's') + ' (the page shown is the last good one)', 'font-weight:700;margin-bottom:16px')
    problems.forEach(function (p) {
      var item = document.createElement('div')
      item.style.cssText = 'margin-bottom:16px'
      var where = [p.file, p.line, p.column].filter(function (x) { return x !== undefined && x !== null }).join(':')
      if (where) line(item, where, 'color:#fca5a5')
      line(item, String(p.message))
      if (p.allowed && p.allowed.length) line(item, 'Allowed: ' + p.allowed.join(', '), 'color:#a7f3d0')
      box.appendChild(item)
    })
    document.body.appendChild(box)
  }
  var vbox = null
  var seen = {}
  document.addEventListener('securitypolicyviolation', function (e) {
    var uri = e.blockedURI || ''
    var key = e.effectiveDirective + ' ' + uri
    if (seen[key]) return
    seen[key] = 1
    var near = ''
    try {
      var els = document.querySelectorAll('[src],[href],[action],[poster]')
      for (var i = 0; i < els.length && !near; i++) {
        var a = els[i]
        var v = a.src || a.href || a.action || a.getAttribute('poster') || ''
        if (uri && typeof v === 'string' && v.indexOf(uri) === 0) {
          var h = a.closest('[data-id]')
          near = h ? h.getAttribute('data-id') : '<' + a.tagName.toLowerCase() + '>'
        }
      }
    } catch (_) {}
    if (!vbox) {
      vbox = document.createElement('div')
      vbox.id = 'culm-dev-blocked'
      vbox.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483646;max-height:30vh;overflow:auto;padding:8px 12px;background:rgba(120,20,20,.95);color:#fff;font:12px/1.4 ui-monospace,monospace'
      line(vbox, 'Blocked by the site policy:', 'font-weight:700')
      document.body.appendChild(vbox)
    }
    line(vbox, e.effectiveDirective + ' refused ' + (uri || '(nothing)') + (near ? ' near ' + near : ''))
  })
  var es = new EventSource('/__culm/events')
  es.addEventListener('reload', function () { location.reload() })
  es.addEventListener('problems', function (e) {
    try { draw(JSON.parse(e.data)) } catch (_) {}
  })
})()
`
