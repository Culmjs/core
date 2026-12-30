import { codesPerSecond, finalPass } from './gpuLimiter.ts'

export type Rect = [number, number, number, number]
/** index, CSS width and height, grid pixels for each CSS pixel, the seed when the region starts, the pointer in the region. */
export type Region = [
  number,
  number,
  number,
  number,
  number[] | undefined,
  number[],
]
type Uniforms = Record<string, number[]>
// 0: limited, 1: exact reviewed snapshot, 2: framework builtin + reviewed.
export type Binding = [string, Uniforms, number, string?]
type WasmTuple = [WebAssembly.Memory, (dt: number) => void, () => number]
type Target = [WebGLTexture, WebGLFramebuffer, number?, number?]
type Material = [
  ...Binding,
  number?,
  WebGLProgram?,
  (WasmTuple | 0)?,
  Target[]?,
]
type Frame = [Region[], number, number, number, Material[]?]

/** Every effect draws to private storage. The canvas only receives the checked, completed composite, one region at a time. */
export const acquire = (first: MessageEvent<Frame>) => {
  const canvas = new OffscreenCanvas(1, 1),
    fail = () => postMessage(0),
    G = (c: unknown) => {
      if (c) throw 0
    }
  canvas.addEventListener('webglcontextlost', fail)
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    premultipliedAlpha: false,
  })!
  if (!gl) return fail()
  const shader = (kind: number, s: string, o = gl.createShader(kind)!) => (
    gl.shaderSource(o, '#version 300 es\n' + s),
    gl.compileShader(o),
    o
  )
  const vertex = shader(
    35633,
    'void main(){int i=gl_VertexID;gl_Position=vec4(i%2*4-1,i/2*4-1,0,1);}',
  )
  const programs: Record<string, WebGLProgram> = {},
    pending: WebGLProgram[] = []
  function program(body: string, values?: Uniforms, wasm?: string) {
    if (values) {
      let pre = 'uniform sampler2D u_noise' + (wasm ? ',u_field;' : ';')
      for (const k in values) {
        const n = values[k].length
        pre += 'uniform ' + (n < 2 ? 'float' : 'vec' + n) + ' u_' + k + ';'
      }
      body =
        pre +
        body +
        'void main(){vec3 c=shade(gl_FragCoord.xy/u_R).rgb;u_O=vec4(mix(mix(c,vec3(0),isnan(c)),vec3(0),isinf(c)),1);}'
    }
    let p = programs[body]
    return (
      p ||
      (pending.push((p = programs[body] = gl.createProgram()!)),
      [vertex, shader(35632, 'precision highp float;out vec4 u_O;' + body)].map(
        s => gl.attachShader(p, s),
      ),
      gl.linkProgram(p),
      p)
    )
  }
  const materials = first.data[4]!,
    last = program(finalPass),
    ext = gl.getExtension('KHR_parallel_shader_compile'),
    F = 36160,
    T = 3553,
    most = gl.getParameter(3379)
  const target = (): Target => {
    const t = gl.createTexture(),
      f = gl.createFramebuffer()
    G(!t || !f)
    return [t!, f!]
  }
  /** Bind to a unit; allocate again when the size changed. `smooth` for a texture that is read at another size. */
  const bind = (
    unit: number,
    t: Target,
    smooth: number | boolean,
    w?: number,
    h?: number,
    d: Uint8Array | null = null,
    field?: number,
  ) => {
    gl.activeTexture(33984 + unit)
    gl.bindTexture(T, t[0])
    ;[0, 1, 2, 3].map(k =>
      gl.texParameteri(
        T,
        10240 + k,
        k > 1 ? (unit ? 33071 : 10497) : smooth ? 9729 : 9728,
      ),
    )
    if (w && (d || w ^ t[2]! || h! ^ t[3]!)) {
      gl.texImage2D(
        T,
        0,
        field ? 33321 : 32856,
        (t[2] = w),
        (t[3] = h)!,
        0,
        field ? 6403 : 6408,
        5121,
        d,
      )
      if (!d) {
        gl.bindFramebuffer(F, t[1])
        gl.framebufferTexture2D(F, 36064, T, t[0], 0)
      }
    }
  }
  bind(
    0,
    target(),
    0,
    16,
    16,
    new Uint8Array(1024).map((_, i) => (i * 73) ^ ((i >> 2) * 59)),
  )
  /** the picture of a module's field */
  const plane = target()
  let prev = 0
  const bad = () => gl.getError() || gl.isContextLost()
  function render({ data: [regions, t, scale, scroll] }: MessageEvent<Frame>) {
    const draws: (() => [number, ImageBitmap])[] = [],
      out: [number, ImageBitmap?][] = [],
      dt = Math.max(0, Math.min(0.033, t - prev))
    for (const [i, W, H, grid, seed, pointer] of regions) {
      const mat = materials[i],
        [source, settings, rev, wb, before = 0] = mat,
        [w, h, rw, rh] = [W, H, W * scale, H * scale].map(v =>
          Math.max(1, Math.min(most, v * grid) | 0),
        )
      let field: Uint8Array | undefined
      if (wb)
        try {
          G(mat[6] === 0)
          let m = mat[6]
          if (!m) {
            const B = Uint8Array.from(atob(wb), c => c.charCodeAt(0))
            G((B.length - 1) >>> 9)
            const ex = new WebAssembly.Instance(new WebAssembly.Module(B))
                .exports as {
                memory: WebAssembly.Memory
                reset: () => void
                step: (dt: number) => void
                fieldPtr: () => number
              },
              mem = ex.memory
            let g = mem.buffer.byteLength - 65536
            try {
              mem.grow(1)
              g = 1
            } catch {
              /* fixed 1-page maximum throws RangeError */
            }
            G(g)
            ex.reset()
            m = mat[6] = [mem, ex.step, ex.fieldPtr]
          }
          m[1](dt * (settings.set_speed || [1])[0])
          const p = m[2]()
          G(p !== (p | 0))
          field = new Uint8Array(m[0].buffer, p, 1024)
        } catch {
          mat[6] = 0
          out.push([i])
          continue
        }
      const values = {
        R: [rw, rh],
        resolution: [W, H],
        pointer,
        time: [t],
        scroll: [scroll],
        ...settings,
      }
      const sh = mat[5] || (mat[5] = program(source, values, wb)),
        keep = !seed && mat[7],
        tex = mat[7] || (mat[7] = [target(), target(), target()]),
        after = keep ? before + codesPerSecond * dt : 0
      mat[4] = after % 4
      const S = [...(seed || [0, 0, 0]).slice(0, 3)]
      S[3] = rev
        ? 2
        : keep
          ? (before | 0) ^ (after | 0)
            ? mat[4] < 1
              ? 4
              : 3
            : -1
          : (seed || S)[3] || 0
      draws.push(() => {
        // the raw drawing, what the region shows now, and what it will show
        const [raw, a, b] = tex
        const run = (p: WebGLProgram, v: Uniforms, x: Target, q: number[]) => {
          gl.useProgram(p)
          const loc = (k: string) => gl.getUniformLocation(p, 'u_' + k)
          gl.uniform1iv(loc('T'), q)
          gl.uniform1i(loc('field'), 4)
          for (const k in v)
            gl[
              ('uniform' + v[k].length + 'fv') as
                'uniform1fv' | 'uniform2fv' | 'uniform3fv' | 'uniform4fv'
            ](loc(k), v[k])
          gl.bindFramebuffer(F, x[1])
          gl.viewport(0, 0, x[2]!, x[3]!)
          gl.drawArrays(4, 0, 3)
        }
        if (field) bind(4, plane, 1, 32, 32, field, 1)
        bind(1, raw, scale < 1, rw, rh)
        run(sh, values, raw, [0, 0])
        bind(3, b, 0, w, h)
        bind(2, a, a[2]! ^ w || a[3]! ^ h, a[2] || w, a[3] || h)
        run(last, { S, R: [w, h] }, b, [1, 2])
        tex.reverse()
        tex.unshift(tex.pop()!)
        if (canvas.width ^ w) canvas.width = w
        if (canvas.height ^ h) canvas.height = h
        gl.bindFramebuffer(36008, b[1])
        gl.bindFramebuffer(36009, null)
        gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, 16384, 9728)
        return [i, canvas.transferToImageBitmap()]
      })
    }
    const wait = (st: number) =>
      pending.some(p => !gl.getProgramParameter(p, st))
    function ready(): void {
      if (ext && wait(37297)) return void setTimeout(ready, 8)
      if (wait(35714)) return fail()
      pending.length = 0
      for (const f of draws) out.push(f())
      prev = t
      if (bad()) fail()
      else
        postMessage(out, {
          transfer: out.flatMap(o => o[1] || []),
        })
    }
    ready()
  }
  gl.disable(3024)
  onmessage = render
  render(first)
}
