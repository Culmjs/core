// Bundles the browser entries of packages/surface. Run by the surface package's `prepack` and by tests; the output is never committed.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, type Plugin } from 'esbuild'
import { ICONS } from '../packages/core/src/document/icons.ts'

/** The icons Culm draws itself: a ticked box and a folded menu. */
const OWN_ICONS = ['check', 'menu']
const ICON_TABLE =
  /Object\.freeze\(\{\n[\s\S]*?\n\} satisfies Record<string, string>\)/

/**
 * What a surface never reaches, by file of core: a picture's size set is planned for a published page alone, and no surface runs a GPU
 * effect, so the shader of a plug-in is judged in Node, where the site is built. The icons keep their names, which validation reads.
 */
const LEFT_OUT: Record<string, (source: string) => string> = {
  'document/icons.ts': source => {
    if (!ICON_TABLE.test(source)) throw new Error('No icon table found.')
    const names = Object.entries(ICONS).map(([k, v]) => [
      k,
      OWN_ICONS.includes(k) ? v : '',
    ])
    return source.replace(ICON_TABLE, () =>
      JSON.stringify(Object.fromEntries(names)),
    )
  },
  'document/shader/check.ts': () => `
    const ok = () => ({ ok: true, cost: { passes: 0, reads: 0, ops: 0, bytes: 0 } })
    export { ok as checkEffectShader, ok as checkShader }`,
  'compile/pictures.ts': () => `
    export const planPictures = () => new Map()
    export const pictureAttrs = () => undefined`,
}
const surfaceOnly: Plugin = {
  name: 'surface-only',
  setup(b) {
    b.onLoad({ filter: /[\\/]core[\\/]src[\\/]/ }, a => {
      const file = a.path.replaceAll('\\', '/').split('/core/src/').pop()!
      const swap = LEFT_OUT[file]
      return swap
        ? { contents: swap(readFileSync(a.path, 'utf8')), loader: 'ts' }
        : undefined
    })
  },
}

async function render(entry: string, plugins: Plugin[] = []): Promise<string> {
  const r = await build({
    entryPoints: [
      fileURLToPath(
        new URL(`../packages/surface/src/${entry}`, import.meta.url),
      ),
    ],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    minify: true,
    conditions: ['@culmjs/source'],
    legalComments: 'none',
    // both files hold shapes of core's icon table, and products copy them to their own path
    banner: {
      js: '/*! @culmjs/surface, MIT. Includes Lucide icons (ISC) and portions from Feather (MIT): see the THIRD_PARTY_NOTICES file of @culmjs/surface. */',
    },
    plugins,
    write: false,
  })
  return r.outputFiles![0]!.text
}
export const renderClient = () => render('client.ts', [surfaceOnly])
export const renderClientIcons = () => render('clientIcons.ts')

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [client, icons] = process.argv.slice(2)
  if (!client || !icons) {
    console.error('Usage: build-client.ts <client-file> <icons-file>')
    process.exit(1)
  }
  writeFileSync(resolve(client), await renderClient())
  writeFileSync(resolve(icons), await renderClientIcons())
}
