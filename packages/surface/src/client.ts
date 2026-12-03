// The browser entry: the same createSurface, bundled self-contained at prepack. Named, not `export *`, so describe.ts stays out.
export { API_VERSION, createRegistry } from '@culmjs/core'
export { createSurface } from './create.ts'
export type { Changed, Surface, SurfaceOptions } from './create.ts'
export type {
  Content,
  LineResult,
  Patch,
  PatchElement,
  StreamStep,
  SurfaceEvent,
  SurfaceStream,
} from './types.ts'
