import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { approvePackage } from '../../src/packages/approve.ts'
import { addTarball } from '../../src/packages/add.ts'
import { readLock } from '../../src/packages/lock.ts'
import { edit } from '../cuj/kit.ts'
import { copyFixture } from '../fixtures.ts'
import { fixtureFiles, tgz } from './kit.ts'

export const yes = async () => true
export const no = async () => false

/** The fixture package (`shop`) added to a copy of the fixture site, and nothing else: unapproved, unused. */
export async function withShop(files?: Map<string, string>) {
  const dir = await copyFixture('site-basic')
  const added = await addTarball(
    dir,
    await tgz(files ?? (await fixtureFiles())),
    {
      from: 'shop@1.0.0',
    },
  )
  if (!added.ok) throw new Error(JSON.stringify(added))
  return dir
}

/** site.json declares the source the package asks for, and culm.json binds it. */
export async function bindShop(dir: string, trusted = false) {
  await edit(
    dir,
    'site.json',
    ['backends'],
    [{ name: 'api', url: 'https://api.example.com/v1' }],
  )
  await edit(
    dir,
    'site.json',
    ['liveSources'],
    [{ name: 'shopProducts', backend: 'api', path: '/products' }],
  )
  await edit(dir, 'culm.json', ['packages'], {
    shop: {
      sources: { products: 'shopProducts' },
      ...(trusted ? { trusted: true } : {}),
    },
  })
}

/** `{ "use": "shop/price-table" }` on the about page. */
export async function useShop(
  dir: string,
  settings: Record<string, unknown> = { plan: 'Pro' },
) {
  const about = join(dir, 'pages/about.json')
  const t = await readFile(about, 'utf8')
  await writeFile(
    about,
    t.replace(
      '"children": [',
      `"children": [
      ${JSON.stringify({ use: 'shop/price-table', id: 'pt1', ...settings })},`,
    ),
  )
}

/** A site that uses the package, bound and approved. */
export async function approvedShop(opts: { trusted?: boolean } = {}) {
  const dir = await withShop()
  await bindShop(dir, opts.trusted)
  await useShop(dir)
  const r = await approvePackage(dir, 'shop', yes)
  if (!r.ok) throw new Error(JSON.stringify(r))
  return dir
}

export const lockText = (dir: string) =>
  readFile(join(dir, 'culm.lock.json'), 'utf8')
export const lockOf = (dir: string) => readLock(dir)
