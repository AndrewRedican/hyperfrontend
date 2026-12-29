/**
 * The flags of the pipeline's command line, as `parseArgs` takes them, and the fixed values its commands share; the header of
 * `bin/pipeline.ts` says which command reads which flag.
 *
 * @module bin/pipeline-options
 */

/** Every flag of every command. */
export const PIPELINE_OPTIONS = {
  base: { type: 'string' },
  'planned-base': { type: 'boolean', default: false },
  head: { type: 'string' },
  all: { type: 'boolean', default: false },
  'fallback-all': { type: 'boolean', default: false },
  main: { type: 'boolean', default: false },
  'catch-up': { type: 'boolean', default: false },
  'new-names': { type: 'boolean', default: false },
  inherit: { type: 'boolean', default: false },
  'inherit-from': { type: 'string' },
  'no-inherit': { type: 'boolean', default: false },
  out: { type: 'string' },
  summary: { type: 'boolean', default: false },
  'hand-off': { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
  plan: { type: 'string' },
  environment: { type: 'string' },
  parallel: { type: 'string' },
  heavy: { type: 'string' },
  local: { type: 'boolean', default: false },
  results: { type: 'string' },
  checks: { type: 'boolean', default: false },
  'wait-for': { type: 'string' },
  target: { type: 'string' },
  json: { type: 'boolean', default: false },
  explain: { type: 'boolean', default: false },
  projects: { type: 'boolean', default: false },
  require: { type: 'string' },
  expect: { type: 'string' },
  lookback: { type: 'string' },
  tags: { type: 'string' },
  tag: { type: 'string' },
  from: { type: 'string' },
  fail: { type: 'string', multiple: true },
  stop: { type: 'string', multiple: true },
  lose: { type: 'string', multiple: true },
  left: { type: 'string' },
  right: { type: 'string' },
  'dry-run': { type: 'boolean', default: false },
} as const

/** The usage line. */
export const USAGE =
  'expected plan, run, finalize, open, close, verdict, graph-state, portable, tag, release, dispatch-native, budget, cla, version-check, attach, affected, summary, rehearse, compare, gate, size-backfill or trust, with the flags the header of bin/pipeline.ts lists'

/** How long the Linux environment waits for each sibling environment before publishing: the sibling jobs' own time limit in `ci-main.yml`. */
export const SIBLING_TIMEOUT_MS = 150 * 60 * 1000

/** How long between two polls of the sibling job. */
export const SIBLING_INTERVAL_MS = 30 * 1000

/** The signals that stop a run: an interrupt, a termination, and the Ctrl-Break of a Windows console, which Node.js delivers as `SIGBREAK`. */
export const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const

/** The value of `HF_PIPELINE_INHERIT` that makes a local run prove everything the branch reaches again. */
export const INHERIT_OFF = '0'

/** Why the run's state has nowhere to be shown when the sink is there. */
export const NO_COMMIT = 'no commit'

/** How many of each project's newest version tags `release` looks at: only the newest few can be ones a run has tagged. */
export const DEFAULT_LOOKBACK = 3

/** Below this much memory only one heavy task runs at a time. */
export const HEAVY_MEMORY_BYTES = 12 * 1024 * 1024 * 1024
