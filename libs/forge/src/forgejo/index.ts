/**
 * Forgejo, Codeberg included, as a host of the forge contracts: its pull requests and releases over the REST API, its token's variables, the check of its webhooks, and the CI job a process runs in.
 *
 * @module @hyperfrontend/forge/forgejo
 */
export { forgejoChangeRequests } from './change-requests'
export { forgejoActionsHost } from './ci-host'
export { forgejoEnvironment } from './environment'
export { readForgejoWebhook } from './event'
export { forgejoReleases } from './releases'
export { verifyForgejoWebhook } from './webhook'
