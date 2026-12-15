/**
 * This repository's own Forge: its Git repositories, served, mirrored and backed up. The same file is the module its README render worker
 * is started on, so it asks which of the two it is before anything else.
 *
 * @module service-forge
 */

import { isReadmeWorker, serveReadmeWorker } from '@hyperfrontend/forge/service'
import { parseMarkdown } from '@hyperfrontend/linter/helpers'
import { runService } from '@hyperfrontend/server'
import { service } from './service'

if (isReadmeWorker()) serveReadmeWorker(parseMarkdown)
else {
  // why: the platform starts this file with nothing in front of it that could set the umask, and repositories, backups and the database are for the user the service runs as alone
  process.umask(0o077)
  void runService(service)
}
