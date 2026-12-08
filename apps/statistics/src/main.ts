/**
 * Serves the npm download history and the badges of the published packages, collected from npm and the repository's host on schedules.
 *
 * @module service-statistics
 */

import { runService } from '@hyperfrontend/server'
import { service } from './service'

void runService(service)
