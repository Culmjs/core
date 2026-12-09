/**
 * The scheme restore: a page with a scheme button puts the visitor's last choice on `.s-site` before it paints. It ships as
 * `(hostScheme)(document)` minified by `npm run gen:scripts`, as a small inline script right after `.s-site` (its hash is in the page's policy),
 * not as the tools file, which loads deferred. It reads `localStorage['culm-scheme']`, which the tools script writes on a click, and applies it
 * when it is `light`, `dark` or `auto`: `s-scheme-<which>` on `.s-site`, and `color-scheme` on the root. Any other value, and storage that is
 * blocked, leave the page as compiled.
 */
export function hostScheme(d: Document): void {
  try {
    const v = localStorage.getItem('culm-scheme'),
      s = d.querySelector('.s-site')
    if (s && (v == 'light' || v == 'dark' || v == 'auto')) {
      s.className = s.className.replace(/s-scheme-\w+/, 's-scheme-' + v)
      d.documentElement.style.colorScheme = v == 'auto' ? 'light dark' : v
    }
  } catch {
    /* storage blocked */
  }
}
