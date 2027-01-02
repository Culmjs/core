// The declarations name DOM types: this line travels with them, so a project with no DOM lib of its own still checks.
/// <reference lib="dom" preserve="true" />
export {
  BASE_SCRIPT,
  CALENDAR_SCRIPT,
  DAYS_SCRIPT,
  EMAIL_SCRIPT,
  FOLLOW_SCRIPT,
  FORM_SCRIPT,
  KEYS_SCRIPT,
  LAYER_SCRIPT,
  READ_SCRIPT,
  FILM_SCRIPT,
  OPEN_SCRIPT,
  SAY_SCRIPT,
  SHARE_SCRIPT,
  SHORTCUT_SCRIPT,
  STATES_SCRIPT,
  TABS_SCRIPT,
  BACK_SCRIPT,
  TIMELINE_SCRIPT,
  GPU_HOST_PATH,
  GPU_HOST_SCRIPT,
  GPU_HOST_INTEGRITY,
  GPU_LOADER_SCRIPT,
} from './scriptsMin.ts'
export { hostStates } from './statesHost.ts'
export { hostMotion } from './motionHost.ts'
import { loadGpu } from './gpuLoader.ts'
import { GPU_HOST_PATH, GPU_HOST_INTEGRITY } from './scriptsMin.ts'
/** Public boot uses the same idempotent, preference-aware SRI loader as compiled pages. */
export function hostGpu(doc: Document, win: Window): void {
  loadGpu(
    doc,
    win as Window & typeof globalThis,
    '/' + GPU_HOST_PATH,
    GPU_HOST_INTEGRITY,
  )
}
export type { StatesDoc, StatesWin } from './statesHost.ts'
