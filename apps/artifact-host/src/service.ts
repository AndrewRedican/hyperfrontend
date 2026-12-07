import { join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { directoryBlobStore } from '@hyperfrontend/server/store'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
import config from '../service.config'
import { defineArtifactHost } from './artifact-host'

// note: The largest blob: the unpacked bound of an upload, which no file of it can pass.
const MAX_BLOB_BYTES = 67108864

/** The service as the runner runs it: the definition, given the settings it is built with, the process's own clock, the SQLite stores in one file of the data directory and the blobs in a directory beside it. */
export const service = defineArtifactHost({
  settings: config.immutable,
  now: dateNow,
  openStores: (directory, report) => {
    const stores = openSqliteStores({ path: join(directory, 'artifact-host.db') }, { report })
    return {
      metadata: stores.metadata,
      audit: stores.audit,
      keyValue: stores.keyValue,
      blobs: directoryBlobStore({ root: join(directory, 'blobs'), maxBytes: MAX_BLOB_BYTES }),
      close: () => stores.close(),
    }
  },
})
