export type PatchElement = {
  tag: string
  attrs: Record<string, string>
  content: Content[]
}
/** An inner element with no `data-id` is inline. */
export type Content = string | { id: string } | PatchElement
export type Patch = {
  surface: string
  from: number
  v: number
  css?: string
  fonts?: string
  /** `''` is `div.s-site`. */
  nodes: Record<string, PatchElement>
}

/** What the mounted surface reports: a form submit, a button press, or a navigation. */
export type SurfaceEvent =
  | {
      kind: 'submit'
      node: string
      row?: string
      action: string
      input: Record<string, string | number>
    }
  | { kind: 'press'; node: string; row?: string; action: string }
  | { kind: 'goTo'; href: string }
