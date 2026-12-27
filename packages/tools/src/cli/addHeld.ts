import { fontSlug, ICON_NAME_RE } from '@culmjs/core'
import { fetchFor, type FetchOptions } from '../folder/fetch.ts'
import { readHeld } from '../folder/held.ts'
import type { Located } from '../folder/plugins.ts'
import type { Project } from '../folder/project.ts'
import { line } from '../packages/approve.ts'

type Added = { ok: true; said: string } | { ok: false; problems: Located[] }

const bad = (message: string): Added => ({
  ok: false,
  problems: [{ code: 'INVALID_OPERATION', message }],
})

/** Runs the fetch of an MCP write for operations that only name what to fetch; nothing is applied to the site. */
async function hold(
  { dir, loaded, registry }: Project,
  ops: unknown[],
  o?: FetchOptions,
): Promise<Located[]> {
  // the site's text says which alphabets a font needs, so a site that cannot be read is refused; one with other problems is not:
  // the font it lacks may be one of them
  if (!loaded.doc) return loaded.problems
  const r = await fetchFor(dir, loaded.doc, ops, { registry, ...o })
  // the place in the batch means nothing to a person who sent none
  return r.ok
    ? []
    : r.problems.map(p => ({ ...p, op: undefined, path: undefined }))
}

const heldFont = async (dir: string, slug: string) => {
  const { fonts } = await readHeld(dir)
  return Object.hasOwn(fonts, slug) ? fonts[slug] : undefined
}

/** `culm add font`: a Google family into fonts/<name>, with its licence. */
export async function addFont(
  project: Project,
  family: string,
  weights: string | undefined,
  italic: boolean,
  o?: FetchOptions,
): Promise<Added> {
  const google = family.replace(/^google:/, '')
  const slug = fontSlug(google)
  const before = await heldFont(project.dir, slug)
  const problems = await hold(
    project,
    [
      {
        op: 'setFonts',
        fonts: [
          {
            google,
            ...(weights !== undefined
              ? { weights: weights.split(',').map(Number) }
              : {}),
            italic,
          },
        ],
      },
    ],
    o,
  )
  if (problems.length) return { ok: false, problems }
  const font = await heldFont(project.dir, slug)
  if (!font)
    return bad(
      `fonts/${slug} was fetched and cannot be read back: look at its font.json and at the files that names.`,
    )
  const faces = [
    ...new Set(
      font.files.map(
        f =>
          `${[f.weight].flat().join('-')}${f.style === 'italic' ? ' italic' : ''}`,
      ),
    ),
  ].join(', ')
  const lacks = (weights ?? '400,700')
    .split(',')
    .map(Number)
    .filter(
      w =>
        !font.files.some(f => {
          const [lo, hi = lo] = [f.weight].flat() as [number, number?]
          return f.style !== 'italic' && lo <= w && w <= hi
        }),
    )
  const same = JSON.stringify(before?.files) === JSON.stringify(font.files)
  return {
    ok: true,
    said: `${same ? `fonts/${slug} already holds` : `Added to fonts/${slug}:`} ${font.family} ${faces} (${font.licence}).\n${lacks.length ? `${font.family} has no ${lacks.join(', ')}: a text of that weight is drawn with the nearest one here.\n` : ''}To use it, put "up:${slug}" in "fonts" in site.json and name it in the look ("headingFont" or "bodyFont") or in a style's "font".\n`,
  }
}

/** `culm add icon`: Iconify icons into assets/icons/<set>, each set with its licence. */
export async function addIcons(
  project: Project,
  names: string[],
  o?: FetchOptions,
): Promise<Added> {
  // the fetch takes a name it cannot read for a drawn-in icon and leaves it alone, so it is refused here
  const wrong = names.find(n => n.length > 80 || !ICON_NAME_RE.test(n))
  if (wrong !== undefined)
    return bad(
      `"${line(wrong, 80)}" is not an icon name; write <set>:<name>, such as lucide:camera (the sets are listed at icon-sets.iconify.design).`,
    )
  const problems = await hold(
    project,
    names.map(name => ({ op: 'add', node: { kind: 'icon', props: { name } } })),
    o,
  )
  if (problems.length) return { ok: false, problems }
  return {
    ok: true,
    said: `Held in assets/icons, each set with its LICENSE: ${[...new Set(names)].join(', ')}.\nTo use one, give an icon "name": "${names[0]}" or a button "icon": "${names[0]}".\n`,
  }
}
