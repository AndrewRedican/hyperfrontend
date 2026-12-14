/* lint-disable workspace/lib-require-jsdoc-example */
import type { RunContext } from '@hyperfrontend/server'
import type { ForgeStores } from './runtime'
import { join } from 'node:path'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'

/** The largest document a consumer's stores must take, which the default SQLite stores are opened with. */
export const DOCUMENT_BYTES = 4194304

/** The largest job payload a consumer's stores must take, which the default SQLite stores are opened with. */
export const PAYLOAD_BYTES = 65536

/**
 * Opens the stores an instance runs on when its consumer brings none: SQLite in `forge.db` of the data directory, with the bounds Forge
 * asks of any stores. The instance, the restore and the owner's token command all open the same file the same way.
 *
 * @param directory - The data directory.
 * @param report - Where the stores report their own maintenance.
 * @returns The stores, whose `backup` copies the database.
 */
export function openDefaultStores(directory: string, report: RunContext['report']): ForgeStores {
  return openSqliteStores(
    { path: join(directory, 'forge.db'), maxDocumentBytes: DOCUMENT_BYTES, maxPayloadBytes: PAYLOAD_BYTES },
    { report }
  )
}

/**
 * Takes a report nobody reads. A command has no log: what fails in one is its own refusal, and what its stores or its Git children
 * would report beside that has no reader.
 *
 * @returns No value.
 */
export const unheard = (): undefined => undefined
