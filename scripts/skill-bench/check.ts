// What a skill must be before a paid run looks at it. Reads the text only, so it is safe for a skill a stranger wrote.

/** A skill is loaded whole into the agent's context, so its length is a cost of every task that uses it. */
export const MAX_BYTES = 8_000

/** What is wrong with the text of `skills/<folder>/SKILL.md`. `commands` are those of `culm`, `scripts` those of a new site's package.json. */
export function skillProblems(
  folder: string,
  text: string,
  commands: readonly string[],
  scripts: readonly string[],
): string[] {
  const out: string[] = []
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1]
  if (front === undefined)
    return ['It does not start with a front matter between two lines of ---.']
  const key = (k: string) =>
    new RegExp(`^${k}:[ \\t]*(.+)$`, 'm').exec(front)?.[1]?.trim() ?? ''
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(folder) || folder.length > 64)
    out.push(
      `The folder "${folder}" is not a name of small letters, digits and single hyphens, 64 at most.`,
    )
  if (key('name') !== folder)
    out.push(`Its name is "${key('name')}", and its folder is "${folder}".`)
  const said = key('description').length
  if (!said || said > 1024)
    out.push(
      `Its description has ${said} characters on its line: write 1 to 1,024, as an agent picks a skill by it.`,
    )
  // any other key may run code or widen what the agent may do, as `hooks` and `allowed-tools` do
  for (const line of front.split('\n'))
    if (!/^(name|description): /.test(line))
      out.push(
        `Its front matter has the line "${line.slice(0, 60)}": only name and description, each on one line.`,
      )
  // Claude Code runs the command in !`…` and in a block that starts with ```! as it opens the skill
  if (/!`|(`{3,}|~{3,})\s*!/.test(text))
    out.push('It has a command that runs as the skill is opened (!`…`).')
  const bytes = Buffer.byteLength(text)
  if (bytes > MAX_BYTES)
    out.push(`It has ${bytes} bytes, and the most is ${MAX_BYTES}.`)
  const code = [...text.matchAll(/`+([^`]+)`+/g)].map(m => m[1]!).join('\n')
  for (const [, word] of code.matchAll(/(?<![\w./@-])culm +([a-z][\w-]*)/g))
    if (!commands.includes(word!))
      out.push(`It names "culm ${word}", which is no command of culm.`)
  for (const [, word] of code.matchAll(/\bnpm run +([\w:-]+)/g))
    if (!scripts.includes(word!))
      out.push(`It names "npm run ${word}", which a new site does not have.`)
  return [...new Set(out)]
}
