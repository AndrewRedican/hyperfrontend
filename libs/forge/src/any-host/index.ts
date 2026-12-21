/**
 * Every host the package has an adapter for, at once, for a consumer's composition root: read a webhook from whichever host sent it, tell which CI host a job runs on, and reach its change requests.
 *
 * @module @hyperfrontend/forge/any-host
 */
export type { ChangeRequestsOfOptions } from './change-requests-of'
export { changeRequestsOf } from './change-requests-of'
export { ciHostOf } from './ci-host-of'
export { readWebhook, verifyWebhook, webhookTypeOf } from './webhook'
