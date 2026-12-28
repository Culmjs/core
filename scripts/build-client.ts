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
    export { ok as checkEffectShader, ok as checkShader }
    export const refusal = () => ''`,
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

const bundle = (entry: string, plugins: Plugin[] = [], minify = true) =>
  build({
    absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
    entryPoints: [
      fileURLToPath(
        new URL(`../packages/surface/src/${entry}`, import.meta.url),
      ),
    ],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    minify,
    metafile: true,
    conditions: ['@culmjs/source'],
    legalComments: 'none',
    // both files hold shapes of core's icon table, and products copy them to their own path
    banner: {
      js: '/*! @culmjs/surface, MIT. Includes Lucide icons (ISC) and portions from Feather (MIT): see the THIRD_PARTY_NOTICES file of @culmjs/surface. */',
    },
    plugins,
    write: false,
  })
const textOf = (r: Awaited<ReturnType<typeof bundle>>) => r.outputFiles[0]!.text
export const renderClient = async () =>
  textOf(await bundle('client.ts', [surfaceOnly]))
export const renderClientIcons = async () =>
  textOf(await bundle('clientIcons.ts'))

/** What the client is made of: each file with code in it, the files in it that import that one, the files that hold what only a site needs, and the bundle with its names kept. */
export async function clientParts() {
  const r = await bundle('client.ts', [surfaceOnly], false)
  const inputs = Object.values(r.metafile.outputs)[0]!.inputs
  const used = Object.keys(inputs).filter(f => inputs[f]!.bytesInOutput > 0)
  const files = new Map(
    used.map(f => [
      f,
      used.filter(by => r.metafile.inputs[by]!.imports.some(i => i.path === f)),
    ]),
  )
  const homes = new Set(
    ['compile/siteParts.ts', 'validate/siteChecks.ts'].flatMap(f =>
      r.metafile.inputs[`packages/core/src/${f}`]!.imports.map(i => i.path),
    ),
  )
  return { files, homes, text: textOf(r) }
}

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
