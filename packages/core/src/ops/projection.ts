/** Internal authoring-adapter entry. Never treat a working projection as a checked plan. */
export { openedBy } from '../document/kinds.ts'
export { searchOf } from '../document/search.ts'
export {
  projectOps,
  planSurface,
  planTwice,
  OP_NAMES,
  MAX_OPS,
  MAX_REQUEST_CHARS,
  type Ahead,
} from './plan.ts'
export { reworded } from './reworded.ts'
export { PLACEMENT_EDGES, PLACEMENT_MODES } from '../layout/placement.ts'
export { json } from './cap.ts'
export { choices, shown } from '../document/rules.ts'
export { ownerOf } from '../validate/rows.ts'
export { NODE_KEYS } from '../validate/tree.ts'
export { allProblems, type SetAside } from '../validate/all.ts'
export { canonicalJson } from '../document/hash.ts'
export { PAGE_KEYS, validateOnce } from '../validate/validate.ts'
export { SLUG_RE } from '../document/rules.ts'
export { ANCHOR_RE, oneSpelling } from '../document/sections.ts'
export { ownPath } from '../validate/redirects.ts'
