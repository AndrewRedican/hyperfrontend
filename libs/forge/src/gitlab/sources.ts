import type { CiRun } from '../ci-host'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What each pipeline source is to a pipeline, as a job's `CI_PIPELINE_SOURCE` and a pipeline event's `source` name it. Every other source is `other`. */
export const SOURCES: Readonly<Record<string, CiRun['trigger']>> = /*#__PURE__*/ freeze({
  push: 'push',
  merge_request_event: 'change',
  web: 'manual',
  schedule: 'schedule',
})
