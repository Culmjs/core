// Stage 10a measurement spike. Throwaway: production code never imports this file.
//   node --conditions=@culmjs/source --import tsx scripts/read-spike.ts
// Writes each page of the sample application and of site-basic, as built (`.html`) and as its text (`.txt`), to
// packages-private/read-compare/out/task1/.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Parser } from 'htmlparser2'
import { buildSite } from '../packages/tools/src/build/bundle.ts'
import { openProject } from '../packages/tools/src/folder/project.ts'
import { sampleApp } from '../packages/tools/__browser__/fixtures/sample-app.ts'

const SKIP = new Set(['script', 'style', 'template', 'svg'])
const BLOCK = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'div',
  'section',
  'tr',
  'br',
])

/** The text a reader gets from a page: body text, one line per block, whitespace collapsed. */
export function extractText(html: string): string {
  let body = 0
  let skip = 0
  const hidden: boolean[] = []
  let out = ''
  const parser = new Parser({
    onopentag(name, attrs) {
      const off = SKIP.has(name) || attrs['aria-hidden'] === 'true'
      hidden.push(off)
      if (off) skip++
      if (name === 'body') body++
      if (BLOCK.has(name)) out += '\n'
    },
    ontext(text) {
      if (body && !skip) out += text
    },
    onclosetag(name) {
      if (hidden.pop()) skip--
      if (name === 'body') body--
      if (BLOCK.has(name)) out += '\n'
    },
  })
  parser.write(html)
  parser.end()
  return out
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

async function pages(site: string, dir: string, out: string) {
  const built = await buildSite(await openProject(dir))
  if (!built.ok) throw new Error(JSON.stringify(built.problems))
  const names: string[] = []
  for (const f of built.files.filter(f => f.endsWith('.html'))) {
    const page =
      f === 'index.html'
        ? 'index'
        : f.replace(/\/index\.html$/, '').replace(/\//g, '-')
    const html = await readFile(join(built.out, f), 'utf8')
    await writeFile(join(out, `${site}.${page}.html`), html)
    await writeFile(join(out, `${site}.${page}.txt`), extractText(html) + '\n')
    names.push(page)
  }
  return names
}

async function main() {
  const out = fileURLToPath(
    new URL('../packages-private/read-compare/out/task1/', import.meta.url),
  )
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  const app = await sampleApp({ after() {} } as never)
  const basic = await mkdtemp(join(tmpdir(), 'read-spike-basic-'))
  await cp(
    fileURLToPath(
      new URL(
        '../packages/tools/__tests__/fixtures/site-basic',
        import.meta.url,
      ),
    ),
    basic,
    { recursive: true },
  )
  console.log('app', await pages('app', app, out))
  console.log('site-basic', await pages('site-basic', basic, out))
  await rm(app, { recursive: true, force: true })
  await rm(basic, { recursive: true, force: true })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main()
