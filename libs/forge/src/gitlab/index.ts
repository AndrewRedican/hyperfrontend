/**
 * GitLab as a host of the forge contracts: a project's merge requests and releases over the REST API, the variables its token is read from, the check of its webhooks, and the CI job a process runs in.
 *
 * @module @hyperfrontend/forge/gitlab
 */
export { gitlabChangeRequests } from './change-requests'
export { gitlabCiHost } from './ci-host'
export { gitlabEnvironment } from './environment'
export { readGitlabWebhook } from './event'
export { gitlabReleases } from './releases'
export { verifyGitlabWebhook } from './webhook'
