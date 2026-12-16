/**
 * The restore target's file: hands the restore command the process's own arguments and streams.
 *
 * @module service-forge/restore
 */

import { directoryBackupStore, restoreForge } from '@hyperfrontend/forge/service'
import { restoreCommand } from '../commands/restore'

// why: what is restored is for the user the service runs as alone, as it is in the directory it was backed up from
process.umask(0o077)
process.exitCode = await restoreCommand(process.argv.slice(2), process, { openStore: directoryBackupStore, restore: restoreForge })
