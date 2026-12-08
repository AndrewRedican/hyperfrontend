import { ADDRESSES } from '@/lib/repository'
import { PLAN_CHECK_NAME } from './live'

/** The branch the main workflow records its runs and the graph on. */
export const RECORDS_BRANCH = 'ci-records'

/** `owner/name` of the repository. */
const REPOSITORY = ADDRESSES.repository.path

/** Where the records are read, without a token: raw files of the records branch. */
export const RECORDS_URL = `https://raw.githubusercontent.com/${REPOSITORY}/${RECORDS_BRANCH}`

/** The repository's REST API root. */
export const API_URL = `https://api.github.com/repos/${REPOSITORY}`

/** Where a reader's optional GitHub token is kept, in their own browser alone. */
export const TOKEN_STORAGE_KEY = 'hyperfrontend-github-token'

/** The shortest interval between two reads of a running pipeline, in milliseconds: the pace a token's budget allows. */
export const LIVE_POLL_MS = 60_000

/** The workflow whose runs the live view lists. */
export const CI_WORKFLOW_FILE = 'ci-main.yml'

/** The pull-request workflow, listed beside the main one. */
export const PR_WORKFLOW_FILE = 'ci-pr.yml'

/**
 * The address of a record.
 *
 * @param path - Its path on the records branch
 * @returns The address
 */
export function recordUrl(path: string): string {
  return `${RECORDS_URL}/${path}`
}

/**
 * The address of the plan check runs of a commit, of every run and attempt on it: the one request a run's plan costs.
 *
 * @param sha - The commit
 * @returns The address
 */
export function planChecksUrl(sha: string): string {
  return `${API_URL}/commits/${sha}/check-runs?check_name=${encodeURIComponent(PLAN_CHECK_NAME)}&filter=all&per_page=50`
}
