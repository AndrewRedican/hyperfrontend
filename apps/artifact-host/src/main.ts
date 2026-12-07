/**
 * Holds released packages by the digest of their manifests: published by CI, read by anyone a release is visible to, selected by range.
 *
 * @module service-artifact-host
 */

import { runService } from '@hyperfrontend/server'
import { service } from './service'

void runService(service)
