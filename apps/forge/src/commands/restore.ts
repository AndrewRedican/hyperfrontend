import type { directoryBackupStore, restoreForge, RestoreSummary } from '@hyperfrontend/forge/service'
import type { CommandOutput } from './arguments'
import { isAbsolute } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { readArguments, runCommand } from './arguments'

/** What the restore command is made of. */
export interface RestoreCommandDeps {
  /** Opens the directory the backups are in. */
  readonly openStore: typeof directoryBackupStore
  /** Restores a set. */
  readonly restore: typeof restoreForge
}

/**
 * Writes what was restored.
 *
 * @param summary - The library's summary.
 * @param target - The data directory it was restored into.
 * @returns The set, each repository with the number of its refs, and whether the database came with them, a line each.
 */
function summaryText(summary: RestoreSummary, target: string): string {
  return [
    `restored the set ${summary.set} into ${target}`,
    ...summary.repositories.map(({ path, refs }) => `  ${path}: ${refs} refs, as the set recorded them`),
    `the database: ${summary.database}`,
  ].join('\n')
}

/**
 * Runs the restore command: writes a backup set into a new data directory and prints what it restored.
 *
 * It takes `--from`, the directory that holds the backup store's keys, `--to`, the data directory to create, and `--set`, the set's id, the
 * newest complete set when absent. Both directories are absolute, since the runner starts a command from the workspace root and not from
 * where it was typed.
 *
 * @param argv - The arguments after the command's file.
 * @param output - Where it writes; the process is one.
 * @param deps - The store and the restore.
 * @returns The exit code: 0 for a restore that ran, 1 for a refusal, which is printed alone.
 *
 * @example Restoring the newest set
 * ```typescript
 * const deps = { openStore: directoryBackupStore, restore: restoreForge }
 * process.exitCode = await restoreCommand(['--from=/mnt/backups', '--to=/data/restored'], process, deps)
 * ```
 */
export function restoreCommand(argv: readonly string[], output: CommandOutput, deps: RestoreCommandDeps): Promise<number> {
  return runCommand(output, async () => {
    const { from, to, set } = readArguments(argv, ['from', 'to'], ['set'])
    if (!isAbsolute(from) || !isAbsolute(to)) throw createError('--from and --to must be absolute paths')
    return summaryText(await deps.restore({ store: deps.openStore(from), set: set ?? 'latest', target: to }), to)
  })
}
