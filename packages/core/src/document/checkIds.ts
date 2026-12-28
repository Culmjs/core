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
  'chart-label',
  'chart-language',
  'pinned-clip',
] as const

export type CheckId = (typeof CHECK_IDS)[number]

/** The checks that judge the design, and the two that cannot tell a slip from a choice (`small-label`, `cut-layer`), a chart with no label (`chart-label`) or in a language whose numbers Culm does not know (`chart-language`), a motion that stays static (`motion-refused`), as the page still shows its still version, and a pinned row that only motion can show whole (`pinned-clip`): reported as advice, and never a failure. */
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
  'chart-label',
  'chart-language',
  'motion-refused',
  'pinned-clip',
]

/** The class 1 checks, which nothing may allow. A test holds this to the class of each check. */
export const CLASS_1_CHECKS: readonly CheckId[] = ['invalid']

/** The checks a node cannot `accept`, each with why. */
export const NEVER_ACCEPTED: Partial<Record<CheckId, string>> = {
  invalid: 'the page does not build',
  'unnamed-link': 'a screen reader has no name to read for it',
  'h-scroll': 'it is about the page and names no block',
}
