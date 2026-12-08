import { join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
import config from '../service.config'
import { directoryReportBlobs } from './state/blobs'
import { defineStatistics } from './statistics'

/** The service as the runner runs it: the definition, given the settings it is built with, the process's own transport and clock, the SQLite stores in one file of the data directory and the reports' blobs in a directory beside it. */
export const service = defineStatistics({
  settings: config.immutable,
  fetch: (url, init) => fetch(url, init),
  now: dateNow,
  openStores: (directory, report) => {
    const stores = openSqliteStores({ path: join(directory, 'statistics.db') }, { report })
    return {
      metadata: stores.metadata,
      limits: stores.keyValue,
      audit: stores.audit,
      blobs: directoryReportBlobs(join(directory, 'blobs')),
      close: () => stores.close(),
    }
  },
})
