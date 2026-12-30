import assert from 'node:assert/strict'
import type { Page } from '../../src/measure/browser.ts'

const GONE = 'Inspected target navigated or closed'
const gone = (e: unknown) => {
  if (!String((e as Error)?.message).includes(GONE)) throw e
  return false
}

/** Waits until `ok` holds. Wait for the state that ends the work, never for a time: the half minute is only for a page that will not get there. */
export async function until(
  ok: () => unknown,
  what: string | (() => string),
): Promise<void> {
  const from = performance.now()
  while (!(await ok())) {
    if (performance.now() - from > 30_000)
      assert.fail(typeof what === 'string' ? what : what())
    await new Promise(r => setTimeout(r, 20))
  }
}

/** The same for an expression of the page. A look that lands while a load replaces the document is refused by Chrome, and is only one that has not seen it yet. */
export const untilPage = (p: Page, expression: string, what = expression) =>
  until(
    () => p.evaluate<boolean>(`!!(${expression})`).catch(gone),
    () => `${what}: ${JSON.stringify(p.errors)}`,
  )

/** Runs `expression`, which starts a full load: the load may close the document before its reply comes. */
export const leave = (p: Page, expression: string) =>
  p.evaluate(expression).catch(gone)
