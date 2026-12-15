/**
 * The `forge` command: runs an instance of Forge, issues an owner's token and restores a backup, each on a settings file.
 *
 * @module bin/forge
 */

import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { forgeCommand } from '../service/commands/command'

/**
 * Runs the command on this process's arguments. An instance it serves starts this same file as its README render worker, where the
 * call serves renders.
 *
 * @returns The exit code.
 *
 * @example What the installed command does
 * ```typescript
 * process.exitCode = await runForgeCommand()
 * ```
 */
export function runForgeCommand(): Promise<number> {
  return forgeCommand({ argv: process.argv.slice(2), module: createURL(import.meta.url) })
}
