/**
 * GitLab as a host of the forge contracts: a project's merge requests over the REST API, the variables its token is read from, and the check of its webhooks.
 *
 * @module @hyperfrontend/forge/gitlab
 */
export { gitlabChangeRequests } from './change-requests'
export { gitlabEnvironment } from './environment'
export { verifyGitlabWebhook } from './webhook'
