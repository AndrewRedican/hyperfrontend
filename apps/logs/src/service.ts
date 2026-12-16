import { join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { openSqliteLineStore } from '@hyperfrontend/server/store/sqlite'
import config from '../service.config'
import { defineLogs } from './logs'

/** The service as the runner runs it: the definition, given the settings it is built with, the process's clock, and the lines in one SQLite file of the data directory. */
export const service = defineLogs({
  settings: config.immutable,
  now: dateNow,
  openStores: (directory) => {
    const lines = openSqliteLineStore({ path: join(directory, 'logs.db') })
    return { lines, close: () => lines.close() }
  },
})
