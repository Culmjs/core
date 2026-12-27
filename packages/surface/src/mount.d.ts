import type { Patch, SurfaceEvent } from './types.js'
export type MountOptions = {
  onAction(event: SurfaceEvent): void
  /** `false`: the words a patch changes are not read out, for a product that says so itself. */
  announce?: boolean
}
export type SurfaceView = {
  patch(patch: Patch): boolean
  /** Light, dark, or the system's, from now on: it wins over what the patches say, for a page with a switch of its own. */
  setScheme(scheme: 'light' | 'dark' | 'auto'): void
  destroy(): void
}
export declare function mountSurface(
  el: HTMLElement,
  options: MountOptions,
): SurfaceView
