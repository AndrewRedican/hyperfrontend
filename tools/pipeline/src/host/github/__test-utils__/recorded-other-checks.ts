/**
 * What the host answered on 2026-12-22 about the head commit of pull request 238 (commit bc9ad1b1e), whose pipeline run had
 * succeeded while a code-scanning check and another workflow on the same commit had failed: the workflow runs on the commit, its
 * check suites, the check runs of the two suites of other apps that held any, and its combined status. Each answer is as the
 * host served it but for the members nothing reads, and for the repository, written `o/r`.
 *
 * @module host/github/__test-utils__/recorded-other-checks
 */

/** The commit. */
export const RECORDED_COMMIT = 'bc9ad1b1e9be95319c76c8158fe5a6b96d6c200d'

/** The pipeline's own run on the commit. */
export const RECORDED_OWN_RUN = '50927119183'

/** The suite of the app that comments on a preview deployment. */
export const RECORDED_PREVIEW_SUITE = 137594084223

/** The suite of the app that reports code scanning. */
export const RECORDED_SCANNING_SUITE = 137596238939

/** The answer of `GET /repos/{repository}/actions/runs?head_sha={commit}`. */
export const RECORDED_RUNS = {
  total_count: 4,
  workflow_runs: [
    {
      id: 50927961203,
      name: 'contributor suggest',
      head_sha: RECORDED_COMMIT,
      path: '.github/workflows/contributor-suggest.yml',
      event: 'pull_request_review',
      status: 'completed',
      conclusion: 'skipped',
      check_suite_id: 137596297846,
      html_url: 'https://github.com/o/r/actions/runs/50927961203',
      created_at: '2026-12-21T23:43:42Z',
      run_attempt: 1,
    },
    {
      id: 50927119076,
      name: 'security',
      head_sha: RECORDED_COMMIT,
      path: '.github/workflows/security-scan.yml',
      event: 'pull_request',
      status: 'completed',
      conclusion: 'success',
      check_suite_id: 137594097260,
      html_url: 'https://github.com/o/r/actions/runs/50927119076',
      created_at: '2026-12-21T23:38:42Z',
      run_attempt: 1,
    },
    {
      id: 50927119000,
      name: 'cla',
      head_sha: RECORDED_COMMIT,
      path: '.github/workflows/cla.yml',
      event: 'pull_request_target',
      status: 'completed',
      conclusion: 'startup_failure',
      check_suite_id: 137594097011,
      html_url: 'https://github.com/o/r/actions/runs/50927119000',
      created_at: '2026-12-21T23:38:42Z',
      run_attempt: 1,
    },
    {
      id: 50927119183,
      name: 'pr',
      head_sha: RECORDED_COMMIT,
      path: '.github/workflows/ci-pr.yml',
      event: 'pull_request',
      status: 'completed',
      conclusion: 'success',
      check_suite_id: 137594097489,
      html_url: 'https://github.com/o/r/actions/runs/50927119183',
      created_at: '2026-12-21T23:38:42Z',
      run_attempt: 1,
    },
  ],
} as const

/** The answer of `GET /repos/{repository}/commits/{commit}/check-suites`. */
export const RECORDED_SUITES = {
  total_count: 8,
  check_suites: [
    {
      id: 137594083585,
      head_sha: RECORDED_COMMIT,
      status: 'queued',
      conclusion: null,
      latest_check_runs_count: 0,
      app: { id: 67, slug: 'travis-ci', name: 'Travis CI' },
    },
    {
      id: RECORDED_PREVIEW_SUITE,
      head_sha: RECORDED_COMMIT,
      status: 'completed',
      conclusion: 'success',
      latest_check_runs_count: 1,
      app: { id: 8329, slug: 'vercel', name: 'Vercel' },
    },
    {
      id: 137594084832,
      head_sha: RECORDED_COMMIT,
      status: 'queued',
      conclusion: null,
      latest_check_runs_count: 0,
      app: { id: 80458, slug: 'nx-cloud', name: 'Nx Cloud' },
    },
    {
      id: 137594097011,
      head_sha: RECORDED_COMMIT,
      status: 'completed',
      conclusion: 'startup_failure',
      latest_check_runs_count: 143,
      app: { id: 15368, slug: 'github-actions', name: 'GitHub Actions' },
    },
    {
      id: 137594097260,
      head_sha: RECORDED_COMMIT,
      status: 'completed',
      conclusion: 'success',
      latest_check_runs_count: 2,
      app: { id: 15368, slug: 'github-actions', name: 'GitHub Actions' },
    },
    {
      id: 137594097489,
      head_sha: RECORDED_COMMIT,
      status: 'completed',
      conclusion: 'success',
      latest_check_runs_count: 7,
      app: { id: 15368, slug: 'github-actions', name: 'GitHub Actions' },
    },
    {
      id: RECORDED_SCANNING_SUITE,
      head_sha: RECORDED_COMMIT,
      status: 'completed',
      conclusion: 'failure',
      latest_check_runs_count: 1,
      app: { id: 57789, slug: 'github-advanced-security', name: 'GitHub Advanced Security' },
    },
    {
      id: 137596297846,
      head_sha: RECORDED_COMMIT,
      status: 'completed',
      conclusion: 'skipped',
      latest_check_runs_count: 1,
      app: { id: 15368, slug: 'github-actions', name: 'GitHub Actions' },
    },
  ],
} as const

/** The answer of `GET /repos/{repository}/check-suites/{suite}/check-runs` for the suite of the preview comments. */
export const RECORDED_PREVIEW_CHECK_RUNS = {
  total_count: 1,
  check_runs: [
    {
      id: 157211893671,
      name: 'Vercel Preview Comments',
      head_sha: RECORDED_COMMIT,
      external_id: '',
      html_url: 'https://github.com/o/r/runs/157211893671',
      details_url: 'https://vercel.com/github',
      status: 'completed',
      conclusion: 'success',
      started_at: '2026-12-21T23:42:11Z',
      completed_at: '2026-12-21T23:42:11Z',
      check_suite: { id: RECORDED_PREVIEW_SUITE },
      app: { id: 8329, slug: 'vercel', name: 'Vercel' },
    },
  ],
} as const

/** The answer of `GET /repos/{repository}/check-suites/{suite}/check-runs` for the suite of code scanning. */
export const RECORDED_SCANNING_CHECK_RUNS = {
  total_count: 1,
  check_runs: [
    {
      id: 157212685730,
      name: 'CodeQL',
      head_sha: RECORDED_COMMIT,
      external_id: '',
      html_url: 'https://github.com/o/r/runs/157212685730',
      details_url: 'https://github.com/o/r/runs/157212685730',
      status: 'completed',
      conclusion: 'failure',
      started_at: '2026-12-21T23:43:34Z',
      completed_at: '2026-12-21T23:43:39Z',
      check_suite: { id: RECORDED_SCANNING_SUITE },
      app: { id: 57789, slug: 'github-advanced-security', name: 'GitHub Advanced Security' },
    },
  ],
} as const

/** The answer of `GET /repos/{repository}/commits/{commit}/status`. */
export const RECORDED_STATUS = {
  state: 'success',
  statuses: [
    {
      id: 62226570251,
      state: 'success',
      description: 'Deployment has completed',
      target_url: 'https://vercel.com/hyperfrontend/docs-site/9SUXaXERDoAT1Qxt49cUj757mUni',
      context: 'Vercel',
      created_at: '2026-12-21T23:42:10Z',
      updated_at: '2026-12-21T23:42:10Z',
    },
  ],
  sha: RECORDED_COMMIT,
  total_count: 1,
} as const
