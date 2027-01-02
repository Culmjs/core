import type { Node, Style } from '../document/index.ts'
import { isObj } from '../document/rules.ts'
import { declPaths } from '../document/layers.ts'

/** One entry of `fileTypes`: a file name ending, a media type, or all of audio, image or video. */
const FILE_TYPE = /^(\.[\w.+-]+|(audio|image|video)\/\*|[a-z]+\/[\w.+-]+)$/i
const noWords = (key: string) =>
  `A file field drawn as an icon shows no words, so ${key} does nothing: the icon takes its colour and size from mark, and the button its size from input.width and input.height.`

/** What a field that takes a file allows beside it. A surface refuses every such field (`surfaceProblems`), so only a site runs this. */
export function checkFileField(
  w: Node,
  say: (message: string, path?: string) => void,
) {
  const p: Record<string, unknown> = isObj(w.props) ? w.props : {}
  if (p.input !== 'file') return
  if (
    typeof p.fileTypes === 'string' &&
    !p.fileTypes.split(',').every(x => FILE_TYPE.test(x.trim()))
  )
    say(
      'Its fileTypes is not a list of file name endings and media types with commas between, for example ".pdf,image/*".',
      'props.fileTypes',
    )
  if (p.value !== undefined)
    say(
      'A file field takes no value: only the visitor chooses a file. Remove value.',
      'props.value',
    )
  if (!isObj(w.style)) return
  for (const [at, d] of declPaths(w.style as Style) as [string, unknown][]) {
    if (!isObj(d)) continue
    if (p.icon === undefined) {
      if (d.appearance !== undefined)
        say(
          "Without the browser's button a file field shows nothing to press: set props.icon, or remove appearance.",
          `${at}.appearance`,
        )
      continue
    }
    if (d.padding !== undefined) say(noWords('padding'), `${at}.padding`)
    if (isObj(d.input))
      for (const k of ['color', 'size', 'weight'])
        if (d.input[k] !== undefined)
          say(noWords(`input.${k}`), `${at}.input.${k}`)
  }
}
