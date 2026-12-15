/**
 * The token target's file: hands the owner's token command the process's own arguments and streams, and the settings of the instance.
 *
 * @module service-forge/token
 */

import { issueOwnerToken } from '@hyperfrontend/forge/service'
import config from '../../service.config'
import { tokenCommand } from '../commands/token'

// why: a database opened beside a stopped instance is given new files of its own, which are for the user the service runs as alone
process.umask(0o077)
process.exitCode = await tokenCommand(process.argv.slice(2), process, { settings: config.immutable, issue: issueOwnerToken })
