/**
 * Every host the package has an adapter for, at once, for a composition root: read a webhook from whichever host sent it, tell which CI host a job runs on, and reach its change requests and releases.
 *
 * @module @hyperfrontend/forge/any-host
 */
export type { ChangeRequestsOfOptions } from './change-requests-of'
export type { ReleasesOfOptions } from './releases-of'
export { changeRequestsOf } from './change-requests-of'
export { ciHostOf } from './ci-host-of'
export { releasesOf } from './releases-of'
export { readWebhook, verifyWebhook, webhookTypeOf } from './webhook'
