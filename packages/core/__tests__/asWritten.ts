import { shortening } from '../src/compile/shortCss.ts'

/**
 * Imported by a spec that reads the rules as the style compiler writes them, before a published page's text is made shorter, or that
 * compares with a page stored before beta.11 did that. `compile/shortCss.spec.ts` has the short text, and
 * `__browser__/shareRules.spec.ts` shows that every element computes the same style from both.
 */
shortening.on = false
