import type { ScheduleOptions } from '@hyperfrontend/server'
import type { ForgeValues, HeldSecret } from '../environment'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import type { BackupOutcome, Backups } from './run'
import type { BackupStore } from './store'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createBackups } from './run'
import { s3BackupStore } from './s3'
import { directoryBackupStore } from './store'

/** Which store an instance backs up to: the consumer's own, a directory or S3-compatible object storage of the environment's, or none. */
export type BackupTarget = 'own' | 'directory' | 's3' | null

/** The backups of an instance as its parts use them, whether it has a store or not. */
export interface OpenedBackups {
  /** Which store the sets go to, or `null` for none. */
  readonly target: BackupTarget
  /** The store, or `null` for none. */
  readonly store: BackupStore | null
  /** The backups, or `null` without a store. */
  readonly backups: Backups | null
  /** The backup schedule, for the list of schedules that contact another host: one, or none without a store. */
  readonly schedules: readonly ScheduleOptions[]
  /** How the last turn of this process ended, or `null`. */
  last(): BackupOutcome | null
}

/**
 * Builds the S3 store the environment describes. Boot has checked that the group is whole, so an endpoint means the region, the bucket
 * and both keys are there too.
 *
 * @param values - The environment's backup values, its S3 endpoint set.
 * @param call - The HTTP function of the instance's own outbound calls, or `undefined` for the global one.
 * @returns The store.
 */
function environmentS3Store(values: ForgeValues['backup'], call: typeof fetch | undefined): BackupStore {
  return s3BackupStore({
    endpoint: values.FORGE_BACKUP_S3_ENDPOINT as string,
    region: values.FORGE_BACKUP_S3_REGION as string,
    bucket: values.FORGE_BACKUP_S3_BUCKET as string,
    prefix: values.FORGE_BACKUP_S3_PREFIX ?? '',
    accessKeyId: values.FORGE_BACKUP_S3_ACCESS_KEY_ID as string,
    secretAccessKey: (values.FORGE_BACKUP_S3_SECRET_ACCESS_KEY as HeldSecret).reveal(),
    conditionalPut: values.FORGE_BACKUP_S3_CONDITIONAL_PUT === 'on',
    addressing: values.FORGE_BACKUP_S3_ADDRESSING ?? 'path',
    fetch: call,
  })
}

/**
 * Opens the backups of an instance. The store is the consumer's own when the options give one, which wins over the environment's and is
 * reported `backup-store-option` once when both are set; else a directory when `FORGE_BACKUP_DIR` names one; else S3-compatible object
 * storage when the `FORGE_BACKUP_S3_` variables describe one, reached through the options' `fetch`; else none, reported `backup-off`
 * once. With `FORGE_OUTBOUND` `off`, the setting of a drill or of a restored copy, no store is opened at all, so the instance neither
 * writes a set nor reads the sets its original wrote.
 *
 * @param runtime - The running instance: its options and its environment's values.
 * @param registry - The registry whose repositories are backed up.
 * @returns The store and the backups over it, or neither.
 * @throws {TypeError} `Invalid s3BackupStore options:` when the environment describes an S3 store that cannot be reached as described.
 *
 * @example The backups beside the other parts of an instance
 * ```typescript
 * const opened = openBackups(runtime, registry)
 * const routes = apiRoutes(runtime, identity, limits, backupHandlers(opened))
 * const running = opened.schedules.map((schedule) => startSchedule(schedule, { report, signal, now }))
 * ```
 */
export function openBackups(runtime: ForgeRuntime, registry: Registry): OpenedBackups {
  const report = (code: string): void => runtime.report({ type: 'failure', code, name: 'Error', method: null, route: null, path: null })
  const own = runtime.options.backupStore
  const { backup } = runtime.values
  const named: BackupTarget = backup.FORGE_BACKUP_DIR !== null ? 'directory' : backup.FORGE_BACKUP_S3_ENDPOINT !== null ? 's3' : null
  if (own !== undefined && named !== null) report('backup-store-option')
  if (own === undefined && named === null) report('backup-off')
  const target: BackupTarget = runtime.values.outbound.FORGE_OUTBOUND === 'off' ? null : own !== undefined ? 'own' : named
  const store =
    target === null
      ? null
      : target === 'own'
        ? (own as BackupStore)
        : target === 'directory'
          ? directoryBackupStore(backup.FORGE_BACKUP_DIR as string)
          : environmentS3Store(backup, runtime.options.fetch)
  const backups = store === null ? null : createBackups(runtime, registry, store)
  return freeze({
    target,
    store,
    backups,
    schedules: backups === null ? [] : [backups.schedule],
    last: () => (backups === null ? null : backups.last()),
  })
}
