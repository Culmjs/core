import type {
  AtWidth,
  Has,
  Page,
  Agents,
  Backend,
  Code,
  Grant,
  Live,
  LiveSource,
  SiteValue,
  CustomEffect,
  Decl,
  FontRef,
  Language,
  Layout,
  Look,
  Motion,
  Node,
  Offered,
  UseOverride,
  Placement,
  Problem,
  PropValue,
  Ref,
  Repeat,
  SiteDocument,
  SiteStyles,
  Slot,
  StateDecl,
  StyleLayer,
  When,
  Tool,
  Trigger,
  SurfaceAction,
} from '../document/index.ts'
import type { TreeAt } from '../document/required.ts'
import type { Registry } from '../registry/index.ts'
import type { Limits } from '../compile/budgets.ts'

export type TreeRef = TreeAt
export type NodeRef = { tree: TreeRef; id: string }
export type Note = {
  kind: 'reset' | 'expanded' | 'info'
  ids: string[]
  text: string
}

/** A stage 1 node whose `id`, `slot` and `name` may be left out at every level. */
type NewNode = Omit<Node, 'id' | 'slot' | 'name' | 'children'> & {
  id?: string
  slot?: Slot
  name?: string
  children?: NewNode[]
}

type At = { tree: TreeRef; id: string }
type Nullable<T> = { [K in keyof T]?: T[K] | null }

export type Op =
  | { op: 'add'; tree: TreeRef; parent: string; index: number; node: NewNode }
  | ({ op: 'remove' } & At)
  /** `node` takes the place of the block and its id. Without `children` in it, the block's own stay. */
  | ({ op: 'replace'; node: Omit<NewNode, 'required'> } & At)
  | ({ op: 'move'; parent: string; index: number; slot?: Slot } & At)
  | ({
      op: 'setProps'
      props: Record<string, PropValue | null>
      name?: string
    } & At)
  | ({ op: 'setText'; text: string } & At)
  | ({
      op: 'setStyle'
      /** A `when` entry's `layer` names its own `hover`, `dark` or `darkHover`; without one, its `decl`. */
      layer:
        | StyleLayer
        | 'atWidth'
        | 'has'
        | {
            when: {
              state: string
              /** A number or a boolean for a field of the row (`item.<field>`). */
              is: string | number | boolean
              layer?: 'hover' | 'dark' | 'darkHover'
            }
          }
      /** May be left out beside `props` or `list`. */
      decl?: Nullable<Decl>
      /** The whole list of the layer `atWidth` or `has`, in place of `decl`; null or an empty list removes it. */
      list?: AtWidth[] | Has[] | null
      /** A `when` entry's own: the props it changes while it holds; null removes them. */
      props?: Nullable<NonNullable<When['props']>> | null
    } & At)
  | ({ op: 'setHidden'; layout: Layout; hidden: boolean } & At)
  | ({ op: 'setSlot'; slot?: Slot; placement?: Placement | null } & At)
  | ({ op: 'setRequired'; required: boolean | null } & At)
  | ({
      op: 'bindData'
      repeat?: Repeat | null
      each?: string | null
      bind?: Record<string, Ref> | null
      showIf?: Ref | null
      showIfAny?: Ref[] | null
    } & At)
  | ({
      op: 'setStates'
      state?: StateDecl[] | null
      on?: Trigger[] | null
    } & At)
  | ({ op: 'setMotion'; motion: Motion | Motion[] | null } & At)
  | ({ op: 'setLive'; live: Live | null } & At)
  | {
      op: 'insertBlock'
      tree: TreeRef
      parent: string
      index: number
      block: string
      look: string
      settings?: Record<string, PropValue>
      id?: string
    }
  | ({ op: 'setBlockSetting'; key: string; value: PropValue } & At)
  | ({ op: 'updateBlock' } & At)
  | ({ op: 'makeComponent'; component: string; name: string } & At)
  | ({
      op: 'setInstance'
      set?: Record<string, PropValue | null>
      overrides?: Record<string, UseOverride | null>
    } & At)
  | ({ op: 'detach' } & At)
  | { op: 'removeComponent'; component: string }
  | {
      op: 'addPage'
      title: string
      slug: string
      page?: string
      index?: number
      on?: boolean
      inMenu?: boolean
      inFooter?: boolean
      icon?: string
      navLabel?: string
      group?: string
      search?: boolean
      cache?: boolean | number
      dnsPrefetch?: boolean
      description?: string
      image?: string
      jsonLd?: Page['jsonLd']
      each?: string
      lang?: string
      translationOf?: string
      titleOnly?: true
      notFound?: true
    }
  | { op: 'removePage'; page: string }
  | {
      op: 'setPage'
      page: string
      title?: string
      slug?: string
      on?: boolean
      inMenu?: boolean
      inFooter?: boolean
      icon?: string
      /** `null` takes this one and those below away. */
      navLabel?: string | null
      group?: string | null
      search?: boolean | null
      cache?: boolean | number | null
      dnsPrefetch?: boolean | null
      description?: string | null
      image?: string | null
      jsonLd?: Page['jsonLd'] | null
      each?: string | null
      lang?: string | null
      translationOf?: string | null
      titleOnly?: true | null
      notFound?: true | null
    }
  | { op: 'movePage'; page: string; index: number }
  | {
      op: 'setSite'
      name?: string
      languages?: Language[]
      centreMaxWidth?: boolean | 'all'
      navigation?: 'swap' | 'prefetch' | null
      cache?: boolean | number | null
      dnsPrefetch?: boolean | null
      hideEmails?: boolean | null
      print?: boolean | null
      url?: string | null
      redirects?: Record<string, string> | null
    }
  | { op: 'setLook'; look: Look }
  | { op: 'setSiteStyles'; styles: Nullable<SiteStyles> }
  | { op: 'setFonts'; fonts: FontRef[] }
  | { op: 'addCustomEffect'; effect: CustomEffect }
  | { op: 'setBackends'; backends: Backend[] }
  | { op: 'setOrigins'; origins: { img?: string[] } | null }
  | { op: 'setValues'; values: SiteValue[] }
  | { op: 'setLiveSources'; sources: LiveSource[] }
  | { op: 'setGrants'; grants: Grant[] }
  | { op: 'setAgents'; agents: Agents | null }
  | ({ op: 'setTool'; tool: Tool | null } & At)
  | ({ op: 'setActs'; acts: Offered[] | null } & At)

export type ChangeRequest = {
  site: string
  baseRevision: number
  key: string
  ops: Op[]
}
/**
 * What a batch did, as the diff between the document before and after reports it (`diffSites`): `created` is every id the diff
 * lists as added; `changed` every id it lists as changed or moved, minus the created ones, each once. A removed node is in neither
 * list (the diff's `removed` has it), a parent whose children changed is not changed, and a page's own settings are in `pages`.
 * `pages` is the affected pages.
 */
export type PlanResult =
  | {
      ok: true
      doc: SiteDocument
      created: NodeRef[]
      changed: NodeRef[]
      pages: string[]
      notes: Note[]
    }
  | { ok: false; problems: Problem[] }
/** `created`, `changed` and `pages` are `PlanResult`'s; for a `restore` they are the diff between the head and the restored document. */
export type ApplyResult =
  | {
      ok: true
      revision: number
      created: NodeRef[]
      changed: NodeRef[]
      pages: string[]
      notes: Note[]
    }
  | { ok: false; problems: Problem[] }
/** `doc` is the document the operation works on (for a `restore`, the revision it restores). `head` is the document it replaces, given for a `restore`. A surface batch also passes `setAction` and `reset`. */
export type Allow = (
  op: Op | SetActionOp | ResetOp | { op: 'restore'; to: number },
  doc: SiteDocument,
  head?: SiteDocument,
) => Problem | undefined
/** Optional client receipt kept with a committed key: original input digest and bounded reply. */
type Receipt = { identity: string; text: string }
export type SiteStore = {
  head(
    site: string,
  ): Promise<
    | { revision: number; doc: SiteDocument; readStamp?: string }
    | { problems: Problem[] }
  >
  /** The document at a revision, or `undefined`, and never a throw, for any revision the store does not hold (negative, above the head, or dropped). */
  get(site: string, revision: number): Promise<SiteDocument | undefined>
  /** Asked by `restore` and the `diff` tool when `get` gave nothing: the problem when the store holds the revision and what it kept of it is damaged, else `undefined`. */
  damaged?(site: string, revision: number): Promise<Problem | undefined>
  /** The limits revision `revision` was judged with: `{}` when it set none, `undefined` when they cannot be rebuilt (or the store does not hold the revision). A store without it keeps no limits per revision. */
  limitsAt?(site: string, revision: number): Promise<Limits | undefined>
  replay(
    site: string,
    key: string,
  ): Promise<
    { request: string; result: ApplyResult; receipt?: Receipt } | undefined
  >
  commit(
    site: string,
    c: {
      expected: number
      /** Optional opaque identity of the source files read by this transaction's head. */
      readStamp?: string
      /** The files the caller last read at revision `expected`, when it read them. */
      saw?: string
      /** The caller has not read revision `expected`; a store may refuse a commit over an outside change. */
      blind?: true
      doc: SiteDocument
      key: string
      request: string
      receipt?: Receipt
      result: ApplyResult
    },
  ): Promise<
    | { ok: true; revision: number; result: ApplyResult }
    | {
        ok: false
        code: 'REVISION_CONFLICT' | 'KEY_CONFLICT' | 'SOURCE_CONFLICT'
        problems?: Problem[]
      }
  >
}

// Internal to the layer.
export type Head = { doc: SiteDocument; revision: number }
export type OpResult =
  | {
      ok: true
      doc: SiteDocument
      created: NodeRef[]
      changed: NodeRef[]
      notes?: Note[]
    }
  | { ok: false; problems: Problem[] }
export type OpFn<K extends Op['op']> = (
  doc: SiteDocument,
  registry: Registry,
  op: Extract<Op, { op: K }>,
  ctx?: OpContext,
) => OpResult
/** What `plan` tells an operation: whether the batch is for a runtime surface. */
export type OpContext = { surface: boolean }
/** Not in `Op`: `plan` accepts it only with a surface profile. */
export type SetActionOp = {
  op: 'setAction'
  tree: TreeRef
  id: string
  action: SurfaceAction | null
}
/** Puts back what a person changed on a block of a surface; it changes no document. Not in `Op`, as `setAction`. */
export type ResetOp = {
  op: 'reset'
  tree: TreeRef
  /** A block, or a part of a piece as events name it (`c1.note`). */
  id: string
  /** One row, by the key an event reports. */
  row?: string
}
/** The operations meant for a runtime surface. */
export type SurfaceOp =
  | Extract<
      Op,
      {
        op:
          | 'add'
          | 'setProps'
          | 'setText'
          | 'setStyle'
          | 'move'
          | 'remove'
          | 'insertBlock'
          | 'setBlockSetting'
          | 'replace'
          | 'setStates'
          | 'bindData'
      }
    >
  | SetActionOp
  | ResetOp
export type SurfaceRequest = Omit<ChangeRequest, 'ops'> & { ops: SurfaceOp[] }

export const refuse = (
  code: Code,
  message: string,
  more: Partial<Problem> = {},
): { ok: false; problems: Problem[] } => ({
  ok: false,
  problems: [{ code, message, ...more }],
})

/** Text for any thrown value; cannot throw. A value with no message (`{}`, `undefined`, `null`) is "unknown error". */
export function why(e: unknown): string {
  try {
    const m =
      typeof e === 'object' && e !== null
        ? (e as { message?: unknown }).message
        : e
    return (
      (m === undefined || m === null ? '' : String(m)).slice(0, 300) ||
      'unknown error'
    )
  } catch {
    return 'unknown error'
  }
}
