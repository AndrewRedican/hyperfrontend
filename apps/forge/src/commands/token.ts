import type { ForgeOwner, ForgeSettings, issueOwnerToken, OwnerTokenScope } from '@hyperfrontend/forge/service'
import type { CommandOutput } from './arguments'
import { isAbsolute } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { readArguments, runCommand } from './arguments'

/** What the token command is made of. */
export interface TokenCommandDeps {
  /** The settings the instance runs with. */
  readonly settings: ForgeSettings
  /** Writes a token of an owner into an instance's stores. */
  readonly issue: typeof issueOwnerToken
}

/**
 * Reads which owner the token is of.
 *
 * @param issuer - The issuer given, if any.
 * @param subject - The subject given, if any.
 * @returns The owner named, or nothing for the first one the settings list.
 */
function ownerNamed(issuer: string | undefined, subject: string | undefined): Partial<Record<'owner', ForgeOwner>> {
  if (issuer === undefined && subject === undefined) return {}
  if (issuer === undefined || subject === undefined) throw createError('--issuer and --subject name an owner together')
  return { owner: { issuer, subject } }
}

/**
 * Runs the owner's token command: writes a token of an owner straight into an instance's stores, beside the instance if it runs, and
 * prints the token and nothing else. It is stored nowhere, so it is read from here or not at all.
 *
 * It takes `--data`, the instance's data directory, an absolute path, `--scopes`, one or more of `git:read`, `git:write` and `admin`
 * between commas, `--days`, how long it lives, and `--name`, what the owner's token list shows; `--issuer` and `--subject` name an owner
 * other than the first the settings list.
 *
 * @param argv - The arguments after the command's file.
 * @param output - Where it writes; the process is one.
 * @param deps - The settings and the function that writes the token.
 * @returns The exit code: 0 for a token made, 1 for a refusal, which is printed alone.
 *
 * @example A day's token for the owner's API
 * ```typescript
 * const deps = { settings: config.immutable, issue: issueOwnerToken }
 * process.exitCode = await tokenCommand(['--data=/data', '--scopes=admin', '--days=1', '--name=recovery'], process, deps)
 * ```
 */
export function tokenCommand(argv: readonly string[], output: CommandOutput, deps: TokenCommandDeps): Promise<number> {
  return runCommand(output, async () => {
    const { data, scopes, days, name, issuer, subject } = readArguments(argv, ['data', 'scopes', 'days', 'name'], ['issuer', 'subject'])
    if (!isAbsolute(data)) throw createError('--data must be an absolute path')
    return deps.issue({
      dataDir: data,
      settings: deps.settings,
      // why: the library refuses any scope that is none of its three, and any number of days out of range, each with its own sentence
      scopes: scopes.split(',') as OwnerTokenScope[],
      days: Number(days),
      name,
      ...ownerNamed(issuer, subject),
    })
  })
}
