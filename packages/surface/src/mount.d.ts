import type { SurfaceActionInfo } from '@culmjs/core'
import type { Patch, SurfaceEvent } from './types.js'
export type MountOptions = {
  onAction(event: SurfaceEvent): void
  /** `false`: the words a patch changes are not read out, for a product that says so itself. */
  announce?: boolean
  /**
   * What draws each island of the surface's profile, by name: it gets an element of the page's own DOM, inside the surface, and the
   * settings, which the model may have chosen. What it returns, if a function, runs when the island goes.
   */
  islands?: Record<
    string,
    (
      box: HTMLElement,
      settings: Record<string, unknown>,
      ctx: {
        /** Later settings, in place of a new call. */
        on(
          event: 'settings',
          listener: (settings: Record<string, unknown>) => void,
        ): void
      },
    ) => void | (() => void)
  >
  /** The surface is at least as high as `el`, which has a `height` or a `min-height` of the page. */
  fill?: boolean
  /**
   * How what a later patch adds comes in: `fade`, or `rise` from a little lower. A function gets the new elements, the outermost
   * only, once they are drawn; it asks `prefers-reduced-motion` itself. Left out, nothing moves.
   */
  appear?: 'fade' | 'rise' | ((elements: Element[]) => void)
}
export type SurfaceView = {
  patch(patch: Patch): boolean
  /** Light, dark, or the system's, from now on: it wins over what the patches say, for a page with a switch of its own. */
  setScheme(scheme: 'light' | 'dark' | 'auto'): void
  /** What a person can use now: on show and not disabled, one entry for each row, with its key as `row`. */
  actions(): (SurfaceActionInfo & { row?: string })[]
  destroy(): void
}
export declare function mountSurface(
  el: HTMLElement,
  options: MountOptions,
): SurfaceView
