import { join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
import config from '../service.config'
import { defineStatistics } from './statistics'

/** The service as the runner runs it: the definition, given the settings it is built with, the process's own transport and clock, and the SQLite stores in one file of the data directory. */
export const service = defineStatistics({
  settings: config.immutable,
  fetch: (url, init) => fetch(url, init),
  now: dateNow,
  openStores: (directory, report) => {
    const stores = openSqliteStores({ path: join(directory, 'statistics.db') }, { report })
    return { metadata: stores.metadata, limits: stores.keyValue, close: () => stores.close() }
  },
})
