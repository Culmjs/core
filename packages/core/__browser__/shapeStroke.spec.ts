// Real Chromium verification of SVG stroke cap, join and non-scaling-stroke on standalone and grouped paths at 1x and 2x.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Node, ShapeStroke } from '../src/index.ts'
import { node } from '../__tests__/kit.ts'
import {
  openBrowser,
  type Browser,
  type Page,
} from '../../tools/src/measure/browser.ts'
import { decodePng, type Image } from '../../tools/src/measure/png.ts'
import { css, openDoc } from './openDoc.ts'

let browser: Browser
before(async () => {
  const o = await openBrowser()
  assert.ok(o.ok, JSON.stringify(o))
  browser = o.browser
})
after(() => browser?.close())

const px = (n: number) => ({ n, unit: 'px' as const })
const SLOT = { x: 0, y: 0, w: 100, h: 100 }
const HLINE = { type: 'path' as const, d: 'M10 50L90 50', view: [100, 100] }
const STROKE_PROPS = ['strokeLinecap', 'strokeLinejoin', 'vectorEffect']

const shape = (
  id: string,
  label: string,
  size: number,
  props: object,
  children?: Node[],
): Node =>
  ({
    id,
    kind: 'shape',
    name: id,
    slot: {},
    props: { label, ...props },
    style: { base: { width: px(size), height: px(size) } },
    ...(children ? { children } : {}),
  }) as Node

const part = (id: string, props: object, slot = SLOT): Node =>
  ({ id, kind: 'shape', name: id, slot, props }) as Node

const svgSel = (label: string) =>
  `document.querySelector('svg[aria-label=${JSON.stringify(label)}]')`

async function captureSvg(p: Page, label: string): Promise<Image> {
  const clip = await p.evaluate<{ x: number; y: number; w: number; h: number }>(
    `(() => { const r = ${svgSel(label)}.getBoundingClientRect(); return { x: Math.round(r.x + scrollX), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) } })()`,
  )
  return decodePng(await p.screenshot(clip))
}

const pixel = (img: Image, x: number, y: number): [number, number, number] => {
  const o = (y * img.width + x) * 4
  return [img.rgba[o]!, img.rgba[o + 1]!, img.rgba[o + 2]!]
}
const isDark = ([r, g, b]: [number, number, number]) =>
  r < 30 && g < 30 && b < 30
const isWhite = ([r, g, b]: [number, number, number]) =>
  r > 240 && g > 240 && b > 240

/** Summed vertical ink coverage (CSS px) of a black horizontal stroke over white in column `x`. */
function strokeWidthPx(img: Image, x: number, y0 = 0, y1 = img.height): number {
  let ink = 0
  for (let y = y0; y < y1; y++) {
    const [r, g, b] = pixel(img, x, y)
    ink += (255 - (r + g + b) / 3) / 255
  }
  return ink
}

const nearWidth = (got: number, want: number, label: string) =>
  assert.ok(
    Math.abs(got - want) <= 0.6,
    `${label}: measured ${got.toFixed(2)}px, expected ~${want}px`,
  )

test('standalone and grouped paths at 1x and 2x render expected widths for default and non-scaling strokes', () => {
  const plain: ShapeStroke = { color: '#000000', width: 4 }
  const stable: ShapeStroke = {
    color: '#000000',
    width: 4,
    cap: 'round',
    join: 'bevel',
    vectorEffect: 'non-scaling-stroke',
  }
  const topLine = { type: 'path' as const, d: 'M10 30L90 30', view: [100, 100] }
  const botLine = { type: 'path' as const, d: 'M10 70L90 70', view: [100, 100] }
  const mkPair = (
    prefix: string,
    build: (id: string, label: string, size: number) => Node,
  ) => [
    build(`${prefix}1`, `${prefix}-1x`, 100),
    build(`${prefix}2`, `${prefix}-2x`, 200),
  ]

  const wrap: Node = {
    ...node('wrap', 'column', [
      ...mkPair('solo', (id, l, sz) =>
        shape(id, l, sz, { geometry: HLINE, fill: 'none', stroke: plain }),
      ),
      ...mkPair('solons', (id, l, sz) =>
        shape(id, l, sz, { geometry: HLINE, fill: 'none', stroke: stable }),
      ),
      ...mkPair('layer', (id, l, sz) =>
        shape(
          id,
          l,
          sz,
          {
            geometry: { type: 'group', combine: 'layer', view: [100, 100] },
            fill: 'none',
            stroke: stable,
          },
          [
            part(`${id}a`, { geometry: topLine, fill: 'none' }),
            part(`${id}b`, {
              geometry: botLine,
              fill: 'none',
              stroke: {
                color: '#000000',
                width: 4,
                cap: 'square',
                join: 'miter',
                vectorEffect: 'none',
              },
            }),
          ],
        ),
      ),
      ...mkPair('union', (id, l, sz) =>
        shape(
          id,
          l,
          sz,
          {
            geometry: { type: 'group', combine: 'union', view: [100, 100] },
            fill: 'none',
            stroke: stable,
          },
          [
            part(`${id}a`, {
              geometry: HLINE,
              fill: 'none',
              stroke: { color: '#ff0000', width: 12, vectorEffect: 'none' },
            }),
          ],
        ),
      ),
      ...mkPair('sub', (id, l, sz) =>
        shape(
          id,
          l,
          sz,
          {
            geometry: { type: 'group', combine: 'subtract', view: [100, 100] },
            fill: 'none',
            stroke: stable,
          },
          [
            part(`${id}s`, { geometry: HLINE }),
            part(
              `${id}c`,
              { geometry: { type: 'rect' } },
              { x: 0, y: 0, w: 20, h: 100 },
            ),
          ],
        ),
      ),
    ]),
    style: { base: { bg: '#ffffff', gap: 12, padding: 12 } },
  }

  return openDoc(browser, [wrap], { width: 800, scheme: 'light' }, async p => {
    const stableCss = {
      strokeLinecap: 'round',
      strokeLinejoin: 'bevel',
      vectorEffect: 'non-scaling-stroke',
    }
    assert.deepEqual(
      await css(p, `${svgSel('solo-1x')}.querySelector('path')`, STROKE_PROPS),
      { strokeLinecap: 'butt', strokeLinejoin: 'miter', vectorEffect: 'none' },
    )
    assert.deepEqual(
      await css(
        p,
        `${svgSel('solons-2x')}.querySelector('path')`,
        STROKE_PROPS,
      ),
      stableCss,
    )
    assert.deepEqual(
      await css(
        p,
        `${svgSel('layer-2x')}.querySelectorAll('path')[0]`,
        STROKE_PROPS,
      ),
      stableCss,
    )
    assert.deepEqual(
      await css(
        p,
        `${svgSel('layer-2x')}.querySelectorAll('path')[1]`,
        STROKE_PROPS,
      ),
      {
        strokeLinecap: 'square',
        strokeLinejoin: 'miter',
        vectorEffect: 'none',
      },
    )
    assert.deepEqual(
      await css(p, `${svgSel('union-2x')}.querySelector('path')`, STROKE_PROPS),
      stableCss,
    )
    assert.deepEqual(
      await css(p, `${svgSel('sub-2x')}.querySelector('g path')`, STROKE_PROPS),
      stableCss,
    )
    assert.deepEqual(
      await css(p, `${svgSel('sub-2x')}.querySelector('mask svg rect')`, [
        'stroke',
        'vectorEffect',
      ]),
      { stroke: 'none', vectorEffect: 'none' },
    )

    // Standalone: default scales 4px -> 8px; non-scaling-stroke stays 4px at 1x and 2x
    nearWidth(strokeWidthPx(await captureSvg(p, 'solo-1x'), 50), 4, 'solo-1x')
    nearWidth(strokeWidthPx(await captureSvg(p, 'solo-2x'), 100), 8, 'solo-2x')
    nearWidth(
      strokeWidthPx(await captureSvg(p, 'solons-1x'), 50),
      4,
      'solons-1x',
    )
    nearWidth(
      strokeWidthPx(await captureSvg(p, 'solons-2x'), 100),
      4,
      'solons-2x',
    )

    // Layer group: inherited child stays 4px at 2x; child with vectorEffect none doubles to 8px
    const l1 = await captureSvg(p, 'layer-1x')
    const l2 = await captureSvg(p, 'layer-2x')
    nearWidth(strokeWidthPx(l1, 50, 0, 50), 4, 'layer-1x inherited')
    nearWidth(strokeWidthPx(l2, 100, 0, 100), 4, 'layer-2x inherited')
    nearWidth(strokeWidthPx(l1, 50, 50, 100), 4, 'layer-1x override')
    nearWidth(strokeWidthPx(l2, 100, 100, 200), 8, 'layer-2x override')

    // Union and subtract groups: outer non-scaling-stroke holds width at 4px, cutter masks left edge
    nearWidth(strokeWidthPx(await captureSvg(p, 'union-1x'), 50), 4, 'union-1x')
    nearWidth(
      strokeWidthPx(await captureSvg(p, 'union-2x'), 100),
      4,
      'union-2x',
    )
    const sub1 = await captureSvg(p, 'sub-1x')
    const sub2 = await captureSvg(p, 'sub-2x')
    nearWidth(strokeWidthPx(sub1, 50), 4, 'sub-1x')
    nearWidth(strokeWidthPx(sub2, 100), 4, 'sub-2x')
    assert.ok(isWhite(pixel(sub1, 12, 50)), 'sub-1x mask cuts left segment')
    assert.ok(isWhite(pixel(sub2, 24, 100)), 'sub-2x mask cuts left segment')
  })
})

test('rendered pixels distinguish butt, round and square caps and miter, round and bevel joins', () => {
  const capPath = { type: 'path' as const, d: 'M30 50L70 50', view: [100, 100] }
  const joinPath = {
    type: 'path' as const,
    d: 'M40 80L40 40L80 40',
    view: [100, 100],
  }
  const wrap: Node = {
    ...node('cjwrap', 'column', [
      ...(['butt', 'round', 'square'] as const).map(cap =>
        shape(`cap${cap}`, `cap-${cap}`, 100, {
          geometry: capPath,
          fill: 'none',
          stroke: { color: '#000000', width: 24, cap },
        }),
      ),
      ...(['miter', 'round', 'bevel'] as const).map(join =>
        shape(`join${join}`, `join-${join}`, 100, {
          geometry: joinPath,
          fill: 'none',
          stroke: { color: '#000000', width: 24, join },
        }),
      ),
    ]),
    style: { base: { bg: '#ffffff', gap: 12, padding: 12 } },
  }

  return openDoc(browser, [wrap], { width: 800, scheme: 'light' }, async p => {
    const butt = await captureSvg(p, 'cap-butt')
    const roundCap = await captureSvg(p, 'cap-round')
    const square = await captureSvg(p, 'cap-square')
    assert.ok(isWhite(pixel(butt, 22, 50)) && isWhite(pixel(butt, 20, 40)))
    assert.ok(
      isDark(pixel(roundCap, 22, 50)) && isWhite(pixel(roundCap, 20, 40)),
    )
    assert.ok(isDark(pixel(square, 22, 50)) && isDark(pixel(square, 20, 40)))

    const miter = await captureSvg(p, 'join-miter')
    const roundJoin = await captureSvg(p, 'join-round')
    const bevel = await captureSvg(p, 'join-bevel')
    assert.ok(isDark(pixel(miter, 30, 30)) && isDark(pixel(miter, 32, 32)))
    assert.ok(
      isWhite(pixel(roundJoin, 30, 30)) && isDark(pixel(roundJoin, 32, 32)),
    )
    assert.ok(isWhite(pixel(bevel, 30, 30)) && isWhite(pixel(bevel, 32, 32)))
    assert.ok(isDark(pixel(bevel, 37, 37)))
  })
})
