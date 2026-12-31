import { join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
import config from '../service.config'
import { defineFeedback } from './feedback'

/** The service as the runner runs it: the definition, given the settings it is built with, the process's clock, and its stores in one SQLite file of the data directory. */
export const service = defineFeedback({
  settings: config.immutable,
  now: dateNow,
  openStores: (directory) => {
    // why: a record is written once and a visitor is told it was received, so every commit is flushed rather than risk the last few to a power loss
    const stores = openSqliteStores({ path: join(directory, 'feedback.db'), synchronous: 'full' })
    return { metadata: stores.metadata, close: () => stores.close() }
  },
})
