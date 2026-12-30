import { openBrowser } from '../../src/measure/browser.ts'

export const GPU_BROWSER = {
  // without a graphics card the headless shell draws WebGL in software, and from Chrome 159 only if told to
  addArgs: ['--enable-unsafe-swiftshader'],
  /** A visitor whose worker has not answered after 1.5 s keeps the background, for as long as the page is open. A test that waits for the drawing gives a busy computer a minute; the `stall` case of gpu-host.spec sets the real limit again. */
  initScript: `window.patience=6e4;{const wait=setTimeout;window.setTimeout=(f,ms,...a)=>wait(f,ms===1500?patience:ms,...a)}`,
}
export const openGpu = () => openBrowser(GPU_BROWSER)
