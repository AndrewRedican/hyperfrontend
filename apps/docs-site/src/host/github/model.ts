/** A workflow run as the GitHub API lists it. */
export interface GitHubRun {
  /** The run id */
  id: number
  /** The run number */
  run_number: number
  /** The attempt */
  run_attempt: number
  /** The workflow file, such as `.github/workflows/ci-main.yml` */
  path: string
  /** The commit */
  head_sha: string
  /** The branch */
  head_branch: string | null
  /** The event */
  event: string
  /** `queued`, `in_progress` or `completed` */
  status: string | null
  /** The conclusion once completed */
  conclusion: string | null
  /** The run's page */
  html_url: string
  /** When it was created */
  created_at: string
  /** When its latest attempt started, or null before it did */
  run_started_at: string | null
  /** When it was last updated */
  updated_at: string
  /** The title GitHub shows */
  display_title: string
  /** The check suite its jobs and the check runs its jobs create belong to */
  check_suite_id: number
  /** Who started the run */
  actor?: GitHubActor | null
  /** Who started this attempt */
  triggering_actor?: GitHubActor | null
  /** The open pull requests whose head the run is of; empty once a pull request is closed */
  pull_requests?: GitHubPullRef[]
}

/** An account as the GitHub API names it. */
export interface GitHubActor {
  /** The login, `github-actions[bot]` for a run a workflow started */
  login: string
}

/** A pull request as a run names it. */
export interface GitHubPullRef {
  /** The pull request number */
  number: number
}

/** A check run as the GitHub API lists it. */
export interface GitHubCheckRun {
  /** The id */
  id: number
  /** The name */
  name: string
  /** `queued`, `in_progress` or `completed` */
  status: string
  /** The conclusion once completed */
  conclusion: string | null
  /** When it started */
  started_at: string | null
  /** When it completed */
  completed_at: string | null
  /** Its page */
  html_url: string | null
  /** What it shows */
  output: CheckRunOutput
  /** The suite it belongs to */
  check_suite: CheckSuiteRef
  /** `<run id>/<attempt>` of the run that wrote it; empty or absent on a job's own check run and on one written before runs said */
  external_id?: string | null
}

/** The suite a check run belongs to, as far as the page reads it. */
export interface CheckSuiteRef {
  /** The suite id */
  id: number
}

/** What a check run shows. */
export interface CheckRunOutput {
  /** The title */
  title: string | null
  /** The Markdown summary */
  summary: string | null
  /** The text, machine-readable here */
  text: string | null
}

/** One page of a check suite's check runs. */
export interface CheckRunsPage {
  /** How many check runs the suite has, across every page */
  total_count: number
  /** The check runs */
  check_runs: GitHubCheckRun[]
}

/** One page of a run's jobs. */
export interface JobsPage {
  /** How many jobs the attempt has, across every page */
  total_count: number
  /** The jobs */
  jobs: GitHubJob[]
}

/** One page of a repository's workflow runs. */
export interface RunsPage {
  /** The runs */
  workflow_runs: GitHubRun[]
}

/** A job as the GitHub API lists it. */
export interface GitHubJob {
  /** The id */
  id: number
  /** The name */
  name: string
  /** `queued`, `in_progress` or `completed` */
  status: string
  /** The conclusion once completed */
  conclusion: string | null
  /** When it started */
  started_at: string | null
  /** When it completed */
  completed_at: string | null
  /** Its page */
  html_url: string | null
}
