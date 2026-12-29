/** Loaded before the command: the process gets SIGTERM as soon as the folder of a Chrome profile is made. */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'

const signal = prefix =>
  String(prefix).includes('culm-chrome-') &&
  process.kill(process.pid, 'SIGTERM')
const { mkdtempSync } = fs
fs.mkdtempSync = (...a) => {
  const made = mkdtempSync(...a)
  signal(a[0])
  return made
}
// the way that leaves the folder: the signal is handled before the code after the wait runs
const { mkdtemp } = fsp
fsp.mkdtemp = async (...a) => {
  const made = await mkdtemp(...a)
  if (signal(a[0])) await new Promise(r => setImmediate(() => setImmediate(r)))
  return made
}
syncBuiltinESMExports()
