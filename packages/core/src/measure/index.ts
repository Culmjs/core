export { PROBE_SCRIPT } from './probeMin.ts'
export { GPU_REFUSAL_SCRIPT } from './gpuRefusalMin.ts'
export { failsCheck, runChecks, THRESHOLDS, findingKey } from './checks.ts'
export { MEASURE_PROFILE, buildReport, compareReports } from './report.ts'
export type {
  MeasuredBox,
  NodeRaw,
  LayoutRaw,
  ContrastRaw,
  RefusedRaw,
  CoveredRaw,
  Profile,
  Finding,
  Report,
  FindingStatus,
} from './types.ts'
export { hasField, lostTicks } from './mustTicks.ts'
export { silentLosses } from './silent.ts'
