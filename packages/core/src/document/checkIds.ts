/** Every check `culm check` runs, by id. The measure layer gives each its class; the registry reads the list to check what a plug-in may allow. */
export const CHECK_IDS = [
  'invalid',
  'off-screen',
  'overflow',
  'broken-word',
  'h-scroll',
  'overlap',
  'contrast',
  'tap-target',
  'column',
  'alignment',
  'symmetry',
  'rhythm',
  'empty-band',
  'line-length',
  'heading-order',
  'duplicate-heading',
  'stacked-row',
  'phone-order',
  'shape-covers',
  'shape-complex',
  'raw-colour',
  'unnamed-link',
  'stretched-button',
  'crowded-phone-row',
  'header-edge',
  'hero-bare',
  'orphan-heading',
  'bleed-gutter',
  'all-stacked',
  'no-accent',
  'chrome-as-inserted',
  'side-stripe',
  'gradient-text',
  'glow',
  'emoji-icon',
  'fonts',
  'motion-refused',
  'small-label',
  'cut-label',
  'cut-layer',
] as const

export type CheckId = (typeof CHECK_IDS)[number]

/** The checks that judge the design, and the two that cannot tell a slip from a choice (`small-label`, `cut-layer`), and a motion that stays static (`motion-refused`), as the page still shows its still version: reported as advice, and never a failure. */
export const ADVICE_CHECKS: readonly CheckId[] = [
  'stretched-button',
  'header-edge',
  'hero-bare',
  'orphan-heading',
  'bleed-gutter',
  'all-stacked',
  'no-accent',
  'chrome-as-inserted',
  'side-stripe',
  'gradient-text',
  'glow',
  'emoji-icon',
  'small-label',
  'cut-layer',
  'motion-refused',
]

/** The class 1 checks, which nothing may allow. A test holds this to the class of each check. */
export const CLASS_1_CHECKS: readonly CheckId[] = ['invalid']

const WORDS = ['text', 'button', 'field', 'menu', 'details', 'shape']
/** The kinds a check can be about, for the checks that are not about any block. `culm check` finds the rest wherever a block is drawn. */
const ABOUT: Partial<Record<CheckId, readonly string[]>> = {
  contrast: WORDS,
  'broken-word': WORDS,
  'line-length': WORDS,
  fonts: WORDS,
  'shape-covers': WORDS,
  'heading-order': ['text'],
  'duplicate-heading': ['text'],
  'orphan-heading': ['text'],
  'gradient-text': ['text', 'button'],
  'emoji-icon': ['text', 'button'],
  'stretched-button': ['button'],
  'stacked-row': ['row'],
  'raw-colour': ['shape'],
  'shape-complex': ['shape'],
  'small-label': ['shape'],
  'cut-label': ['shape'],
  // a block that is as its plug-in inserted it, which a written one is not
  'chrome-as-inserted': [],
}
/** Of the findings a block accepts, those a block of `kind` can have. A kind of a plug-in may have any but the last. */
export function acceptedOn(
  accept: Partial<Record<CheckId, string>> | undefined,
  kind: string,
  core: boolean,
): Partial<Record<CheckId, string>> | undefined {
  if (kind === 'instance') return undefined
  const kept = Object.entries(accept ?? {}).filter(([check]) => {
    const kinds = ABOUT[check as CheckId]
    return !kinds || kinds.includes(kind) || (!core && kinds.length > 0)
  })
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** The checks a node cannot `accept`, each with why. */
export const NEVER_ACCEPTED: Partial<Record<CheckId, string>> = {
  invalid: 'the page does not build',
  'unnamed-link': 'a screen reader has no name to read for it',
  'h-scroll': 'it is about the page and names no block',
}
