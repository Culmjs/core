import type { Finding } from '@culmjs/core/measure'

/** The checks whose observed number is worse the lower it is; for the rest, more is worse. */
const LOWER = ['contrast', 'small-label', 'tap-target', 'bleed-gutter']

/** Which of two findings of one check at one place is worse, by what was observed: the first when they are equal, or are not both numbers or sizes (`20 x 36`). */
export function worse<F extends Pick<Finding, 'check' | 'observed'>>(
  a: F,
  b: F,
): F {
  const [x, y] = [a, b].map(f =>
    Math.min(...String(f.observed).split(' x ').map(Number)),
  ) as [number, number]
  return (LOWER.includes(a.check) ? y < x : y > x) ? b : a
}
