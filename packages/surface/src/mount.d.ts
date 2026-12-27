import type { Patch, SurfaceEvent } from './types.js'
export type MountOptions = { onAction(event: SurfaceEvent): void }
export type SurfaceView = {
  patch(patch: Patch): boolean
  /** Puts the controls of a form or a field (of one row, by its key) back to what they start with. */
  reset(node: string, row?: string): void
  destroy(): void
}
export declare function mountSurface(
  el: HTMLElement,
  options: MountOptions,
): SurfaceView
