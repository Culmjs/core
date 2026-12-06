import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

export const LAYERS = [
  'scripts',
  'document',
  'style',
  'layout',
  'registry',
  'validate',
  'data',
  'compile',
  'ops',
  'measure',
]

type File = { path: string; source: string }

/** Every file under `root`, whatever its extension, with its path relative to `root`. */
export function readFiles(root: string): File[] {
  return (readdirSync(root, { recursive: true }) as string[])
    .filter(f => statSync(`${root}/${f}`).isFile())
    .map(f => ({
      path: f.replaceAll('\\', '/'),
      source: readFileSync(`${root}/${f}`, 'utf8'),
    }))
}

/** `path` is relative to packages/core/src. */
export function layerViolations(files: File[]): string[] {
  const out: string[] = []
  for (const { path, source } of files) {
    const norm = path.replaceAll('\\', '/')
    if (norm === 'index.ts') continue
    const own = LAYERS.indexOf(norm.split('/')[0])
    if (own < 0) {
      out.push(`${norm} is not in a known layer`)
      continue
    }
    const checkSpec = (spec: string) => {
      if (!spec.startsWith('.')) return
      const layer = posix.join(posix.dirname(norm), spec).split('/')[0]
      const target = LAYERS.indexOf(layer)
      if (target < 0 || target > own)
        out.push(`${norm} imports ${layer} (${spec})`)
    }
    const kind =
      norm.endsWith('.tsx') || norm.endsWith('.jsx')
        ? ts.ScriptKind.TSX
        : ts.ScriptKind.TS
    const sf = ts.createSourceFile(
      norm,
      source,
      ts.ScriptTarget.Latest,
      false,
      kind,
    )
    for (const ref of sf.referencedFiles) checkSpec(ref.fileName)
    const visit = (n: ts.Node) => {
      if (
        (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) &&
        n.moduleSpecifier &&
        ts.isStringLiteral(n.moduleSpecifier)
      ) {
        checkSpec(n.moduleSpecifier.text)
      } else if (
        ts.isImportEqualsDeclaration(n) &&
        ts.isExternalModuleReference(n.moduleReference) &&
        ts.isStringLiteral(n.moduleReference.expression)
      ) {
        checkSpec(n.moduleReference.expression.text)
      } else if (
        ts.isCallExpression(n) &&
        n.expression.kind === ts.SyntaxKind.ImportKeyword &&
        n.arguments.length > 0 &&
        (ts.isStringLiteral(n.arguments[0]) ||
          ts.isNoSubstitutionTemplateLiteral(n.arguments[0]))
      ) {
        checkSpec(n.arguments[0].text)
      } else if (
        ts.isImportTypeNode(n) &&
        ts.isLiteralTypeNode(n.argument) &&
        (ts.isStringLiteral(n.argument.literal) ||
          ts.isNoSubstitutionTemplateLiteral(n.argument.literal))
      ) {
        checkSpec(n.argument.literal.text)
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
  }
  return out
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = 'packages/core/src'
  if (!existsSync(root)) {
    console.error(
      'packages/core/src not found: run check:layers from the repository root.',
    )
    process.exit(1)
  }
  const files = readFiles(root)
  const lines = layerViolations(files)
  for (const l of lines) console.log(l)
  process.exit(lines.length ? 1 : 0)
}
