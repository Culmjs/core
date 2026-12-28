import type { Problem, SurfaceOp } from '@culmjs/core'
import { MAX_REQUEST_CHARS } from '@culmjs/core/internal/projection'
import type { Surface } from './create.ts'
import type { LineResult, Patch, StreamStep, SurfaceStream } from './types.ts'

/** Counted lines in one stream, refused ones included. */
export const STREAM_OPS = 500
/** A line is a request of one op: it gets the cap a request has. */
const MAX_LINE_CHARS = MAX_REQUEST_CHARS

const LIMIT: Problem = {
  code: 'RESOURCE_LIMIT_EXCEEDED',
  path: 'stream',
  measured: STREAM_OPS + 1,
  limit: STREAM_OPS,
  message: `A stream holds at most ${STREAM_OPS} lines.`,
}
const CLOSED: Problem = {
  code: 'INVALID_OPERATION',
  path: 'stream',
  message: 'The stream is closed.',
}
const tooLong = (measured: number): Problem => ({
  code: 'RESOURCE_LIMIT_EXCEEDED',
  path: 'line',
  measured,
  limit: MAX_LINE_CHARS,
  message: `A line holds at most ${MAX_LINE_CHARS} characters.`,
})
/** The last line of an answer that stopped in the middle of it (`close({ cut: true })`). */
export const CUT: Problem = {
  code: 'INVALID_OPERATION',
  path: 'line',
  message: 'The answer stopped in the middle of this line, so it is left out.',
}
const NOT_AN_OP: Problem = {
  code: 'INVALID_OPERATION',
  path: 'line',
  message: 'A line is one op written as a JSON object.',
}

/** Each line of text an op, run through `apply` alone; a line with no `tree` is for the home page. */
export function openStream(apply: Surface['apply']): SurfaceStream {
  let buffer = ''
  // the rest of a line already refused as too long, up to its newline
  let dropping = false
  let count = 0
  let applied = 0
  let refused = 0
  let stopped: Problem | undefined

  const take = (raw: string, step: StreamStep) => {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    // the raw length, so a cut between `\r` and `\n` is judged the same
    if (raw.length <= MAX_LINE_CHARS && !text.trim()) return
    if (++count > STREAM_OPS) return void (stopped = LIMIT)
    const line = count
    const refuse = (problems: Problem[]) => {
      refused++
      step.lines.push({ line, ok: false, problems })
    }
    if (raw.length > MAX_LINE_CHARS) return refuse([tooLong(raw.length)])
    let op: unknown
    try {
      op = JSON.parse(text)
    } catch {
      return refuse([{ ...NOT_AN_OP }])
    }
    if (typeof op !== 'object' || op === null || Array.isArray(op))
      return refuse([{ ...NOT_AN_OP }])
    if (!Object.hasOwn(op, 'tree'))
      (op as { tree: unknown }).tree = { page: 'home' }
    const r = apply([op as SurfaceOp])
    if (!r.ok) return refuse(r.problems)
    applied++
    step.patches.push(r.patch)
    step.lines.push({
      line,
      ok: true,
      op: op as SurfaceOp,
      ...(r.notices && { notices: r.notices }),
    })
  }

  // a function, so the checks before a `take` do not narrow what it may set
  const ended = (step: StreamStep): StreamStep =>
    stopped ? { ...step, stopped: { ...stopped } } : step

  const write = (chunk: string): StreamStep => {
    // bytes or a list would never show a newline: a caller's mistake, not a line to refuse
    if (typeof chunk !== 'string')
      throw new TypeError(
        `A stream takes text, not ${Object.prototype.toString.call(chunk).slice(8, -1)}: decode bytes first, for example with TextDecoder.`,
      )
    const step = { lines: [] as LineResult[], patches: [] as Patch[] }
    if (stopped) return ended(step)
    let start = 0
    for (let end; !stopped && (end = chunk.indexOf('\n', start)) >= 0;) {
      const raw = buffer + chunk.slice(start, end)
      buffer = ''
      start = end + 1
      if (dropping) dropping = false
      else take(raw, step)
    }
    if (!stopped && !dropping) buffer += chunk.slice(start)
    if (!stopped && buffer.length > MAX_LINE_CHARS) {
      take(buffer, step)
      buffer = ''
      dropping = true
    }
    return ended(step)
  }

  return {
    write,
    close(o) {
      const step: StreamStep = { lines: [], patches: [] }
      if (o?.cut && !stopped && !dropping && buffer.trim()) {
        // counted as a refused line, as one that is no op is
        take('x', step)
        const last = step.lines.at(-1)
        if (last && !last.ok) last.problems = [{ ...CUT }]
      } else if (!stopped && !dropping && buffer) take(buffer, step)
      const last = ended(step)
      buffer = ''
      stopped = CLOSED
      return { ...last, applied, refused }
    },
  }
}
