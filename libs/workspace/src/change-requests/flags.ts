/**
 * The four flags of `hf push` that are its own, read out of the arguments before anything runs;
 * the rest go to `git push`. A flag that takes a value takes it after `=`, and a body file is read
 * here, so neither a mistyped flag nor an unreadable file is found after the push steps committed.
 *
 * @module change-requests/flags
 */

import { readFileSync } from 'node:fs'
import { refusal } from '../runner/refusal'

/** What `hf push` was asked, beside the arguments of `git push`. */
export interface PushFlags {
  /** False under `--no-change-request`. */
  readonly open: boolean
  /** The branch the change is proposed to, from `--base`, or null for the remote's default branch. */
  readonly base: string | null
  /** The title, from `--title`, or null for one made of the commits. */
  readonly title: string | null
  /** The body, read from the file `--body-file` names, or null for one made of the commits. */
  readonly body: string | null
  /** The arguments passed to `git push`. */
  readonly rest: readonly string[]
}

/** The flag that opens nothing. */
const NO_CHANGE_REQUEST = '--no-change-request'

/** The flags that take a value after `=`. */
const VALUED = ['--base', '--title', '--body-file']

/**
 * Reads the text a body file holds: `-` is standard input.
 *
 * @param path - The path, relative to the directory `hf` runs in, or `-`
 * @returns The text
 * @throws {Error} A refusal when it cannot be read
 */
function bodyOf(path: string): string {
  try {
    return readFileSync(path === '-' ? 0 : path, 'utf8')
  } catch {
    throw refusal('--body-file names a file that cannot be read')
  }
}

/**
 * Reads the flags of `hf push` out of its arguments.
 *
 * @param argv - The arguments after `push`
 * @returns The flags, the body file read, and the arguments left for `git push`
 * @throws {Error} A refusal for a flag written without its `=`, or a body file that cannot be read
 *
 * @example A first push that names the base and the title
 * ```typescript
 * readPushFlags(['--base=main', '--title=Add a login page', '-u', 'origin', 'feature/login'])
 * // => { open: true, base: 'main', title: 'Add a login page', body: null, rest: ['-u', 'origin', 'feature/login'] }
 * ```
 */
export function readPushFlags(argv: readonly string[]): PushFlags {
  const values: Record<string, string> = {}
  const rest: string[] = []
  let open = true
  for (const arg of argv) {
    const flag = VALUED.find((name) => arg === name || arg.startsWith(`${name}=`))
    if (arg === NO_CHANGE_REQUEST) {
      open = false
    } else if (flag === undefined) {
      rest.push(arg)
    } else if (arg === flag) {
      throw refusal(`${flag} takes its value after =, as ${flag}=<value>`)
    } else {
      values[flag] = arg.slice(flag.length + 1)
    }
  }
  const file = values['--body-file']
  return {
    open,
    base: values['--base'] ?? null,
    title: values['--title'] ?? null,
    body: file === undefined ? null : bodyOf(file),
    rest,
  }
}
