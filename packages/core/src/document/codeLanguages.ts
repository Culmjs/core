/** The languages a code text can name in `language`, each with its other names. */
export const CODE_LANGUAGES = {
  js: ['ts', 'jsx', 'tsx', 'javascript', 'typescript'],
  json: [],
  html: ['xml', 'svg'],
  css: [],
  sh: ['bash', 'shell', 'zsh'],
  py: ['python'],
  go: [],
  rust: ['rs'],
  java: [],
  sql: [],
  yaml: ['yml'],
  diff: [],
} as const
export type CodeLanguage = keyof typeof CODE_LANGUAGES
/** What `styles.code` can colour, and the default sets do. */
export const CODE_PARTS = [
  'comment',
  'string',
  'keyword',
  'number',
  'name',
] as const
export type CodePart = (typeof CODE_PARTS)[number]
/** Every name `language` takes. */
export const CODE_NAMES: string[] = Object.entries(CODE_LANGUAGES).flatMap(
  ([k, more]) => [k, ...more],
)
/** The language a name means. */
export const codeLanguage = (name: unknown): CodeLanguage | undefined =>
  (Object.keys(CODE_LANGUAGES) as CodeLanguage[]).find(
    k => k === name || (CODE_LANGUAGES[k] as readonly unknown[]).includes(name),
  )
