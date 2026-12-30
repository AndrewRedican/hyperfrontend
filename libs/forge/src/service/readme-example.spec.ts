import type { ForgeOptions } from './runtime'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from '@hyperfrontend/testing'
import { settingsProblems } from './settings-problems'

const README = readFileSync(join(import.meta.dirname, 'README.md'), 'utf8')

/**
 * Reads the first fenced block of a language in a piece of the README.
 *
 * @param text - The README, or the part of it from a block on.
 * @param opening - What the block's opening fence matches.
 * @returns The block's text.
 */
function firstBlock(text: string, opening: RegExp): string {
  return (text.split(opening)[1] as string).split('```')[0] as string
}

/** The README's first TypeScript block opens with this fence: the main. */
const MAIN_FENCE = /```typescript\r?\n/

/**
 * Runs the README's main, its imports replaced by stand-ins, and answers what it would start an instance with.
 *
 * @returns The options it hands to `runForge`.
 */
function exampleOptions(): ForgeOptions {
  const main = firstBlock(README, MAIN_FENCE)
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('import '))
    .join('\n')
    .replaceAll('import.meta.url', "'file:///forge.mjs'")
  const given: ForgeOptions[] = []
  runInNewContext(main, { URL, isReadmeWorker: () => false, runForge: (options: ForgeOptions) => given.push(options) })
  return given[0] as ForgeOptions
}

describe("the README's main", () => {
  it('has settings without a problem', () => {
    expect(settingsProblems(exampleOptions().settings)).toEqual([])
  })

  it('is given every variable its settings name by the commands below it', () => {
    const { signIn, hookSecrets } = exampleOptions().settings
    const named = [...signIn, ...hookSecrets].map(({ variable }) => variable)
    const commands = firstBlock(README.slice(README.search(MAIN_FENCE)), /```bash\r?\n/)
    expect(named.filter((name) => !commands.includes(` ${name}=`))).toStrictEqual([])
  })
})
