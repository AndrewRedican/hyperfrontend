import { join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
import config from '../service.config'
import { defineRunState } from './run-state'

/** The most bytes one document of the store may weigh: half of what the kernel allows, which a leg's tasks at their largest fit. */
const MAX_DOCUMENT_BYTES = 8388608

/** The service as the runner runs it: the definition, given the settings it is built with, the process's own clock, and the SQLite stores in one file of the data directory. */
export const service = defineRunState({
  settings: config.immutable,
  now: dateNow,
  openStores: (directory, report) => {
    const stores = openSqliteStores({ path: join(directory, 'run-state.db'), maxDocumentBytes: MAX_DOCUMENT_BYTES }, { report })
    return { metadata: stores.metadata, audit: stores.audit, limits: stores.keyValue, close: () => stores.close() }
  },
})
