/**
 * The flags of the pipeline's command line, as `parseArgs` takes them; the header of `bin/pipeline.ts` says which command reads which.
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
  'inherit-from': { type: 'string' },
  'no-inherit': { type: 'boolean', default: false },
  out: { type: 'string' },
  summary: { type: 'boolean', default: false },
  'github-output': { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
  plan: { type: 'string' },
  environment: { type: 'string' },
  parallel: { type: 'string' },
  heavy: { type: 'string' },
  local: { type: 'boolean', default: false },
  results: { type: 'string' },
  checks: { type: 'boolean', default: false },
  'wait-for': { type: 'string' },
  'head-sha': { type: 'string' },
  target: { type: 'string' },
  'run-id': { type: 'string' },
  'run-number': { type: 'string' },
  attempt: { type: 'string', default: '1' },
  sha: { type: 'string' },
  ref: { type: 'string' },
  event: { type: 'string' },
  url: { type: 'string' },
  actor: { type: 'string' },
  title: { type: 'string' },
  json: { type: 'boolean', default: false },
  explain: { type: 'boolean', default: false },
  projects: { type: 'boolean', default: false },
} as const
