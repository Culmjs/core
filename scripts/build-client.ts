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

/** `source` with a piece swapped, which must be there: a renamed one would come back into the client unseen. */
export const replaced = (
  source: string,
  what: string | RegExp,
  by: () => string,
) => {
  const out = source.replace(what, by)
  if (out === source) throw new Error(`${what} is not found.`)
  return out
}

/**
 * What a surface never reaches, by file of core: a picture's size set is planned for a published page alone, and no surface runs a GPU
 * effect, so the shader of a plug-in is judged in Node, where the site is built. The icons keep their names, which validation reads.
 */
const LEFT_OUT: Record<string, (source: string) => string> = {
  'document/icons.ts': source => {
    const names = Object.entries(ICONS).map(([k, v]) => [
      k,
      OWN_ICONS.includes(k) ? v : '',
    ])
    return replaced(source, ICON_TABLE, () =>
      JSON.stringify(Object.fromEntries(names)),
    )
  },
  'document/shader/check.ts': () => `
    const ok = () => ({ ok: true, cost: { passes: 0, reads: 0, ops: 0, bytes: 0 } })
    export { ok as checkEffectShader, ok as checkShader }
    export const refusal = () => ''`,
  // a surface refuses every embed (`surface.embed`): its checks read the names of the providers, and nothing else of their rows
  'document/embed.ts': source =>
    replaced(
      replaced(
        source,
        /^    (?:name|re|src|page|allow|poster|h|q|form): .*,\n/gm,
        () => '',
      ),
      'new Set(Object.values(EMBEDS).map(s => new URL(s.src).origin))',
      () => '[]',
    ),
  // a surface has no heading with an address, and the ids of its blocks have one spelling
  'document/sections.ts': source =>
    replaced(
      replaced(source, 'partNamed(m[3]!)', () => 'm[3]!'),
      'oneSpelling(p.anchor)',
      () => 'p.anchor',
    ),
  // nothing of a surface reads the size of a font file
  'style/fonts.ts': source => replaced(source, / bytes: \d+,?/g, () => ''),
  // the hash of a plug-in's tool script is for the tag of a built page: SHA-256 stays out, and a registry of the client says so to a build
  'registry/registry.ts': source =>
    replaced(
      source,
      'integrity: integrityOf(data),',
      () =>
        `get integrity(): string { throw new Error('Build a site with a registry of @culmjs/core: one of @culmjs/surface/client has no integrity for a tool script.') },`,
    ),
  'compile/pictures.ts': () => `
    export const planPictures = () => new Map()
    export const pictureAttrs = () => undefined`,
}
/**
 * What a surface always is where it is checked and drawn (`compileSurface`), by how core's code reads it. The client has the value in place of the
 * read, so esbuild drops the branches of a page and of the editor. `build-client.spec.ts` compares each with what a surface really has there.
 */
export const SURFACE_IS: Record<string, string | boolean | undefined> = {
  'ctx.mode': 'live',
  'ctx.surface': true,
  'ctx.parts': undefined,
  'ctx.follow': undefined,
  'ctx.mail': undefined,
  'ctx.tools': undefined,
  'ctx.fires': undefined,
  'ctx.rows': undefined,
  'ctx.pictures': undefined,
  'ctx.picturePlans': undefined,
  'c.site': undefined,
}
/** What is written in place of `read`, which is `name`, with a `b.` before it where a kind is built. */
type Swap = (name: string, read: string) => string
const constant: Swap = name => String(JSON.stringify(SURFACE_IS[name]))
const asSurface = (file: string, source: string, swap: Swap) => {
  const reads = file.startsWith('compile/')
    ? /(?<![\w.])(?:b\.)?(ctx\.\w+)/g
    : file.startsWith('validate/')
      ? /(?<![\w.])(c\.site)\b/g
      : undefined
  return reads
    ? source.replace(reads, (read, name: string) =>
        Object.hasOwn(SURFACE_IS, name) ? swap(name, read) : read,
      )
    : source
}

const surfaceOnly = (swap = constant): Plugin => ({
  name: 'surface-only',
  setup(b) {
    b.onLoad({ filter: /[\\/]core[\\/]src[\\/]/ }, a => {
      const file = a.path.replaceAll('\\', '/').split('/core/src/').pop()!
      const source = readFileSync(a.path, 'utf8')
      return {
        contents: asSurface(file, LEFT_OUT[file]?.(source) ?? source, swap),
        loader: 'ts',
      }
    })
  },
})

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
  textOf(await bundle('client.ts', [surfaceOnly()]))
/** The client with each read of `SURFACE_IS` left in place and passed to a global `surfaceRead(name, value)`, for the test. */
export const renderReads = async () =>
  textOf(
    await bundle('client.ts', [
      surfaceOnly((name, read) => `globalThis.surfaceRead('${name}', ${read})`),
    ]),
  )
export const renderClientIcons = async () =>
  textOf(await bundle('clientIcons.ts'))

/** What the client is made of: each file with code in it, the files in it that import that one, the files that hold what only a site needs, and the bundle with its names kept. */
export async function clientParts() {
  const r = await bundle('client.ts', [surfaceOnly()], false)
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
