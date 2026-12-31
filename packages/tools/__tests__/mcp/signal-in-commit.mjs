/** Loaded before the command: as a commit puts pages/about.json in its place, the process gets SIGTERM and the commit is held for `CULM_HOLD` ms. */
import fsp from 'node:fs/promises'
import { join } from 'node:path'
import { syncBuiltinESMExports } from 'node:module'

const { rename } = fsp
fsp.rename = async (from, to) => {
  if (String(to).endsWith(join('pages', 'about.json'))) {
    process.kill(process.pid, 'SIGTERM')
    await new Promise(r => setTimeout(r, Number(process.env.CULM_HOLD)))
  }
  return rename(from, to)
}
syncBuiltinESMExports()
