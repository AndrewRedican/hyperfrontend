/**
 * The one public door of the run-state, statistics and feedback APIs: it tells them apart by host, forwards each request to its service over the private network with the gateway's key, and consults the shield as the services do.
 *
 * @module service-gateway
 */

import { runService } from '@hyperfrontend/server'
import { service } from './service'

void runService(service)
