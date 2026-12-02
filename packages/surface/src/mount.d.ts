import type { Patch, SurfaceEvent } from './types.js'
export type MountOptions = { onAction(event: SurfaceEvent): void }
export type SurfaceView = { patch(patch: Patch): boolean; destroy(): void }
export declare function mountSurface(
  el: HTMLElement,
  options: MountOptions,
): SurfaceView
