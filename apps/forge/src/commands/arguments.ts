import { parseArgs } from 'node:util'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** Where a command writes: what it was asked for on one stream, and why it refused on the other. The process is one. */
export interface CommandOutput {
  /** Takes the result alone, so that it can be read by a program. */
  readonly stdout: CommandStream
  /** Takes the one refusal. */
  readonly stderr: CommandStream
}

/** A stream a command writes text to. */
export interface CommandStream {
  /** Writes text as it is given. */
  write(text: string): unknown
}

/** The arguments of a command by name: text for each one it needs, and for each other one given. */
export type CommandArguments<Needed extends string, Other extends string> = Readonly<
  Record<Needed, string> & Partial<Record<Other, string>>
>

/**
 * Reads the arguments of a command, each `--name=value` or `--name value`.
 *
 * @param argv - The arguments after the command's file.
 * @param needed - The names the command cannot run without.
 * @param others - The names it also takes.
 * @returns The value of each name given: text that is not empty for each one needed.
 * @throws {Error} When an argument is none of the names or has no value, or one that is needed is absent or empty.
 *
 * @example The arguments of a restore
 * ```typescript
 * readArguments(['--from=/backups', '--to', '/data'], ['from', 'to'], ['set'])
 * // => { from: '/backups', to: '/data' }
 * ```
 */
export function readArguments<Needed extends string, Other extends string>(
  argv: readonly string[],
  needed: readonly Needed[],
  others: readonly Other[]
): CommandArguments<Needed, Other> {
  const { values } = parseArgs({
    args: [...argv],
    options: fromEntries([...needed, ...others].map((name) => [name, { type: 'string' as const }])),
  })
  const missing = needed.filter((name) => values[name] === undefined || values[name] === '')
  if (missing.length > 0) throw createError(`${missing.map((name) => `--${name}`).join(', ')} must be given`)
  return values as CommandArguments<Needed, Other>
}

/**
 * Runs a command: prints what it answers and gives the exit code 0, or prints the one refusal and gives 1.
 *
 * @param output - Where it writes.
 * @param run - The command, which answers the text to print or throws its refusal.
 * @returns The exit code.
 *
 * @example A command that refuses
 * ```typescript
 * await runCommand(process, () => promiseReject(createError('the target holds files')))
 * // => 1, with `the target holds files` on standard error
 * ```
 */
export async function runCommand(output: CommandOutput, run: () => Promise<string>): Promise<number> {
  try {
    output.stdout.write(`${await run()}\n`)
    return 0
  } catch (error) {
    output.stderr.write(`${(error as Error).message}\n`)
    return 1
  }
}
