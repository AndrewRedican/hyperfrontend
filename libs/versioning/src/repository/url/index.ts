/**
 * Compare, commit, issue and file URL generation for building links to a repository's pages on supported platforms.
 *
 * @module @hyperfrontend/versioning/repository/url
 */
export type { FileTarget, LineRange, Revision } from '@hyperfrontend/forge/address'
export type { CreateCompareUrlOptions } from './compare'
export { createCommitUrl, createFileUrl, createIssueUrl } from './addresses'
export { createCompareUrl } from './compare'
