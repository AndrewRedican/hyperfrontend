/**
 * GitHub as a host of the forge contracts: a repository's pull requests over the REST API, the variables its token is read from, and the check of its webhooks.
 *
 * @module @hyperfrontend/forge/github
 */
export { githubChangeRequests } from './change-requests'
export { githubEnvironment } from './environment'
export { verifyGithubWebhook } from './webhook'
