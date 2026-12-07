/**
 * Holds the state of the pipeline's runs: written by the runs as they go, read by the pipeline, the docs site and the badges.
 *
 * @module service-run-state
 */

import { runService } from '@hyperfrontend/server'
import { service } from './service'

void runService(service)
