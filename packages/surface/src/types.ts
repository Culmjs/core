import type { Problem, SurfaceActionInfo, SurfaceOp } from '@culmjs/core'
export type PatchElement = {
  tag: string
  attrs: Record<string, string>
  content: Content[]
}
/** An inner element with no `data-id` is inline. */
export type Content = string | { id: string } | PatchElement
export type CssEdit = [at: number, remove: number, text: string]
export type Patch = {
  surface: string
  from: number
  v: number
  /** The document's, for an event made on what this patch draws. A server before 0.0.1-beta.11 sends none. */
  revision: number
  /** The whole text, in a full state always; or edits of the text shown before this patch: from `at`, `remove` characters go and `text` comes. They are in order and do not overlap. */
  css?: string | CssEdit[]
  fonts?: string
  /** `''` is `div.s-site`. What the mount of 0.0.1-beta.10 can draw of each. */
  nodes: Record<string, PatchElement>
  /** The entries of `nodes` that a later mount draws in full, whole: it takes these in their place, and an older one does not read them. */
  newer?: Record<string, PatchElement>
  /** Every action of the surface, when one changed; a full state has them all, or none for a surface without. Nothing of it is drawn. */
  actions?: SurfaceActionInfo[]
  /** By `data-id`, the `v` at which what a person changed there was put back: a mount that showed an earlier one does it. */
  reset?: Record<string, number>
}

/** What the mounted surface reports: a form submit, a button press, a field that changed, a state or a details that a person changed, a row they moved, or a navigation; with the state it was made on. */
export type SurfaceEvent = {
  /** Of this one event: sent again after a lost answer, it is the same, so a server can do it once. A mount before 0.0.1-beta.11 sends none. */
  id?: string
  /** The surface it was made on: a patch may have put another in its place since. A mount before 0.0.1-beta.11 sends none. */
  surface?: string
  /** The drawn state the person was looking at. A mount before 0.0.1-beta.11 sends none. */
  v: number
  /** The document's revision then: `apply(ops, { baseRevision: event.revision })`. Left out when the patches had none. */
  revision?: number
} & (
  | {
      kind: 'submit'
      node: string
      row?: string
      action: string
      input: Record<string, string | number | boolean>
    }
  | {
      kind: 'press'
      node: string
      row?: string
      action: string
      /** The action's `value`, when it has one. */
      value?: string
    }
  | {
      kind: 'change'
      node: string
      row?: string
      action: string
      /** The field's `key`, when it has one. */
      key?: string
      /** `null` for an empty number. */
      value: string | number | boolean | null
    }
  | {
      kind: 'state'
      node: string
      row?: string
      action: string
      /** The state's name; `open` for a details. */
      state: string
      value: string
    }
  | {
      kind: 'move'
      node: string
      /** The row that moved. */
      row: string
      action: string
      /** The rows it is between now; at an end one is left out. */
      after?: string
      before?: string
    }
  | { kind: 'goTo'; href: string }
)

/** One counted line of a stream: the op as applied, or why it was refused. */
export type LineResult =
  | { line: number; ok: true; op: SurfaceOp; notices?: Problem[] }
  | { line: number; ok: false; problems: Problem[] }
/** `stopped` is set on every step from the one that hit the limit or followed `close`, and nothing more is applied. */
export type StreamStep = {
  lines: LineResult[]
  patches: Patch[]
  stopped?: Problem
}
/** How the model writes: `core` (the default) is one JSON op per line, `outline` an indented outline of nodes (`outline.ts`). */
export type StreamOptions = { spelling?: 'core' | 'outline' }
export type SurfaceStream = {
  /** Text only: bytes are decoded first, for example with `TextDecoder`; anything else throws a `TypeError`. */
  write(chunk: string): StreamStep
  /** `cut: true` when the answer stopped before its end (a token limit, a lost connection): the line it stopped in is refused, not drawn half-written. */
  close(o?: {
    cut?: boolean
  }): StreamStep & { applied: number; refused: number }
}
