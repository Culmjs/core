import type { Node, SiteDocument } from '@culmjs/core'
import { compilePage } from '@culmjs/core'
import {
  node,
  sampleRegistry,
  siteWith,
  text,
} from '../../core/__tests__/kit.ts'

const field = (id: string, props: Record<string, unknown>): Node => ({
  id,
  kind: 'field',
  name: id,
  slot: {},
  // a field a state may hide
  required: false,
  props: props as Node['props'],
})
const button = (
  id: string,
  label: string,
  on?: Node['on'],
  props = {},
): Node => ({
  id,
  kind: 'button',
  name: id,
  slot: {},
  props: { label, ...props },
  ...(on ? { on } : {}),
})
const OVER = ['one', 'two']
/** A form of two steps: step two is hidden while the state `step` is `one`. */
export const steps = (valid?: true, one?: 'one way'): Node => {
  const pane = (id: string, kid: Node): Node => ({
    ...node(id, 'column', [kid]),
    style: {
      when: OVER.filter(v => v !== id).map(is => ({
        state: 'step',
        is,
        decl: { hidden: true },
      })),
    },
  })
  return {
    ...node('f', 'form', [
      pane('one', field('nm', { label: 'Name', post: 'who', required: true })),
      pane('two', field('ph', { label: 'Phone', input: 'tel', post: 'tel' })),
      button('nx', 'Next', [
        {
          on: 'click',
          do: one
            ? { set: 'step', to: 'two' }
            : { step: 'step', by: 1, over: OVER, ...(valid ? { valid } : {}) },
        },
      ]),
      button('go', 'Send', undefined, { type: 'submit' }),
    ]),
    required: false,
    state: [{ name: 'step', values: OVER, initial: 'one' }],
  }
}
/** One field of each shape that holds help and an error. */
export const helped = (): Node =>
  node('f', 'form', [
    field('em', {
      label: 'Email',
      name: 'email',
      hint: 'For the receipt only',
      error: 'Write an address with an @',
      autocomplete: 'work email',
    }),
    field('ok', {
      label: 'I agree',
      input: 'checkbox',
      post: 'ok',
      hint: 'You can change your mind',
    }),
    field('sz', {
      label: 'Size',
      input: 'radio',
      post: 'size',
      hint: 'Pick one',
      options: [
        { value: 's', label: 'Small' },
        { value: 'm', label: 'Medium' },
      ],
    }),
    field('pk', {
      label: 'Pick',
      input: 'select',
      post: 'pick',
      options: [
        { value: 'a', label: 'One' },
        { value: 'b', label: 'Two' },
      ],
    }),
  ])
export const links = () =>
  node('sum', 'column', [
    text('l1', '', {
      props: { level: 'p', runs: [{ text: 'Email', link: { url: '#em' } }] },
    }),
    text('l2', '', {
      props: { level: 'p', runs: [{ text: 'Size', link: { url: '#sz' } }] },
    }),
  ])

export function htmlOf(
  children: Node[],
  more: Partial<SiteDocument> = {},
  lang?: string,
): string {
  const page = compilePage(siteWith(children, more), 'home', {
    registry: sampleRegistry(),
    ...(lang ? { lang } : {}),
    links: {
      page: (s: string) => `/${s}`,
      file: (i: string) => `/f/${i}`,
      form: () => 'http://localhost/none',
    },
  } as never)
  if (!page.ok) throw Error(JSON.stringify(page.problems))
  return page.html
}
