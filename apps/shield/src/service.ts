import { join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
import config from '../service.config'
import { defineShield } from './shield'

/** The service as the runner runs it: the definition, given the settings it is built with, the process's clock and transport, and the SQLite stores in one file of the data directory. */
export const service = defineShield({
  settings: config.immutable,
  now: dateNow,
  openStores: (directory, report) => {
    const stores = openSqliteStores({ path: join(directory, 'shield.db') }, { report })
    return { metadata: stores.metadata, audit: stores.audit, keyValue: stores.keyValue, close: () => stores.close() }
  },
  fetchKin: (url, init) => fetch(url, init),
  fetchEdge: (url, init) => fetch(url, init),
})
