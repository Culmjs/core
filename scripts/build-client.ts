// Bundles packages/surface/src/client.ts for the browser. Run by the surface
// package's `prepack` and by tests; the output is never committed.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'

export function renderClient(): string {
  return buildSync({
    entryPoints: [
      fileURLToPath(
        new URL('../packages/surface/src/client.ts', import.meta.url),
      ),
    ],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    minify: true,
    conditions: ['@culmjs/source'],
    legalComments: 'none',
    // the bundle holds core's icon table, and products copy this one file to their own path
    banner: {
      js: '/*! @culmjs/surface, MIT. Includes Lucide icons (ISC) and portions from Feather (MIT): see the THIRD_PARTY_NOTICES file of @culmjs/surface. */',
    },
    write: false,
  }).outputFiles[0].text
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const out = process.argv[2]
  if (!out) {
    console.error('Usage: build-client.ts <output-file>')
    process.exit(1)
  }
  writeFileSync(resolve(out), renderClient())
}
