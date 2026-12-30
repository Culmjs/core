import { createSurface as createCoreOnly } from './create.ts'
import { openOutline } from './outline.ts'

/** `createSurface` whose `stream` also takes the outline spelling; the client entry keeps `create.ts`'s, so the decoder stays out of its bundle. */
export function createSurface(
  options: Parameters<typeof createCoreOnly>[0],
): ReturnType<typeof createCoreOnly> {
  const made = createCoreOnly(options)
  if (!made.ok) return made
  const surface = made.surface
  const core = surface.stream
  // the core keeps its own copy of the profile; the outline reads the same snapshot, not the caller's array
  const blocks = [...options.profile.blocks]
  const kinds = [...options.profile.kinds]
  surface.stream = (o = {}) => {
    if (o.spelling === undefined || o.spelling === 'core') return core()
    if (o.spelling === 'outline')
      return openOutline(core(), surface.state, blocks, kinds)
    throw new TypeError(
      `A stream's spelling is 'core' or 'outline', not ${JSON.stringify(o.spelling)}.`,
    )
  }
  return made
}
// what the client entry exports, so code that makes a document takes the same names from both; from the product's own `@culmjs/core`
export {
  API_VERSION,
  createRegistry,
  emptySite,
  LOOK_FAMILIES,
  SCHEMA_VERSION,
} from '@culmjs/core'
export { answerPage, type AnswerPageOptions } from './answerPage.ts'
export type { Changed, Surface, SurfaceOptions } from './create.ts'
export type {
  Content,
  CssEdit,
  LineResult,
  Patch,
  PatchElement,
  StreamOptions,
  StreamStep,
  SurfaceEvent,
  SurfaceStream,
} from './types.ts'
export {
  DESCRIBE_VERSION,
  OUTLINE_VERSION,
  ORDER_RULES,
  describeSurface,
} from './describe.ts'
export type { DescribeOptions } from './describe.ts'
