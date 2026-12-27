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
  'small-label',
  'cut-label',
  'cut-layer',
] as const

export type CheckId = (typeof CHECK_IDS)[number]

/** The checks that judge the design, not what a visitor meets: reported as advice, and never a failure. */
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
]

/** The class 1 checks, which nothing may allow. A test holds this to the class of each check. */
export const CLASS_1_CHECKS: readonly CheckId[] = ['invalid']
