/** The island module of a surface in a Culm page: `"module": "@culmjs/surface/page"` in `islands/<name>.json`. Nothing imports it by hand. */
declare const mount: (
  el: HTMLElement,
  settings: Record<string, unknown>,
  ctx: unknown,
) => () => void
export default mount
