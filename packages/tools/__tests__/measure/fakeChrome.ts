import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * A program that speaks Chrome's DevTools pipe and opens pages, for what a real Chrome does only by chance: freezing, or answering late. `body` is
 * CommonJS that may set `on[method] = (m, send) => …` to answer a method itself; every other one is answered at once. Each method received is a line of `log`.
 */
export async function fakeChrome(folder: string, body = '') {
  const dir = await mkdtemp(join(folder, 'culm-fake-'))
  const log = join(dir, 'log')
  const pids = join(dir, 'pids')
  await writeFile(log, '')
  await writeFile(pids, '')
  await writeFile(
    join(dir, 'chrome.cjs'),
    `const fs = require('node:fs')
fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n')
const out = fs.createWriteStream(null, { fd: 4 })
const send = m => out.write(JSON.stringify(m) + '\\0')
const answer = (m, result = {}) => send({ id: m.id, sessionId: m.sessionId, result })
let pages = 0
const on = {
  'Browser.getVersion': m => answer(m, { product: 'Fake/1' }),
  'Browser.close': () => process.exit(0),
  'Target.createTarget': m => {
    const targetId = 'T' + ++pages
    answer(m, { targetId })
    send({ method: 'Target.attachedToTarget', params: { sessionId: 'S' + pages, waitingForDebugger: true, targetInfo: { type: 'page', targetId } } })
  },
}
${body}
let buf = ''
fs.createReadStream(null, { fd: 3 }).on('data', d => {
  buf += d
  let i
  while ((i = buf.indexOf('\\0')) >= 0) {
    const m = JSON.parse(buf.slice(0, i))
    buf = buf.slice(i + 1)
    fs.appendFileSync(${JSON.stringify(log)}, m.method + '\\n')
    ;(on[m.method] ?? answer)(m)
  }
})
`,
  )
  const executable = join(dir, 'chrome')
  await writeFile(
    executable,
    `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'chrome.cjs')}"\n`,
    { mode: 0o755 },
  )
  return {
    executable,
    /** How often Chrome was sent a method. */
    async sent(method: string) {
      const lines = (await readFile(log, 'utf8')).split('\n')
      return lines.filter(l => l === method).length
    },
    /** How many were started, and how many of them still run. */
    async count() {
      const all = (await readFile(pids, 'utf8')).split('\n').filter(Boolean)
      const open = all.filter(pid => {
        try {
          return process.kill(+pid, 0)
        } catch {
          return false
        }
      })
      return { started: all.length, open: open.length }
    },
  }
}
