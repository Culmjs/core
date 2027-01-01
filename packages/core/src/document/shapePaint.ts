export const STROKE_CAPS = Object.freeze(['butt', 'round', 'square'] as const)
export const STROKE_JOINS = Object.freeze(['miter', 'round', 'bevel'] as const)
export const STROKE_VECTOR_EFFECTS = Object.freeze([
  'none',
  'non-scaling-stroke',
] as const)

export type StrokeCap = (typeof STROKE_CAPS)[number]
export type StrokeJoin = (typeof STROKE_JOINS)[number]
export type StrokeVectorEffect = (typeof STROKE_VECTOR_EFFECTS)[number]

export const isStrokeCap = (v: unknown): v is StrokeCap =>
  typeof v === 'string' && (STROKE_CAPS as readonly string[]).includes(v)
export const isStrokeJoin = (v: unknown): v is StrokeJoin =>
  typeof v === 'string' && (STROKE_JOINS as readonly string[]).includes(v)
export const isStrokeVectorEffect = (v: unknown): v is StrokeVectorEffect =>
  typeof v === 'string' &&
  (STROKE_VECTOR_EFFECTS as readonly string[]).includes(v)

export type PartPaint = 'own' | 'bare' | 'cut'

/** Nested SVG paint: a mask cutter overrides everything; only a layer gives
 * an ordinary child its own paint inside a group which paints itself. */
export function partPaint(
  combine: unknown,
  index: number,
  outer: PartPaint,
): PartPaint {
  if (combine === 'subtract' && index > 0) return 'cut'
  return outer === 'own' && (combine === 'union' || combine === 'subtract')
    ? 'bare'
    : outer
}
