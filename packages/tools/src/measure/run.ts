import { builtPage, pageSource, rowPages } from '@culmjs/core/data'
import { extname } from 'node:path'
import {
  BUDGETS,
  buildIdentity,
  compilePage,
  compileSite,
  pageScriptPolicy,
  policyMeta,
  type CompileOptions,
  onlyScheme,
  type Limits,
  type CompiledPage,
  type CompiledSite,
  walk,
  type Data,
  type Problem,
  type Registry,
  type SiteDocument,
  type SiteFonts,
  type SiteIcons,
  asDrawn,
} from '@culmjs/core'
import {
  MEASURE_PROFILE,
  GPU_REFUSAL_SCRIPT,
  PROBE_SCRIPT,
  buildReport,
  compareReports,
  findingKey,
  runChecks,
  unrolledTrees,
  type ContrastRaw,
  type CoveredRaw,
  type Finding,
  type LayoutRaw,
  type RefusedRaw,
  type Report,
} from '@culmjs/core/measure'
import type { SiteStore } from '@culmjs/core/ops'
import {
  openBrowser,
  SEALED,
  type Answer,
  type Browser,
  type Page,
} from './browser.ts'
import { contrastOf } from './contrast.ts'
import { worse } from './worst.ts'
import {
  HANDS,
  MAX_STATES,
  needsRows,
  pageStates,
  type PageStates,
  type Scenario,
} from './states.ts'
import type { MediaFile } from '../folder/files.ts'
import { trackerOptions, type TrackerOptions } from '../folder/trackers.ts'
import {
  assetUrl,
  decodePathSegments,
  deploymentPolicy,
  mediaAddresses,
  mediaPictures,
  MIME,
  NO_SCRIPTS,
} from '../shared.ts'

export type MeasureInput = {
  doc: SiteDocument
  registry: Registry
  data: Data
  /** Fonts the folder holds (`up:<name>`), as `readHeld` reads them. */
  fonts?: SiteFonts
  /** Icons the folder holds (`set:name`), as `readHeld` reads them. */
  icons?: SiteIcons
  /** The site's own ceilings, from culm.json. */
  limits?: Limits
  /** The favicon from culm.json, as a file id under assets/. */
  favicon?: string
  /** The `head` and `analytics` of culm.json, made by `trackerOptions`. */
  trackers?: TrackerOptions
  revision: number
  /** Page ids; default: every page that is on. */
  pages?: string[]
  /** Window widths; the profile's 1280, 834 and 390 are the ones that can be measured. */
  widths?: number[]
  /** Colour schemes; default: light and dark, or the only one a visitor can get. */
  themes?: ('light' | 'dark')[]
  /** Directions of the site's languages; default: every one it declares. */
  directions?: ('ltr' | 'rtl')[]
  /** Finding classes returned; default 1 and 2. */
  classes?: (1 | 2 | 3)[]
  /** Whether the page's other states are looked at too: an open layer, a chosen tab, a live list with its sample rows. Default false; `culm check` and the MCP tool `measure` ask for it. */
  states?: boolean
  /** When to stop looking at other states, in ms of `performance.now()`: what is left is named in `skipped`. Default: never. */
  until?: number
  /** One already open (not closed by the run); else the run opens one and closes it. */
  browser?: Browser
  /** The Chrome to open when no `browser` is given (else `CULM_CHROME`, Playwright's Chromium, the system Chrome). */
  executable?: string
  /** Ends the run early: the Chrome it opened is ended, and the pages left are not measured. With one, the run may wait for its turn to open Chrome (`OpenOptions.signal`). */
  signal?: AbortSignal
  /** Confirmed project files, for optional media eligibility and the build identity. */
  files?: MediaFile[]
  /** The full site compiled for this revision, including scripts on pages outside `pages`. */
  compiled?: CompiledSite
  /** The bytes of a file the page asks for, by project path (`assets/…`, `fonts/…`), or undefined. */
  assets?(path: string): Promise<Uint8Array | undefined>
  /** Called once per page and direction with the probe's layouts, before the checks (the fixture capture reads them). */
  onLayouts?: (page: string, dir: 'ltr' | 'rtl', layouts: LayoutRaw[]) => void
}

const LAYOUT = { 1280: 'desktop', 834: 'tablet', 390: 'phone' } as const
const ORIGIN = 'https://site.culm.invalid'
const HEIGHT = 900
const LOAD_MS = 15000
const FONTS_MS = 5000
const PLUGIN_PROBE_MS = 2000
const PLUGIN_PROBE_BYTES = 524288

const incomplete = (message: string): Problem => ({
  code: 'MEASUREMENT_INCOMPLETE',
  message,
})
/** The checks whose findings may be accepted down to a floor. */
const FLOORED = ['contrast', 'tap-target']
const why = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** A probe's first line of trouble: the probe's own timer says it ran past the limit, and Chrome says only "Internal error" for a loop it stopped; any other throw is the probe's own. */
const probeWhy = (e: unknown) => {
  const line = why(e).split('\n')[0]!.slice(0, 500)
  return line === 'Internal error' ||
    line === `Error: it ran past ${PLUGIN_PROBE_MS} ms`
    ? `it ran past ${PLUGIN_PROBE_MS} ms`
    : line
}

/** What the profile leaves out: each declared state value that is not the initial one, and each site value that shows, hides or restyles a block. */
export function skippedStates(doc: SiteDocument, pageId: string): string[] {
  const out: string[] = []
  const done = new Set<string>()
  // The page, its header and footer, and each component an instance in them (or in such a component) draws.
  const page = doc.pages.find(p => p.id === pageId)
  const drawn = asDrawn(doc, page)
  const todo = [page?.root, drawn.header, drawn.footer]
  for (let r = todo.pop(); r || todo.length; r = todo.pop()) {
    if (!r) continue
    walk(r, n => {
      for (const s of n.state ?? [])
        for (const v of s.values === 'on-off' ? ['on', 'off'] : s.values)
          if (v !== s.initial) out.push(`state:${s.name}=${v}`)
      for (const w of n.style?.when ?? [])
        if (w.state.startsWith('site.'))
          out.push(`value:${w.state.slice(5)}=${w.is}`)
      for (const r of [n.showIf, ...(n.showIfAny ?? [])])
        if (r?.from === 'value') out.push(`value:${r.field}`)
      const c =
        n.kind === 'instance' && n.component && !done.has(n.component)
          ? doc.components.find(x => x.id === n.component)
          : undefined
      if (c) {
        done.add(c.id)
        todo.push(c.root)
      }
    })
  }
  return out
}

/** Answer the compiled page, its generated assets, and project media and fonts. Other requests are blocked. */
export function measureAnswers(
  page: Extract<CompiledPage, { ok: true }>,
  route: Pick<SiteDocument['pages'][number], 'slug' | 'on'>,
  assets: MeasureInput['assets'],
  missing: { n: number },
  deployed: string,
) {
  const standalone = pageScriptPolicy(page.scripts)
  // A requested draft has no deployed route. Keep its own executable set on
  // that page only; shared project files still have the deployment policy.
  const policy = route.on ? deployed : standalone
  // A <meta> ignores (and logs) the directives only a header carries.
  const meta = deployed.replace(/; (?:frame-ancestors|report-uri) [^;]*/g, '')
  const html = route.on
    ? page.html.replace(
        /<meta http-equiv="Content-Security-Policy" content="[^"]*">/,
        () => policyMeta(meta),
      )
    : page.html
  const generated = new Map(page.assets?.map(f => ['/' + f.path, f.content]))
  // a page is opened again for its motion, and at each width: a file is read once for all of them
  const read = new Map<string, Promise<Uint8Array | undefined>>()
  return async (url: string): Promise<Answer | undefined> => {
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return undefined
    }
    if (u.origin !== ORIGIN) return undefined
    if (u.pathname === route.slug)
      return { type: 'text/html; charset=utf-8', body: html, policy }
    const js = generated.get(u.pathname)
    if (js !== undefined)
      return { type: MIME['.js']!, body: js, policy: deployed }
    const m = /^\/(assets|_fonts)\/(.+)$/.exec(u.pathname)
    if (!m || !assets) return undefined
    const rest = decodePathSegments(m[2]!)
    if (rest === undefined || /(^|\/)\.\.?(\/|$)/.test(rest)) return undefined
    const path = `${m[1] === '_fonts' ? 'fonts' : 'assets'}/${rest}`
    if (!read.has(path))
      read.set(
        path,
        assets(path).catch(() => undefined),
      )
    const body = await read.get(path)
    if (!body) {
      missing.n++
      return undefined
    }
    return {
      type: MIME[extname(rest).toLowerCase()] ?? 'application/octet-stream',
      body,
      policy: deployed,
    }
  }
}

/** `document.fonts.ready`, but no longer than 5 s; false when it ran out. */
const fontsLoaded = (page: Page) =>
  page.evaluate<boolean>(
    `Promise.race([document.fonts.ready.then(()=>true), new Promise(r=>setTimeout(()=>r(false), ${FONTS_MS}))])`,
  )

/** Finish every animation that ends, then wait two frames, so a probe never sees a half-played one. */
export const SETTLE = `(async()=>{for(const a of document.getAnimations())if(a.effect?.getComputedTiming().endTime!==Infinity)try{a.finish()}catch{}await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`

/** The motion page needs no GPU: a stand-in answers each frame, so what is left static is what the GPU host refuses. Started first, this copy of the host keeps the page from running its own. */
const STAND_IN = `window.Worker=class{postMessage([regions]){setTimeout(()=>this.onmessage?.({data:regions.map(([i])=>{const c=new OffscreenCanvas(1,1);c.getContext('2d');return[i,c.transferToImageBitmap()]})}))}terminate(){}};${GPU_REFUSAL_SCRIPT}`

/** Bring each shader region and split text into view, and read what its script refused. The host looks at a refused region again every 500 ms, so a reason counts once it has stood longer than that. A text whose letters are joined, or that runs against its block, is refused at every width: it gets a reason of its own. */
const REFUSED = `(async()=>{
const out=[],frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
for(const el of document.querySelectorAll('main [data-gpu-run],[data-culm-motion]')){
  if(!el.getClientRects().length)continue
  const gpu=el.matches('[data-gpu-run]')
  const look=async at=>{
    at.scrollIntoView({block:'center',behavior:'instant'})
    await frame()
    await ${SETTLE}
    if(!gpu)return
    const from=performance.now()
    for(let was,since=from,now;(now=performance.now())<from+1200&&!el.matches('[data-gpu-painted]')&&!(was&&now>since+600);await frame())
      if(el.dataset.gpuRefused!==was){was=el.dataset.gpuRefused;since=now}
  }
  await look(el)
  const id=el.closest('[data-id]').dataset.id
  if(gpu&&!el.matches('[data-gpu-painted]')){
    const [reason,by]=el.dataset.gpuRefused?.split(' ')??(document.body.querySelectorAll('*').length+document.querySelectorAll('[data-gpu-run]').length>2000?['page']:[])
    if(reason)out.push({id,reason,by})
  }
  // a popover or a dialog with a blend is closed as the page loads, and reaches the shader once it is open
  else if(gpu)for(const l of document.querySelectorAll('[popover],dialog')){
    if(l.open||l.matches(':popover-open')||![l,...l.querySelectorAll('*')].some(n=>getComputedStyle(n).mixBlendMode!=='normal'))continue
    if(l.popover)l.showPopover();else l.showModal()
    // it still shows its drawing until the host looks at the page again
    for(const from=performance.now();el.matches('[data-gpu-painted]')&&performance.now()<from+500;)await frame()
    await look(el)
    const [reason,by]=el.matches('[data-gpu-painted]')?[]:el.dataset.gpuRefused?.split(' ')??[]
    if(reason)out.push({id,reason,by})
    if(l.popover)l.hidePopover();else l.close()
    if(reason)break
  }
  if(el.matches('[data-cm-refused]')){
    const text=el.textContent,rtl=/[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufeff]/
    const against=getComputedStyle(el).direction==='rtl'?/\\p{Script=Latin}/u:rtl
    out.push({id,reason:'letters' in JSON.parse(el.dataset.culmMotion).text&&/[\\u0600-\\u08ff\\u1800-\\u18af]/.test(text)?'joined':against.test(text)?'against':'split'})
  }
}
return out})()`

/** The shader regions and split texts that stay static at each width. The other checks read a page at rest; this one needs its motion, so it has a page of its own. */
async function refusedMotion(
  browser: Browser,
  answers: ReturnType<typeof measureAnswers>,
  url: string,
  widths: number[],
  theme: 'light' | 'dark',
): Promise<RefusedRaw[]> {
  const out = new Map<string, RefusedRaw>()
  const page = await browser.newPage()
  try {
    await page.setReducedMotion(true)
    await page.answer(answers)
    await page.setScheme(theme)
    for (const width of widths) {
      await page.setViewport(width, HEIGHT)
      const went = await page.goto(url, LOAD_MS)
      if (!went.ok) throw new Error(went.problem ?? 'the page did not load')
      await fontsLoaded(page)
      await page.evaluate(STAND_IN)
      await page.setReducedMotion(false)
      for (const r of await page.evaluate<Omit<RefusedRaw, 'width'>[]>(REFUSED))
        out.set(`${r.id} ${width}`, { ...r, width })
      await page.setReducedMotion(true)
    }
  } finally {
    await page.close().catch(() => {})
  }
  return [...out.values()]
}

const probeAt = async (page: Page, width: number): Promise<LayoutRaw> => ({
  layout: LAYOUT[width as keyof typeof LAYOUT],
  ...(await page.evaluate<Omit<LayoutRaw, 'layout'>>(
    `(${PROBE_SCRIPT})(document, window, ${width})`,
  )),
})

type Look = {
  cells: { width: number; theme: 'light' | 'dark' }[]
  layouts: LayoutRaw[]
  contrast: ContrastRaw[]
  covered: CoveredRaw[]
  /** The ids inside the layer the state opens. */
  inside: Set<string>
}

/**
 * Looks at the open page in each of the states, at each width, and puts it back after each. A state that could not be set is in `failed`,
 * with why, and one there was no time for in neither. The lists are filled once and last: the live script wires an element once.
 */
async function lookAtStates(
  page: Page,
  { lists, bare, openers, shownLater }: PageStates,
  scenarios: Scenario[],
  widths: number[],
  themes: ('light' | 'dark')[],
  probeTheme: 'light' | 'dark',
  loaded: { fonts: boolean },
  until: number,
): Promise<{ looks: Map<Scenario, Look>; failed: Map<Scenario, string> }> {
  const looks = new Map<Scenario, Look>()
  const failed = new Map<Scenario, string>()
  const at = (width: number, theme: string) => `${width} ${theme}`
  /** The layers no visitor can open at a width in a scheme: every block that opens them is hidden there. */
  const shut = new Map<string, Set<string>>()
  const cells = widths.flatMap(width => themes.map(theme => ({ width, theme })))
  const opens = (s: Scenario, { width, theme }: Look['cells'][number]) =>
    s.steps.every(
      x => x.do !== 'open' || !shut.get(at(width, theme))!.has(x.id),
    )
  const some = async (list: Scenario[]) => {
    for (const width of list.length ? widths : []) {
      await page.setViewport(width, HEIGHT)
      for (const s of list) {
        const on = themes.filter(theme => opens(s, { width, theme }))
        if (failed.has(s) || !on.length) continue
        let scheme = on.includes(probeTheme) ? probeTheme : on[0]!
        await page.setScheme(scheme)
        const set = await page.evaluate<{ why?: string; inside: string[] }>(
          `__culmStates.set(${JSON.stringify(s.steps)})`,
        )
        if (set.why === undefined) {
          await page.evaluate(SETTLE)
          if (!(await fontsLoaded(page))) loaded.fonts = false
          const look = looks.get(s) ?? {
            cells: [],
            layouts: [],
            contrast: [],
            covered: [],
            inside: new Set(),
          }
          looks.set(s, look)
          for (const id of set.inside) look.inside.add(id)
          look.layouts.push({ ...(await probeAt(page, width)), theme: scheme })
          for (const theme of on) {
            look.cells.push({ width, theme })
            if (theme !== scheme) {
              await page.setScheme(theme)
              await page.evaluate(SETTLE)
              scheme = theme
            }
            const seen = await contrastOf(page, theme, width)
            look.contrast.push(...seen.contrast)
            look.covered.push(...seen.covered)
          }
        } else failed.set(s, set.why)
        await page.evaluate('__culmStates.undo()')
      }
    }
  }
  /** With an end to keep, a few at a time: each is looked at in every width or not at all. */
  const go = async (list: Scenario[]) => {
    const n = until === Infinity ? list.length : 4
    for (let i = 0; i < list.length && performance.now() < until; i += n)
      await some(list.slice(i, i + n))
  }
  await page.evaluate(`${HANDS},0`)
  for (const width of widths) {
    await page.setViewport(width, HEIGHT)
    for (const theme of themes) {
      await page.setScheme(theme)
      let closed = await page.evaluate<string[]>(
        `__culmStates.shut(${JSON.stringify(Object.fromEntries(openers))})`,
      )
      // a block that a state shows opens its layer too, at the widths where it shows then
      for (const steps of shownLater) {
        if (!closed.length || performance.now() > until) break
        const still = await page.evaluate<string[]>(
          `__culmStates.shutIn(${JSON.stringify(steps)}, ${JSON.stringify(Object.fromEntries(openers))})`,
        )
        closed = closed.filter(id => still.includes(id))
      }
      shut.set(at(width, theme), new Set(closed))
    }
  }
  for (const s of scenarios)
    if (!cells.some(c => opens(s, c)))
      failed.set(s, 'every button that opens it is hidden at these widths')
  await go(scenarios.filter(s => !needsRows(s)))
  const filled = scenarios.filter(needsRows)
  if (filled.length && performance.now() < until) {
    const why = await page.evaluate<string | undefined>(
      `__culmStates.fill(${JSON.stringify(lists)}, ${JSON.stringify(bare)})`,
    )
    if (why === undefined) await go(filled)
    else for (const s of filled) failed.set(s, why)
    await page.evaluate('__culmStates.empty()')
  }
  return { looks, failed }
}

async function measurePage(
  /** none: the page is only compiled */
  browser: Browser | undefined,
  i: MeasureInput,
  compileOptions: CompileOptions,
  policy: string,
  pageId: string,
  dir: 'ltr' | 'rtl',
  lang: string | undefined,
  widths: number[],
  themes: ('light' | 'dark')[],
  classes: (1 | 2 | 3)[],
  /** The states of the header and footer an earlier page was looked at in, or none when the run looks at no other state. */
  chromeDone: Set<string> | undefined,
  /** When this page stops looking at them. */
  until: () => number,
): Promise<{
  findings: Finding[]
  measured: Report['measured']
  incomplete: Report['incomplete']
  blocked: string[]
  /** What was not looked at, when the run looks at the page's other states. */
  skipped?: string[]
  /** The states there was no time for. */
  late?: string[]
  /** The bytes of the page module of `@culmjs/surface`, on a page that loads it. */
  surface?: number | undefined
}> {
  const { doc, registry } = i
  // a page made from each row is measured at the address of its first
  const node = builtPage(rowPages(doc, i.data?.rows).doc.pages, pageId)
  const revision = i.revision
  let refused: RefusedRaw[] = []
  // what plug-ins could not do: their probes and their checks
  const pluginIncomplete: Report['incomplete'] = []
  const pluginProbe: Record<
    string,
    { layout: LayoutRaw['layout']; width: number; data: unknown }[]
  > = {}
  // a plug-in none of whose rules was asked for is left out
  const asked = ({ measure }: ReturnType<Registry['measures']>[number]) =>
    Object.values(measure.rules).some(r => classes.includes(r.class))
  const probeTheme = themes.includes('light') ? 'light' : themes[0]
  const covered: CoveredRaw[] = []
  const checks = (
    problems: Problem[],
    layouts: LayoutRaw[],
    contrast: ContrastRaw[],
    loaded: { fonts: boolean; assets: boolean },
    more: Partial<Parameters<typeof runChecks>[0]> = {},
  ) =>
    runChecks({
      revision,
      page: pageId,
      dir,
      layouts,
      contrast,
      refused,
      covered,
      ...(probeTheme ? { theme: probeTheme } : {}),
      doc: asDrawn(doc, { lang }),
      registry,
      loaded,
      problems,
      ...(i.fonts ? { fonts: i.fonts } : {}),
      pluginProbe,
      onPluginError: (plugin, message, namespace) =>
        registry.measures().some(m => m.plugin === plugin && asked(m)) &&
        pluginIncomplete.push({
          page: pageId,
          dir,
          plugin,
          namespace,
          problem: incomplete(`Plug-in "${plugin}" checks: ${message}`),
        }),
      ...more,
    })
  const probes = registry.measures().filter(m => m.measure.probe && asked(m))

  const compiled = compilePage(doc, pageId, {
    ...compileOptions,
    mode: 'measure',
    ...(lang ? { lang } : {}),
  })
  if (!compiled.ok)
    return {
      findings: checks(compiled.problems, [], [], {
        fonts: true,
        assets: true,
      }),
      measured: [],
      incomplete: [
        {
          page: pageId,
          dir,
          problem: incomplete(
            `Page "${pageId}" could not be compiled, so it was not measured.`,
          ),
        },
        ...pluginIncomplete,
      ],
      blocked: [],
    }

  if (!browser)
    return {
      findings: checks(compiled.problems, [], [], {
        fonts: true,
        assets: true,
      }),
      measured: [],
      incomplete: [],
      blocked: [],
    }

  const layouts: LayoutRaw[] = []
  const contrast: ContrastRaw[] = []
  const measured: Report['measured'] = []
  const loaded = { fonts: true, assets: true }
  const missing = { n: 0 }
  let page: Page | undefined
  try {
    page = await browser.newPage()
    await page.setReducedMotion(true)
    const answers = measureAnswers(compiled, node!, i.assets, missing, policy)
    await page.answer(answers)
    const went = await page.goto(ORIGIN + node!.slug, LOAD_MS)
    if (!went.ok)
      throw new Error(
        `the page did not load: ${went.problem ?? 'no reason given'}`,
      )
    for (const width of widths) {
      await page.setViewport(width, HEIGHT)
      let scheme = probeTheme
      if (probeTheme) {
        await page.setScheme(probeTheme)
        await page.evaluate(SETTLE)
        if (!(await fontsLoaded(page))) loaded.fonts = false
        layouts.push(await probeAt(page, width))
      }
      for (const theme of themes) {
        // what the pictures of a page tell, contrast and what is painted over, is class 2
        if (classes.includes(2)) {
          if (theme !== scheme) {
            await page.setScheme(theme)
            await page.evaluate(SETTLE)
            scheme = theme
          }
          const seen = await contrastOf(page, theme, width)
          contrast.push(...seen.contrast)
          covered.push(...seen.covered)
        }
        measured.push({ page: pageId, width, theme, dir })
      }
    }
    // core's numbers are taken before any plug-in probe runs, so a probe that changes the page, or asks for something, cannot change them
    loaded.assets = page.blocked.length === 0 && missing.n === 0
    const blocked = [...page.blocked]
    // the plug-in probes not yet run when the page broke; core's numbers above are kept whatever happens here
    let left = probeTheme
      ? widths.flatMap(w => probes.map(p => [w, p] as const))
      : []
    if (!probeTheme)
      for (const { plugin, namespace } of probes) {
        pluginIncomplete.push({
          page: pageId,
          dir,
          plugin,
          namespace,
          problem: incomplete(
            `Plug-in "${plugin}" probe: the run measured no theme, so the probe did not run. Measure with the light or dark theme.`,
          ),
        })
      }
    try {
      for (const width of probes.length ? widths : []) {
        if (!probeTheme) break
        const layout = LAYOUT[width as keyof typeof LAYOUT]
        await page.setViewport(width, HEIGHT)
        await page.setScheme(probeTheme)
        await page.evaluate(SETTLE)
        for (const { plugin, namespace, measure } of probes) {
          left = left.slice(1)
          try {
            const json = await page.evaluate<unknown>(
              // called in the evaluation itself, not a microtask, so Chrome's timeout can stop a synchronous loop; sized in the page, so an oversized result never crosses the pipe
              `Promise.race([new Promise(ok=>ok((${measure.probe!.code}\n)(document, window, ${JSON.stringify({ width, layout })}))).then(v=>{const s=JSON.stringify(v);return typeof s!=='string'?0:new TextEncoder().encode(s).length>${PLUGIN_PROBE_BYTES}?null:s}), new Promise((_,no)=>setTimeout(()=>no(new Error('it ran past ${PLUGIN_PROBE_MS} ms')), ${PLUGIN_PROBE_MS}))])`,
              { timeout: PLUGIN_PROBE_MS },
            )
            if (json === null)
              throw new Error(
                `its result is over ${PLUGIN_PROBE_BYTES} bytes as JSON`,
              )
            if (typeof json !== 'string')
              throw new Error('it did not return JSON')
            ;(pluginProbe[plugin] ??= []).push({
              layout,
              width,
              data: JSON.parse(json),
            })
          } catch (e) {
            pluginIncomplete.push({
              page: pageId,
              dir,
              width,
              plugin,
              namespace,
              problem: incomplete(
                `Plug-in "${plugin}" probe at ${width}: ${probeWhy(e)}`,
              ),
            })
          }
        }
      }
    } catch (e) {
      for (const [width, { plugin, namespace }] of left) {
        pluginIncomplete.push({
          page: pageId,
          dir,
          width,
          plugin,
          namespace,
          problem: incomplete(
            `Plug-in "${plugin}" probe at ${width}: the page broke before it ran: ${why(e).split('\n')[0]!.slice(0, 500)}`,
          ),
        })
      }
    }
    if (
      probeTheme &&
      classes.includes(2) &&
      (compiled.scripts.some(s => s.name === 'gpuLoader') ||
        compiled.css.includes('.cm-source'))
    )
      try {
        refused = await refusedMotion(
          browser,
          answers,
          ORIGIN + node!.slug,
          widths,
          probeTheme,
        )
      } catch (e) {
        pluginIncomplete.push({
          page: pageId,
          dir,
          problem: incomplete(
            `Page "${pageId}": its shaders and split texts could not be looked at: ${why(e)}`,
          ),
        })
      }
    i.onLayouts?.(pageId, dir, layouts)
    const findings = checks(compiled.problems, layouts, contrast, loaded)
    let skipped: string[] | undefined
    let late: string[] = []
    if (chromeDone && probeTheme)
      try {
        const known = new Map(findings.map(f => [f.key, f]))
        const states = pageStates(
          unrolledTrees(asDrawn(doc, { lang }), pageId, registry),
          doc,
          i.data,
        )
        // a state of the header is looked at on the first page that shows it: the header is the same on the others
        const chromeKey = (s: Scenario, id: string) =>
          JSON.stringify([lang, dir, id, s.steps])
        const old = (s: Scenario) =>
          [...s.chrome].every(id => chromeDone.has(chromeKey(s, id)))
        const chromeNew = !states.scenarios.some(s => s.chrome.size && old(s))
        /** A layer of the header that a block of this page opens too, perhaps at a width where the header's own button is hidden. */
        const again = (s: Scenario) =>
          s.steps.some(
            x =>
              x.do === 'open' &&
              states.openers.get(x.id)?.some(b => !states.chrome.has(b)),
          )
        const before = new Set(chromeDone)
        const wanted = states.scenarios.filter(
          s => s.page || !old(s) || again(s),
        )
        const run = wanted.slice(0, MAX_STATES)
        const sawChrome = new Map(
          run.map(s => [s, s.chrome.size > 0 && old(s) && !again(s)]),
        )
        const { looks, failed } = await lookAtStates(
          page,
          states,
          run,
          widths,
          themes,
          probeTheme,
          loaded,
          until(),
        )
        late = run
          .filter(s => !looks.has(s) && !failed.has(s))
          .map(s => s.token)
        const shown = new Set(
          [layouts, ...[...looks.values()].map(l => l.layouts)].flatMap(ls =>
            ls.flatMap(l => l.nodes.filter(n => n.box).map(n => n.id)),
          ),
        )
        // the fewest steps first: a fault is said of the simplest state that shows it
        for (const [s, look] of [...looks].sort(
          ([a], [b]) => a.steps.length - b.steps.length,
        )) {
          for (const id of s.chrome) chromeDone.add(chromeKey(s, id))
          for (const f of checks([], look.layouts, look.contrast, loaded, {
            covered: look.covered,
            refused: [],
            state: { token: s.token, words: s.words },
          })) {
            if (f.class > 2 || f.advice) continue
            if (
              s.within &&
              !(f.nodes.length && f.nodes.every(n => look.inside.has(n)))
            )
              continue
            if (
              sawChrome.get(s) &&
              f.nodes.length &&
              f.nodes.every(n => states.chrome.has(n))
            )
              continue
            let shared = f.key
            // the header is the same on every page, so its fault is one whichever page it was looked at on
            if (
              s.chrome.size &&
              f.nodes.length &&
              f.nodes.every(n => states.chrome.has(n))
            )
              shared = findingKey({ ...f, page: '' })
            if (shared !== f.key) {
              const said = `${lang} ${shared}`
              if (before.has(said)) continue
              chromeDone.add(said)
            }
            if (!known.has(f.key)) f.key = shared
            const had = known.get(f.key)
            if (had) {
              // a text or a target that is worse here than what is said already is said too, and is accepted down to the floor of `accept` only
              if (!FLOORED.includes(f.check) || worse(had, f) === had) continue
              const stays =
                had.state === 'default' || had.accepted !== undefined
              const key = stays ? `${f.key}|worse` : f.key
              const last = known.get(key)
              if (last && worse(last, f) === last) continue
              if (last) findings.splice(findings.indexOf(last), 1)
              f.key = key
            }
            known.set(f.key, f)
            findings.push(f)
          }
          for (const c of look.cells)
            measured.push({ page: pageId, ...c, dir, state: s.token })
        }
        // blocks no state shows, the outermost of each; those of the header are said on the page its states were looked at
        const hidden = new Set(
          layouts[0]!.nodes
            .map(n => n.id)
            .filter(
              id => !shown.has(id) && (chromeNew || !states.chrome.has(id)),
            ),
        )
        const left = wanted.slice(MAX_STATES).map(s => s.token)
        const unseen = [...hidden].filter(
          id =>
            !hidden.has(states.parent.get(id) ?? '') &&
            !left.includes(`open:${id}`) &&
            !late.includes(`open:${id}`),
        )
        skipped = [
          ...new Set(left),
          ...states.skipped,
          ...[...failed].map(([s, why]) => `${s.token}: ${why}`),
          ...(unseen.length
            ? [
                `blocks no state shows: ${unseen.slice(0, 5).join(', ')}${unseen.length > 5 ? ` and ${unseen.length - 5} more` : ''}`,
              ]
            : []),
        ]
      } catch (e) {
        pluginIncomplete.push({
          page: pageId,
          dir,
          problem: incomplete(
            `Page "${pageId}": its other states could not be looked at: ${why(e)}`,
          ),
        })
      }
    return {
      findings,
      measured,
      incomplete: pluginIncomplete,
      blocked: [...new Set([...blocked, ...page.blocked])],
      ...(skipped ? { skipped } : {}),
      ...(late.length ? { late } : {}),
      surface: compiled.stats.scriptBytes.surface,
    }
  } catch (e) {
    return {
      findings: checks(compiled.problems, [], [], loaded),
      measured: [],
      incomplete: [
        {
          page: pageId,
          dir,
          problem: incomplete(
            `Page "${pageId}" could not be measured: ${why(e)}`,
          ),
        },
        ...pluginIncomplete,
      ],
      blocked: page ? [...page.blocked] : [],
    }
  } finally {
    await page?.close().catch(() => {})
  }
}

/**
 * Measures the pages of one revision in a real Chrome, over its DevTools pipe: each page in each direction its site's languages declare, at each width and in each
 * colour scheme. Never throws for the document or the options; what could not be measured is in `incomplete`, and a missing Chrome makes every page incomplete.
 */
export async function runMeasure(input: MeasureInput): Promise<Report> {
  try {
    return await measureAll(input)
  } catch (e) {
    // a document that is not a site (a page list that is missing, say): nothing could be measured
    return {
      revision: input.revision,
      build: '',
      profile: MEASURE_PROFILE,
      browser: '',
      findings: [],
      measured: [],
      incomplete: ids(input).map(page => ({
        page,
        problem: incomplete(`The document could not be measured: ${why(e)}`),
      })),
      blocked: [],
      skipped: [],
    }
  }
}

/** The pages a broken document was asked to measure, or its page ids as far as they can be read. */
export function ids(input: MeasureInput): string[] {
  if (input.pages?.length) return input.pages
  const ps = (input.doc as { pages?: unknown } | undefined)?.pages
  const found = Array.isArray(ps)
    ? ps.flatMap(p => (typeof p?.id === 'string' ? [p.id as string] : []))
    : []
  return found.length ? found : ['']
}

/** Whether a run of these classes only compiles the pages. */
const compiles = (classes: number[] = [1, 2]) => classes.every(c => c === 1)

async function measureAll(input: MeasureInput): Promise<Report> {
  input.signal?.throwIfAborted()
  const { doc } = input
  const asked = input.widths ?? Object.keys(LAYOUT).map(Number)
  const widths = asked.filter(w => Object.hasOwn(LAYOUT, w))
  const one = onlyScheme(doc)
  const themes = input.themes ?? (one ? [one] : ['light', 'dark'])
  const langs = doc.languages?.length ? doc.languages : [{ code: 'en' }]
  const declared = new Map<'ltr' | 'rtl', string>()
  for (const l of langs) {
    const d = l.dir === 'rtl' ? 'rtl' : 'ltr'
    if (!declared.has(d)) declared.set(d, l.code)
  }
  const dirs = [...declared.keys()].filter(
    d => !input.directions || input.directions.includes(d),
  )
  // a page that is in one language is drawn in its direction only; a site whose pages say none is measured in each it lists
  const spoken = doc.pages.some(p => p.lang !== undefined)
  const runsOf = (id: string) => {
    const page = spoken && doc.pages.find(p => p.id === id)
    if (!page) return dirs.map(dir => ({ dir, lang: declared.get(dir) }))
    const lang = page.lang ?? langs[0]!.code
    const dir: 'ltr' | 'rtl' =
      langs.find(l => l.code === lang)?.dir === 'rtl' ? 'rtl' : 'ltr'
    return dirs.includes(dir) ? [{ dir, lang }] : []
  }
  const pages =
    // the ids of a build: a page made from a row is measured as the page it comes from
    (input.pages && [...new Set(input.pages.map(pageSource))]) ??
    doc.pages
      // a page made from each row is measured on its first; with no rows none is built
      .filter(
        p => p.on && (p.each === undefined || input.data?.rows[p.each]?.length),
      )
      .map(p => p.id)
  const classes = input.classes ?? [1, 2]
  let build = ''
  try {
    build = await buildIdentity(
      doc,
      input.data,
      input.registry,
      input.files,
      undefined,
      {
        ...trackerOptions(input.trackers ?? {}),
        ...(input.favicon ? { favicon: input.favicon } : {}),
      },
    )
  } catch {
    // data that cannot be written as JSON: the compile of each page reports it
  }
  const profile = { version: MEASURE_PROFILE, widths, themes, directions: dirs }

  let browser = input.browser
  let own = false
  let none: Problem[] = []
  // a compile problem is found without a browser
  const compileOnly = compiles(classes)
  if (compileOnly) browser = undefined
  else if (!browser) {
    const o = await openBrowser({
      addArgs: SEALED,
      executable: input.executable,
      signal: input.signal,
    })
    if (o.ok) {
      browser = o.browser
      own = true
    } else none = o.problems
  }
  try {
    const compileOptions: CompileOptions = {
      registry: input.registry,
      data: input.data,
      links: { page: slug => slug, file: assetUrl },
      availableMedia: input.files && mediaAddresses(input.files),
      pictures: input.files && mediaPictures(input.files),
      fonts: input.fonts,
      icons: input.icons,
      ...(input.limits ? { limits: input.limits } : {}),
      ...(input.favicon ? { favicon: input.favicon } : {}),
      ...input.trackers,
    }
    const policy = browser
      ? deploymentPolicy(input.compiled ?? compileSite(doc, compileOptions))
      : NO_SCRIPTS
    const per: Parameters<typeof buildReport>[3] = []
    const onSurface = new Map<string, number>()
    const chromeDone =
      input.states && classes.includes(2) ? new Set<string>() : undefined
    const began = performance.now()
    const late = new Map<string, string[]>()
    let looking = 0
    for (const [nth, page] of pages.entries()) {
      input.signal?.throwIfAborted()
      /** An even share of the time left for the pages to come, once each has been measured as it opens, which takes as long as it did so far. */
      const until = () => {
        if (input.until === undefined) return Infinity
        const now = performance.now()
        const after = pages.length - nth - 1
        const opening = (now - began - looking) / (nth + 1)
        return now + (input.until - now - after * opening) / (after + 1)
      }
      const one = {
        page,
        findings: [] as Finding[],
        measured: [] as Report['measured'],
        incomplete: [] as Report['incomplete'],
        blocked: [] as string[],
        skipped: compileOnly
          ? ['class 1 only: nothing was measured in a browser']
          : chromeDone && browser
            ? []
            : skippedStates(doc, page),
      }
      if (!browser && !compileOnly)
        one.incomplete.push({ page, problem: none[0]! })
      else
        for (const { dir, lang } of runsOf(page)) {
          let from = 0
          const r = await measurePage(
            browser,
            input,
            compileOptions,
            policy,
            page,
            dir,
            lang,
            widths,
            themes,
            classes,
            chromeDone,
            () => {
              from = performance.now()
              return until()
            },
          )
          looking += from ? performance.now() - from : 0
          if (r.late) late.set(page, [...(late.get(page) ?? []), ...r.late])
          one.skipped.push(...(r.skipped ?? []))
          if (r.surface) onSurface.set(page, r.surface)
          one.findings.push(...r.findings)
          one.measured.push(...r.measured)
          one.incomplete.push(...r.incomplete)
          one.blocked.push(...r.blocked)
        }
      for (const w of asked.filter(w => !Object.hasOwn(LAYOUT, w)))
        one.incomplete.push({
          page,
          width: w,
          problem: incomplete(
            `The width ${w} is not in the profile (${Object.keys(LAYOUT).join(', ')}), so it was not measured.`,
          ),
        })
      one.findings = one.findings.filter(f => classes.includes(f.class))
      per.push(one)
    }
    const report = buildReport(
      input.revision,
      build,
      { ...profile, browser: browser?.version ?? '' },
      per,
      input.registry
        .measures()
        .map(m => ({ name: m.plugin, version: m.version })),
    )
    if (late.size) {
      report.late = [...late].flatMap(([p, tokens]) =>
        tokens.map(t => `${p} ${t}`),
      )
      const rest = [...late].map(
        ([p, t]) =>
          `"${p}" (${t.slice(0, 3).join(', ')}${t.length > 3 ? ` and ${t.length - 3} more` : ''})`,
      )
      report.skipped.unshift(
        `no time was left for ${report.late.length} states: ${rest.slice(0, 8).join(', ')}${rest.length > 8 ? ` and ${rest.length - 8} more pages` : ''}. Measure ${pages.length > 1 ? `one page at a time, such as pages: ["${[...late.keys()][0]}"]` : `one width at a time, such as widths: [${widths.at(-1)}]`}`,
      )
    }
    if (compileOnly) report.compiled = pages
    if (onSurface.size)
      report.surface = {
        bytes: Math.max(...onSurface.values()),
        limit: BUDGETS.surface,
        pages: [...onSurface.keys()],
      }
    return report
  } finally {
    if (own) await browser!.close()
  }
}

/**
 * Measures the revision `since` and the head of the site in one browser session, and returns the head's report with `compareReports`. A revision the store does not
 * hold is UNSUPPORTED_CAPABILITY; a site it does not hold is its own problem. A store with `limitsAt` has each run judged by the limits of its own revision; when
 * those of `since` cannot be rebuilt nothing is compared, and the result says `notCompared: 'limits'`.
 */
export async function measureSince(
  input: Omit<MeasureInput, 'doc' | 'revision' | 'compiled'> & {
    store: SiteStore
    site: string
    since: number
    /** The head already read, so the held fonts read after it hold its fonts; read from the store when absent. */
    head?: { doc: SiteDocument; revision: number }
  },
): Promise<
  | {
      ok: true
      report: Report
      comparison: ReturnType<typeof compareReports>
      notCompared?: 'limits'
    }
  | { ok: false; problems: Problem[] }
> {
  const { store, site, since, head: read, ...rest } = input
  const head = read ?? (await store.head(site))
  if ('problems' in head) return { ok: false, problems: head.problems }
  const before =
    Number.isInteger(since) && since >= 0 && since <= head.revision
      ? await store.get(site, since)
      : undefined
  if (!before)
    return {
      ok: false,
      problems: [
        (await store.damaged?.(site, since)) ?? {
          code: 'UNSUPPORTED_CAPABILITY',
          message: `The store does not hold revision ${since} of "${site}".`,
          path: 'since',
        },
      ],
    }
  let browser = rest.browser
  let own = false
  if (!browser && !compiles(rest.classes)) {
    const o = await openBrowser({
      addArgs: SEALED,
      executable: rest.executable,
      signal: rest.signal,
    })
    if (o.ok) {
      browser = o.browser
      own = true
    }
  }
  try {
    const shared = { ...rest, ...(browser ? { browser } : {}) }
    // each revision by the limits it was judged with, when the store keeps them; else the caller's, as before
    const judged = (limits: Limits | undefined) => ({
      ...shared,
      ...(limits ? { limits } : {}),
    })
    const was = store.limitsAt ? await store.limitsAt(site, since) : rest.limits
    const nowAt = await store.limitsAt?.(site, head.revision)
    const report = await runMeasure({
      ...judged(nowAt ?? rest.limits),
      // half of the time each
      ...(rest.until === undefined
        ? {}
        : { until: (performance.now() + rest.until) / 2 }),
      doc: head.doc,
      revision: head.revision,
    })
    // either side's limits unknown: the caller's would judge it by ceilings it was not judged with
    if (store.limitsAt && (was === undefined || nowAt === undefined))
      return {
        ok: true,
        report,
        comparison: { was: [], added: [] },
        notCompared: 'limits',
      }
    const old = await runMeasure({
      ...judged(was),
      doc: before,
      revision: since,
    })
    return {
      ok: true,
      report,
      comparison: compareReports(old, report, head.doc, input.registry),
    }
  } finally {
    if (own) await browser!.close()
  }
}
