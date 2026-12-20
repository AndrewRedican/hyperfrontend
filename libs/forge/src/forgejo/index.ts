/**
 * Forgejo, Codeberg among its instances, as a host of the forge contracts: its pull requests over the REST API, its token's variables, and the check of its webhooks.
 *
 * @module @hyperfrontend/forge/forgejo
 */
export { forgejoChangeRequests } from './change-requests'
export { forgejoEnvironment } from './environment'
export { verifyForgejoWebhook } from './webhook'
