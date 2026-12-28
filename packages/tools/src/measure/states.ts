import type { Data, Node, SiteDocument } from '@culmjs/core'
import type { StateDecl } from '@culmjs/core/document'
import { openedBy, searchOf } from '@culmjs/core/internal/projection'
import { LIVE_SCRIPT, ROWS_SCRIPT } from '@culmjs/core/measure'

/** The most states of one page a measure looks at. */
export const MAX_STATES = 32
/** The most sample rows a live list is filled with. shortcut: a published page shares its element ceiling out instead; read `data-l-max` of a published compile when a list needs more. */
const MAX_ROWS = 100

/** One thing done to the page to put it in a state. */
type Step =
  | { do: 'state'; name: string; value: string }
  | { do: 'value'; name: string; value: string; secret?: true }
  | { do: 'live'; value: string }
  /** `sheet`: a layer that a button of a row fills */
  | { do: 'open'; id: string; sheet?: true }

/** One change from the page as it opens, after what has to hold for it to be seen. */
export type Scenario = {
  token: string
  /** How a finding's message says it. */
  words: string
  steps: Step[]
  /** The layer whose blocks alone are judged: the innermost one it opens. */
  within?: string
  /** Whether a block of the page itself asks for it, and the ids of the header and footer that do. */
  page: boolean
  chrome: Set<string>
}

type LiveList = { id: string; key?: string; rows: unknown[] }

export type PageStates = {
  scenarios: Scenario[]
  lists: LiveList[]
  /** What no state shows, said as `skipped` says it. */
  skipped: string[]
  /** The live lists with no sample rows, by id. */
  bare: string[]
  /** The ids of the blocks of the header and footer, and each block's parent. */
  chrome: Set<string>
  parent: Map<string, string>
  /** The blocks that open each layer, a `details` by itself. */
  openers: Map<string, string[]>
  /** The states, values and live lists that show some of them, each as the steps to it: a block may be hidden as the page opens. */
  shownLater: Step[][]
}

const tokenOf = (s: Step) =>
  s.do === 'open'
    ? `open:${s.id}`
    : s.do === 'live'
      ? `live:${s.value}`
      : `${s.do}:${s.name}=${s.value}`

const LIVE_WORDS: Record<string, string> = {
  ready: 'with its sample rows',
  empty: 'with no rows',
  error: 'when its source gives no answer',
  sending: 'while it is sent',
}
const wordsOf = (s: Step) =>
  s.do === 'open'
    ? `with "${s.id}" open`
    : s.do === 'live'
      ? (LIVE_WORDS[s.value] ?? `when live is ${s.value}`)
      : `when ${s.name} is ${s.value}`

/** What a step sets: two steps that set the same thing cannot both hold. */
const sets = (s: Step) =>
  s.do === 'open' ? tokenOf(s) : s.do === 'live' ? 'live' : `${s.do}:${s.name}`

const LAYERS = ['popover-auto', 'popover-manual', 'dialog']
const isLayer = (n: Node) =>
  n.kind === 'details' ||
  LAYERS.includes(n.props?.layer as string) ||
  // a folded or dropdown menu is a `details`
  (n.kind === 'menu' && (!!n.props?.foldOn || n.props?.as === 'dropdown'))

/**
 * The states of a page a measure looks at besides the one it opens in: each layer opened, its live lists with their sample rows, and each
 * other value of a state or of a site value that a layer of style names. Not every combination: a block inside a closed layer is looked at
 * with that layer open, one that only another state shows with that state set, and nothing else is combined.
 * `trees` are the page's root, its header and its footer as `unrolledTrees` gives them.
 */
export function pageStates(
  trees: Node[],
  doc: SiteDocument,
  data: Data | undefined,
): PageStates {
  const found = new Map<string, Scenario>()
  const lists: LiveList[] = []
  const bare: string[] = []
  const skipped = new Set<string>()
  const chrome = new Set<string>()
  const parent = new Map<string, string>()
  const openers = new Map<string, string[]>()
  const shownLater = new Map<string, Step[]>()
  /** The search fields a key goes to, which opens the layer they are in at any width. */
  const keyed: string[] = []
  const values = new Map((doc.values ?? []).map(v => [v.name, v]))
  const startOf = (name: string) => {
    const v = values.get(name)
    return v?.secret ? 'unset' : String(v?.initial)
  }

  const some = (n: Node, is: (n: Node) => boolean): boolean =>
    is(n) || (n.children ?? []).some(k => some(k, is))
  /** The values a click or a layer of style gives a site value, besides the one it starts with. */
  const given = new Map<string, Set<string>>()
  /** The site values a button gives a word of its row. */
  const fromRow = new Set<string>()
  const give = (name: string, value: unknown) => {
    if (typeof value === 'object' || String(value) === startOf(name)) return
    given.set(name, (given.get(name) ?? new Set()).add(String(value)))
  }
  for (const t of trees)
    some(t, n => {
      for (const w of n.style?.when ?? [])
        if (w.state.startsWith('site.')) give(w.state.slice(5), w.is)
      for (const { do: d } of n.on ?? [])
        if ('value' in d && 'to' in d) {
          give(d.value, d.to)
          if (typeof d.to === 'object') fromRow.add(d.value)
        }
      return false
    })

  // shortcut: named and not looked at; give the first row's word when a site needs it judged
  for (const name of fromRow)
    if (
      trees.some(t =>
        some(t, n =>
          [n.bind, n.props?.runs].some(x =>
            JSON.stringify(x ?? '').includes(
              `{"from":"value","field":${JSON.stringify(name)}`,
            ),
          ),
        ),
      )
    )
      skipped.add(
        `value:${name}: a button gives it a word of its row, so what shows it was not looked at with one`,
      )

  const add = (needs: Step[], step: Step, root: Node) => {
    const steps = [...needs.filter(n => sets(n) !== sets(step)), step]
    const key = JSON.stringify(steps)
    let s = found.get(key)
    if (!s) {
      const last = steps.findLast(x => x.do === 'open')
      s = {
        token: tokenOf(step),
        words: steps.map(wordsOf).join(', '),
        steps,
        ...(last ? { within: last.id } : {}),
        page: false,
        chrome: new Set(),
      }
      found.set(key, s)
    }
    if (root === trees[0]) s.page = true
    else s.chrome.add(root.id)
  }

  type Scope = {
    needs: Step[]
    states: Map<string, StateDecl>
    /** Inside a live node: its state `live` is the nearest one. */
    live: boolean
  }
  /** The step that makes a `when` entry hold, and the value its state starts with; nothing for one a row decides. */
  const stepOf = (
    when: { state: string; is: unknown },
    c: Scope,
  ): { step: Step; start: string; others: string[] } | undefined => {
    const { state } = when
    const value = String(when.is)
    if (state.startsWith('item.')) return undefined
    if (state.startsWith('site.')) {
      const name = state.slice(5)
      const v = values.get(name)
      if (!v) return undefined
      return {
        step: { do: 'value', name, value, ...(v.secret && { secret: true }) },
        start: startOf(name),
        others: v.secret
          ? ['set', 'unset']
          : [
              ...(given.get(name) ?? []),
              ...(v.type === 'boolean' ? ['true', 'false'] : []),
              ...(v.type === 'number' ? [String(Number(v.initial) + 1)] : []),
            ],
      }
    }
    const decl = c.states.get(state)
    if (decl)
      return {
        step: { do: 'state', name: state, value },
        start: decl.initial,
        others: decl.values === 'on-off' ? ['on', 'off'] : decl.values,
      }
    return state === 'live' && c.live
      ? { step: { do: 'live', value }, start: 'loading', others: [] }
      : undefined
  }
  /** What has to hold for a block to show, when the page opens with it hidden. */
  const shownBy = (n: Node, c: Scope): Step | undefined => {
    const { when, ...layers } = n.style ?? {}
    const hidden = Object.values(layers).some(
      l => (l as { hidden?: unknown } | undefined)?.hidden === true,
    )
    for (const w of when ?? []) {
      const s = stepOf(w, c)
      if (!s) continue
      const holds = 'value' in s.step && s.step.value === s.start
      if (hidden && w.decl?.hidden === false && !holds) return s.step
      if (!hidden && w.decl?.hidden === true && holds) {
        const other = s.others.find(o => o !== s.start)
        if (other !== undefined && 'value' in s.step)
          return { ...s.step, value: other }
      }
    }
    return undefined
  }

  // a sheet is filled from a row, so where the rows are a live list's they come first
  const hasRows = (n: Node) => {
    const source = n.live && n.repeat?.source
    return typeof source === 'string' ? (data?.rows[source] ?? []) : undefined
  }
  const filled = trees.some(t => some(t, n => !!hasRows(n)?.length))
  const ready: Step = { do: 'live', value: 'ready' }

  const visit = (n: Node, c: Scope, root: Node) => {
    if (root !== trees[0]) chrome.add(n.id)
    const states = n.state?.length
      ? new Map([...c.states, ...n.state.map(s => [s.name, s] as const)])
      : c.states
    let own: Scope = { ...c, states, live: c.live || !!n.live }
    const by = shownBy(n, own)
    if (by) own = { ...own, needs: [...own.needs, by] }

    for (const s of n.state ?? [])
      for (const v of s.values === 'on-off' ? ['on', 'off'] : s.values)
        if (v !== s.initial)
          add(own.needs, { do: 'state', name: s.name, value: v }, root)
    for (const w of n.style?.when ?? []) {
      const s = stepOf(w, own)
      if (!s) continue
      const value =
        'value' in s.step && s.step.value !== s.start
          ? s.step.value
          : s.step.do === 'value'
            ? s.others.find(o => o !== s.start)
            : undefined
      if (value !== undefined)
        add(own.needs, { ...s.step, value } as Step, root)
    }
    if (n.kind === 'island') skipped.add(`island:${String(n.props?.island)}`)

    const search = searchOf(n)
    if (search?.keys?.length) keyed.push(search.field)
    const folds = isLayer(n) && !LAYERS.includes(n.props?.layer as string)
    for (const id of [...openedBy(n), ...(folds ? [n.id] : [])]) {
      openers.set(id, [...(openers.get(id) ?? []), n.id])
      const steps = own.needs.filter(s => s.do !== 'open')
      if (steps.length) shownLater.set(JSON.stringify(steps), steps)
    }
    if (isLayer(n) && n.props?.open !== true) {
      const sheet = n.each !== undefined
      const open: Step = {
        do: 'open',
        id: n.id,
        ...(sheet ? { sheet: true } : {}),
      }
      if (sheet && filled) own = { ...own, needs: [...own.needs, ready] }
      add(own.needs, open, root)
      own = { ...own, needs: [...own.needs, open] }
    }
    const rows = hasRows(n)
    if (rows) {
      if (!rows.length) {
        bare.push(n.id)
        skipped.add(
          `live:ready on "${n.id}": it has no sample rows. Give its repeat a source, a file in data/.`,
        )
        // its rows are never drawn, so nothing in them can be looked at
        return
      }
      lists.push({
        id: n.id,
        ...(typeof n.live!.rows === 'string' ? { key: n.live!.rows } : {}),
        rows: rows.slice(0, MAX_ROWS),
      })
      add(own.needs, ready, root)
      own = { ...own, needs: [...own.needs, ready] }
    }
    for (const k of n.children ?? []) {
      parent.set(k.id, n.id)
      visit(k, own, root)
    }
  }
  for (const t of trees)
    visit(t, { needs: [], states: new Map(), live: false }, t)
  for (const field of keyed) {
    let at: string | undefined = field
    while (at !== undefined && !openers.has(at)) at = parent.get(at)
    if (at !== undefined) openers.delete(at)
  }

  // the layers and the lists first: a page over the most loses a value of a state before a whole dialog, and before both the copies of one
  // component's layer
  const order = ['open', 'live', 'state', 'value']
  const parts = new Set<string>()
  const rank = new Map(
    [...found.values()].map(s => {
      const { do: what, ...step } = s.steps.at(-1)!
      const part = 'id' in step && /\.[^.]+$/.exec(step.id)?.[0]
      const copy = part && parts.has(part)
      if (part) parts.add(part)
      return [s, copy ? order.length : order.indexOf(what)] as const
    }),
  )
  return {
    scenarios: [...rank.keys()].sort((a, b) => rank.get(a)! - rank.get(b)!),
    lists,
    skipped: [...skipped],
    bare,
    chrome,
    parent,
    openers,
    shownLater: [...shownLater.values()],
  }
}

/** Whether a scenario needs the sample rows in the page: those run last, since a list is filled once. */
export const needsRows = (s: Scenario): boolean =>
  s.steps.some(x => x.do === 'live' && x.value === 'ready')

/**
 * What puts the open page into a state and back, for `evaluate`. It leans on what a visitor and the page's own scripts do: a layer is opened
 * as the browser opens it, a state goes through the states script's own setter, and a live list is filled by the framework's live script on
 * a window that only has what is named here. That window's `fetch` answers from the sample rows, so nothing is asked of a backend, and a
 * member it lacks is an error the report names, not an empty list. Every change, whichever script made it, is watched and undone in reverse.
 */
export const HANDS = `window.__culmStates=(()=>{
const D=document,all=(s,r=D)=>[...r.querySelectorAll(s)]
const idOf=e=>(e.getAttribute('data-id')||'').replace(/~[^.~]+/g,'')
const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
const LAYER='dialog,[popover],details'
const isOpen=e=>e.matches('[popover]')?e.matches(':popover-open'):e.open
const find=id=>{
  const es=all('[data-id]').filter(e=>idOf(e)===id).map(e=>e.matches(LAYER)?e:all('details',e).find(d=>d.closest('[data-id]')===e)).filter(Boolean)
  return es.find(e=>e.parentElement.checkVisibility())||es[0]
}
let answers=[]
const W=new Proxy({location,HTMLFormElement,__culm:undefined,
  setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){},addEventListener(){},
  IntersectionObserver:class{observe(){}},
  fetch:async u=>({ok:true,json:async()=>answers[+/\\d+$/.exec(u)[0]]})
},{get(t,k){if(!(k in t)&&typeof k==='string')throw Error('the measure gives the page scripts no window.'+k);return t[k]}})
let press
/** Runs the rows script, and keeps what it does with a click: a sheet is filled through that alone, so no button is pressed and nothing else hears of it. */
const rowsScript=()=>{
  D.addEventListener=(k,f)=>{if(k==='click')press=f}
  try{((document,window)=>{${ROWS_SCRIPT}})(D,W)}finally{delete D.addEventListener}
}
/** Whether a visitor sees this button at this width and in this scheme, once the closed layers it is in are open. */
const reach=(b,openers,met)=>{
  for(let x=b;x&&x!==D;x=x.parentElement){
    if(x.matches('dialog,[popover]')&&!isOpen(x)){
      if(!met.includes(x)&&!pressable(idOf(x),openers,[...met,x]))return false
      continue
    }
    if(getComputedStyle(x).display==='none')return false
  }
  return true
}
/** Whether a block that opens the layer can be reached; a layer no block opens is not held back. */
const pressable=(id,openers,met=[])=>{
  const ids=openers[id]||[]
  const bs=all('[data-id]').filter(e=>ids.includes(idOf(e))).map(e=>idOf(e)===id?all('summary',e)[0]||e:e)
  return !bs.length||bs.some(b=>reach(b,openers,met))
}
const hold=()=>{
  const log=[],opened=[],at=[scrollX,scrollY]
  const watch=new MutationObserver(r=>{log.push(...r)})
  watch.observe(D,{subtree:true,childList:true,attributes:true,attributeOldValue:true,characterData:true,characterDataOldValue:true})
  return {opened,undo(){
    for(const e of opened.reverse())if(isOpen(e))e.matches('dialog')?e.close():e.matches('[popover]')?e.hidePopover():0
    D.activeElement?.blur()
    log.push(...watch.takeRecords())
    watch.disconnect()
    for(const r of log.reverse())
      if(r.type==='attributes')r.oldValue===null?r.target.removeAttributeNS(r.attributeNamespace,r.attributeName):r.target.setAttributeNS(r.attributeNamespace,r.attributeName,r.oldValue)
      else if(r.type==='characterData')r.target.data=r.oldValue
      else{
        r.addedNodes.forEach(n=>{if(n.parentNode===r.target)n.remove()})
        r.removedNodes.forEach(n=>r.target.insertBefore(n,r.nextSibling))
      }
    scrollTo(...at)
  }}
}
let now,rows
/** The pictures of rows the page did not open with: a text is judged over them. */
const pictures=()=>Promise.race([
  Promise.all([...D.images].filter(i=>!i.complete).map(i=>new Promise(r=>{i.addEventListener('load',r);i.addEventListener('error',r)}))).then(()=>true),
  new Promise(r=>setTimeout(()=>r(false),5000))])
const open=(h,s)=>{
  const e=find(s.id)
  if(!e)throw Error('it is not on the page')
  if(isOpen(e))return e
  h.opened.push(e)
  if(s.sheet){
    rowsScript()
    if(!W.__culm)W.__culm={get(){},set(){}}
    const b=all('button[data-r-open]').find(b=>!b.disabled&&JSON.parse(b.getAttribute('data-r-open')).commandfor===e.id)
    if(!b)throw Error('no row has a button that opens it')
    press({type:'click',button:0,target:b,preventDefault(){},stopImmediatePropagation(){},stopPropagation(){}})
  }
  if(e.matches('dialog'))e.showModal()
  else if(e.matches('[popover]'))e.showPopover()
  else e.open=true
  return e
}
/** Sets states, values and what a live list shows. */
const set=steps=>{
  for(const s of steps)
    if(s.do==='state'){
      const k='data-s-'+s.name,hs=all('['+k+']')
      if(!hs.length)throw Error('no block on the page holds it')
      hs.forEach(e=>D._P?D._P(e,k,s.value):e.setAttribute(k,s.value))
    }else if(s.do==='value'){
      D.documentElement.setAttribute('data-v-'+s.name,s.value)
      if(!s.secret)all('[data-v-text="'+s.name+'"]').forEach(e=>{e.textContent=s.value})
    }else if(!rows)all('[data-l]').forEach(e=>e.setAttribute('data-s-live',s.value))
}
return {
  /** The layers that no block a visitor can press opens now. */
  shut:openers=>Object.keys(openers).filter(id=>!pressable(id,openers)),
  /** Those of \`openers\` still shut in the state the steps lead to. */
  shutIn(steps,openers){
    const h=hold()
    try{set(steps);return this.shut(openers)}catch{return Object.keys(openers)}finally{h.undo()}
  },
  /** Puts the page in a state. The ids inside the innermost layer it opened, or why it could not. */
  async set(steps){
    now=hold()
    let layer
    try{
      for(const s of steps){
        if(s.do==='open')layer=open(now,s)
        else set([s])
      }
    }catch(e){return {why:e.message}}
    D.activeElement?.blur()
    if(!await pictures())return {why:'its pictures did not load within 5 s'}
    return {inside:layer?[layer.closest('[data-id]'),...all('[data-id]',layer)].map(idOf):[]}
  },
  undo(){now.undo()},
  /** Fills the live lists with their rows, until \`empty\`; says why when the live script does not. */
  async fill(lists,bare){
    rows=hold()
    answers=lists.map(l=>l.key?{[l.key]:l.rows}:l.rows)
    const s={},mine=[]
    try{
      for(const e of all('[data-l]')){
        const i=lists.findIndex(l=>l.id===idOf(e))
        if(i<0){
          // a form or a single live block: nothing is asked for it, it only looks answered
          e.removeAttribute('data-l')
          if(!bare.includes(idOf(e)))e.setAttribute('data-s-live','ready')
          continue
        }
        mine.push(e)
        s['s'+i]=['b','/'+i,'GET',0]
        e.setAttribute('data-l',JSON.stringify({source:'s'+i,load:'view',rows:lists[i].key}))
        if(!e.hasAttribute('data-l-max'))e.setAttribute('data-l-max',lists[i].rows.length)
      }
      const c=D.createElement('script')
      c.type='application/json'
      c.id='culm-live'
      c.textContent=JSON.stringify({b:{b:''},s,v:{},pages:{}})
      D.body.append(c)
      rowsScript()
      ;((document,window)=>{${LIVE_SCRIPT}})(D,W)
      c.remove()
      await frame()
      const not=mine.find(e=>e.getAttribute('data-s-live')!=='ready')
      if(not)throw Error('the live script did not fill "'+idOf(not)+'"')
    }catch(e){return e.message}
  },
  async empty(){rows.undo();rows=undefined;await frame()}
}
})()`
