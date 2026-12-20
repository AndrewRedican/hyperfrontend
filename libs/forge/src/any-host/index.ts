/**
 * Every host the package has an adapter for, at once, for a consumer's composition root: verify a webhook from whichever host sent it, and tell which CI host a job runs on.
 *
 * @module @hyperfrontend/forge/any-host
 */
export { ciHostOf } from './ci-host-of'
export { verifyWebhook } from './webhook'
