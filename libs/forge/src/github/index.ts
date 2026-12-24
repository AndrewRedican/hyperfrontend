/**
 * GitHub as a host of the forge contracts: a repository's pull requests and releases over the REST API, the variables its token is read from, the check of its webhooks, and the CI job a process runs in.
 *
 * @module @hyperfrontend/forge/github
 */
export { githubChangeRequests } from './change-requests'
export { githubActionsHost } from './ci-host'
export { githubEnvironment } from './environment'
export { readGithubWebhook } from './event'
export { githubReleases } from './releases'
export { verifyGithubWebhook } from './webhook'
