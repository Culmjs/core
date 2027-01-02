import assert from 'node:assert/strict'
import { withPattern } from '../withPattern.ts'
import { readFileSync } from 'node:fs'
import { compilePage } from '../../src/compile/index.ts'
import type { Node, SiteDocument } from '../../src/document/index.ts'
import { LIVE_INTEGRITY } from '../../src/scripts/scriptsMin.ts'
import { slotFor } from '../../src/document/tree.ts'
import { LOOK, node, projectsList, sampleRegistry, siteWith } from '../kit.ts'

/** A page of a document, compiled with the sample registry: the live page unless `mode` says the editor's. */
export function pageOf(
  doc: SiteDocument,
  mode: 'live' | 'edit' = 'live',
): string {
  const r = compilePage(doc, 'home', { registry: sampleRegistry(), mode })
  assert.ok(r.ok, JSON.stringify(r.problems))
  return r.html
}

/** The text of the page's one `<style>`. */
export function styleOf(html: string): string {
  const all = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)]
  assert.equal(all.length, 1)
  return all[0][1]
}

const BETA3_LIVE = 'sha256-XrEQzId7s0wirxXPf3YSl+hUAfX3QWOFHxV9k+VatkE='

/** A button with no link is a `<button type="button">` now, where beta.3 wrote an `a` with no `href`: beta.3's page as the compiler writes that button. */
export const linklessAsButton = (html: string): string =>
  html.replace(
    /<a class="([^"]*)">([^<]*)<\/a>/g,
    '<button class="$1" type="button">$2</button>',
  )

/** Asserts two pages hold the same element tree: equal once the `<style>` is removed and every class value is blanked, since class numbering may shift when rules change. */
export function sameTree(a: string, b: string): void {
  const bare = (h: string) =>
    linklessAsButton(withPattern(h))
      // beta.9: a dialog has a name, so the features page's dialog points at the button that opens it, which gets an id
      .replace(' aria-labelledby="w-open1"', '')
      .replace(' id="w-open1"', '')
      // beta.10: a form's trap takes no focus
      .replaceAll('aria-hidden="true" inert>', 'aria-hidden="true">')
      .replace(/<style>[\s\S]*?<\/style>/, '')
      // the head names the live script since the release after beta.11
      .replace(/<link rel="preload" as="script"[^>]*>/, '')
      // A16 (R15 exception): the live script now reads a checkbox, radio and select, so its hash moved from beta.3's
      .replaceAll(BETA3_LIVE, LIVE_INTEGRITY)
      // the settings of a live list are in one order of keys since the release after beta.11
      .replaceAll(
        '{&quot;source&quot;:&quot;items&quot;,&quot;load&quot;:&quot;view&quot;,&quot;rows&quot;:&quot;rows&quot;}',
        '{&quot;load&quot;:&quot;view&quot;,&quot;rows&quot;:&quot;rows&quot;,&quot;source&quot;:&quot;items&quot;}',
      )
      .replace(/class="[^"]*"/g, 'class=""')
  assert.equal(bare(a), bare(b))
}

/** A page as beta.3 wrote it, from `cssSize-<name>.beta3.html.txt`. */
export const beta3 = (name: string): string =>
  readFileSync(
    new URL(`./cssSize-${name}.beta3.html.txt`, import.meta.url),
    'utf8',
  )

/** What beta.5 and beta.6 added to beta.3's base rules: the dark scheme declares itself (fixed, and auto on a dark system), and the form's button and field control follow the look radius. */
export const BETA5 = (css: string) =>
  css
    .replace(
      '.s-site.s-scheme-dark{',
      '.s-site.s-scheme-dark{color-scheme:dark;',
    )
    .replace(
      '.s-site.s-scheme-auto{',
      '.s-site.s-scheme-auto{color-scheme:dark;',
    )
    .replace(
      'currentColor;border-radius:6px;',
      'currentColor;border-radius:var(--s-radius,6px);',
    )
    // beta.6: the field control follows the look radius too
    .replace(
      'var(--s-bg));border-radius:6px;',
      'var(--s-bg));border-radius:var(--s-radius,6px);',
    )

/** The pages of this file with the drawing each is compared in: the mode it compiles in, and the script that brings its run-time markup to the page. */
export const PAGES = {
  plain: { doc: plainDoc, mode: 'live' as const },
  features: {
    doc: featuresDoc,
    mode: 'live' as const,
    // the dialog and the popover opened, as a click on their button does
    open: "document.querySelector('dialog').showModal();document.querySelector('[popover]').showPopover()",
  },
  list: {
    doc: listDoc,
    mode: 'live' as const,
    // the live script clones the row template into the list; so does this
    open: "const t = document.querySelector('template'); t.parentElement.append(t.content.cloneNode(true), t.content.cloneNode(true))",
  },
  placeholder: { doc: placeholderDoc, mode: 'edit' as const },
}

/** Gives every child with no slot of a row or a column the slot the editor gives it, `{ grow: 0, align: 'stretch' }`. */
const withSlots = (n: Node): Node => ({
  ...n,
  ...(n.children
    ? {
        children: n.children.map(c =>
          withSlots(
            n.kind === 'row' || n.kind === 'column'
              ? { ...c, slot: { ...slotFor(n.kind, c), ...c.slot } }
              : c,
          ),
        ),
      }
    : {}),
})
const slotted = (d: SiteDocument): SiteDocument => ({
  ...d,
  pages: d.pages.map(p => ({ ...p, root: withSlots(p.root) })),
})

type Style = NonNullable<NonNullable<Node['style']>['base']>
const styled = (n: Node, base: Style): Node => ({
  ...n,
  style: { base } as Node['style'],
})
const words = (id: string, font?: Style['font']): Node =>
  styled(
    {
      ...node(id, 'text'),
      props: { level: 'p', runs: [{ text: id }] },
    },
    font ? { font } : {},
  )
const button = (id: string, base: Style): Node =>
  styled({ ...node(id, 'button'), props: { label: id } }, base)

/** A page of plain flow children and controls: beta.3 writes `flex:0 1 auto` on most of them. */
export function plainDoc(): SiteDocument {
  return slotted(
    siteWith(
      [
        node('fonts', 'row', [
          words('a', 'sys:serif'),
          words('b', 'sys:sans'),
          words('c', 'sys:mono'),
        ]),
        node('sized', 'row', [
          node('grown', 'box', undefined, { grow: 1 }),
          node('fixed', 'box', undefined, {
            grow: 0,
            basis: { n: 200, unit: 'px' },
          }),
        ]),
        styled(node('padded', 'box'), {
          padding: [10, 16, 10, 16],
          radius: [4, 4, 4, 4],
          margin: [8, 8, 8, 8],
        }),
        button('b1', { bg: 'brand' }),
        button('b2', {
          bg: 'brand',
          border: { width: 1, color: 'line' },
          weight: 600,
        }),
        button('b3', {
          bg: 'brand',
          border: { width: 1, color: 'line', sides: ['top'] },
        }),
        node('form', 'form', [
          { ...node('f1', 'field'), props: { name: 'email', label: 'Email' } },
          button('send', {}),
        ]),
        {
          ...node('more', 'details'),
          props: { summary: 'More', marker: 'chevron-end' },
        },
      ],
      {
        centreMaxWidth: true,
        look: { ...LOOK, labelFont: 'sys:mono' },
      },
    ),
  )
}

/** A page of the features that carry their own rules: an embed, two cursor patterns, two layers, a details with no marker. */
export function featuresDoc(): SiteDocument {
  return slotted(
    siteWith([
      {
        ...node('embed', 'embed'),
        props: { provider: 'youtube', id: 'dQw4w9WgXcQ' },
      },
      {
        ...node('glow', 'box'),
        props: {
          pattern: { tile: 'dots', color: 'ink', strength: 20, cursor: 'glow' },
        },
      },
      {
        ...node('cells', 'box'),
        props: {
          pattern: {
            tile: 'dots',
            color: 'ink',
            strength: 20,
            cursor: 'cells',
          },
        },
      },
      {
        ...button('open1', {}),
        props: { label: 'Open', command: 'show-modal', opens: 'dlg' },
      },
      // named by the button that opens it: a name adds attributes only, so the page keeps beta.3's elements
      {
        ...node('dlg', 'box'),
        props: { layer: 'dialog', labelledBy: 'open1' },
      },
      {
        ...button('open2', {}),
        props: { label: 'Pop', command: 'toggle-popover', opens: 'pop' },
      },
      { ...node('pop', 'box'), props: { layer: 'popover-auto' } },
      {
        ...node('plain', 'details'),
        props: { summary: 'Plain', marker: 'none' },
      },
    ]),
  )
}

/** A live list whose row template holds a form, which is not required, since a required form may not sit in repeated rows. */
export function listDoc(): SiteDocument {
  const list: Node = {
    ...projectsList(),
    live: { source: 'items', load: 'view', rows: 'rows' },
  }
  list.children![0]!.children!.push({
    ...node('rowform', 'form', [
      { ...node('rf1', 'field'), props: { name: 'email', label: 'Email' } },
      button('rsend', {}),
    ]),
    required: false,
  } as Node)
  return slotted(
    siteWith([list], {
      backends: [{ name: 'api', url: 'https://api.example.com' }],
      liveSources: [{ name: 'items', backend: 'api', path: '/items' }],
    }),
  )
}

/** The editor's page: a photo and a video with nothing chosen, which are drawn as placeholders. */
export function placeholderDoc(): SiteDocument {
  return slotted(
    siteWith([
      node('photo', 'image'),
      node('clip', 'video'),
      words('after', 'sys:sans'),
    ]),
  )
}
