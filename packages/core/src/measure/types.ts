import type { Layout } from '../document/types.ts'
import type { Problem } from '../document/problems.ts'

export type MeasuredBox = { x: number; y: number; w: number; h: number }

export type NodeRaw = {
  id: string
  tag: string
  box: MeasuredBox | null
  /** false when the element paints nothing: no text, no picture, no background or border */
  visible: boolean
  /** computed background as #rrggbb; null when transparent; "unreadable" when painted in a colour format that is not read (oklch and the like) */
  bg: string | null
  /** overflow is hidden or clip on either axis */
  clip: boolean
  /** overflow is auto or scroll on either axis; written only when true */
  scroll?: true
  /** px that its own negative margins pull its left and right side out by; written only when one does */
  pull?: [number, number]
  fixedOrSticky: boolean
  /** the box is the union of several elements: a list's repeated rows, rolled up to one id */
  merged?: boolean
  text?: {
    lines: number
    longest: number
    last: number
    /** a word has letters on two lines */
    broken?: boolean
    /** the left and right edge of the letters, in page coordinates */
    x0?: number
    x1?: number
    /** each line as drawn, in page coordinates: x, y, width, height */
    rects?: [number, number, number, number][]
    size: number
    weight: number
    /** the first 40 characters it shows; of a repeated row, those of the first */
    said?: string
  }
  /** a shape's label drawn smallest, in px after the drawing is scaled */
  smallLabel?: { size: number; said: string }
  /** a shape's label that passes the side of its drawing, which cuts it, and by how many px */
  cutLabel?: { by: number; said: string }
  /** px of its letters that a clipping block around the layer it is in cuts off */
  cut?: number
  tap?: { w: number; h: number }
}

export type LayoutRaw = {
  layout: Layout
  /** the scheme it was measured in, where that is not the one of the run */
  theme?: 'light' | 'dark'
  width: number
  docWidth: number
  nodes: NodeRaw[]
  /** `in`: the open dialog or popover whose edge it passes, in place of the window's */
  wide: { id: string; by: number; in?: string }[]
}

/** What the in-page probe returns: the runner adds `layout`. */
export type ProbeRaw = Omit<LayoutRaw, 'layout'>

/** A shader region or a split text that the page's own script left static at one width, once in view. */
export type RefusedRaw = {
  id: string
  width: number
  /** a word the GPU host notes (scripts/gpuHost.ts), or `joined`, `against` or `split` for a text whose lines, words or letters could not be taken apart */
  reason: string
  /** the block that gives the reason, when it is another one */
  by?: string
}

export type ContrastRaw = {
  id: string
  scheme: 'light' | 'dark'
  width: number
  ratio: number
  large: boolean
  sampled: boolean
  /** the words, when the block holds several texts of its own: a shape's label */
  said?: string
}

/** A text that a block placed with `position: absolute` is painted over, as the browser's hit test says. */
export type CoveredRaw = { id: string; by: string; width: number }

export type Profile = {
  version: number
  widths: number[]
  themes: ('light' | 'dark')[]
  directions: ('ltr' | 'rtl')[]
}

export type Cell = {
  page: string
  width: number
  theme: 'light' | 'dark'
  dir: 'ltr' | 'rtl'
  /** the state the page was put in, as in `skipped` (`open:<id>`, `state:<name>=<value>`); absent for the page as it opens */
  state?: string
}

export type Finding = Cell & {
  check: string
  class: 1 | 2 | 3
  revision: number
  nodes: string[]
  /** `default` for the page as it opens, else the first state that shows it: `open:<id>`, `state:<name>=<value>`, `value:<name>=<value>` or `live:<value>` */
  state: string
  fonts: boolean
  assets: boolean
  observed: number | string
  expected: string
  cause?: string
  /** advice for a class 2 finding */
  fix?: string
  /** the plug-in whose exception covers this finding: a block it ships, still as inserted, may break this rule. Reported, and not counted toward failure. */
  allowedBy?: string
  /** a finding about the design: reported, and not counted toward failure */
  advice?: true
  /** the reason a node gives in `accept` for keeping what this finding names. Reported, and not counted toward failure. */
  accepted?: string
  message: string
  key: string
}

export type Report = {
  revision: number
  build: string
  profile: number
  browser: string
  findings: Finding[]
  measured: Cell[]
  /** each problem has the code MEASUREMENT_INCOMPLETE */
  incomplete: (Partial<Cell> & {
    page: string
    problem: Problem
    /** set when a plug-in's probe or checks failed: only that plug-in's findings are affected */
    plugin?: string
    /** the plug-in's `styles.namespace` when it failed; the findings it covers are `<namespace>.…` */
    namespace?: string
  })[]
  /** The pages that were compiled and not measured, when only class 1 was asked for: no browser was opened. */
  compiled?: string[]
  /** requests the bundle could not answer */
  blocked: string[]
  /** what was not looked at, e.g. 'state:tab=second' */
  skipped: string[]
  /** the states there was no time for, each as `<page> <state>`; absent when there are none */
  late?: string[]
  /** the measure plug-ins the run used, by name and version, whether or not a probe ran; absent when there are none */
  plugins?: { name: string; version: number }[]
  /** the page module of `@culmjs/surface`: its bytes, its ceiling and the measured pages that load it; absent when none does */
  surface?: { bytes: number; limit: number; pages: string[] }
}

export type FindingStatus = 'fixed' | 'present' | 'unobservable' | 'unchecked'
