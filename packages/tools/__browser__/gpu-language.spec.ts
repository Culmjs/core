import assert from 'node:assert/strict'
import test from 'node:test'
import { checkShader } from '@culmjs/core'
import { openBrowser } from '../src/measure/browser.ts'

const source = `float all(vec2 p){
  float v = 0.0;
  v += fract(p.x) + floor(p.x) + step(0.5, p.x) + mod(p.x, 2.0);
  v -= pow(p.x, p.y) + sqrt(p.x) + atan(p.x) + atan(p.y, p.x);
  v *= length(fract(p) + floor(p) + step(0.5, p) + step(p, p) + mod(p, 2.0) + mod(p, p));
  v /= dot(pow(p, p) + sqrt(p), atan(p) + atan(p, p));
  int n = 4;
  n += 1; n -= 1; n *= 2; n /= 3;
  p.x += float(n);
  p *= 0.5;
  return v + p.x;
}
vec4 shade(vec2 uv){ return vec4(all(uv)); }`.replaceAll('all(', 'every1(')

test('a shader with every function and compound assignment compiles in WebGL 2', async t => {
  assert.equal(
    checkShader(source, {}).ok,
    true,
    JSON.stringify(checkShader(source, {})),
  )
  const b = await openBrowser()
  assert.ok(b.ok)
  t.after(() => b.browser.close())
  const p = await b.browser.newPage()
  const log = await p.evaluate<string>(`(()=>{
    const gl=new OffscreenCanvas(4,4).getContext('webgl2');if(!gl)return 'no WebGL 2';
    const s=gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(s,${JSON.stringify(`#version 300 es\nprecision highp float;\nout vec4 o;\n${source}\nvoid main(){o=shade(gl_FragCoord.xy);}`)});
    gl.compileShader(s);return gl.getShaderInfoLog(s)||''})()`)
  assert.equal(log.replace(/\0/g, '').trim(), '')
})
