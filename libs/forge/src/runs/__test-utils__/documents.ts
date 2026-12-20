/* lint-disable workspace/lib-require-jsdoc-example */
import type {
  AttemptEnd,
  EndedLegReport,
  EndedTaskReport,
  GraphDocument,
  Origin,
  QueuedRuns,
  RunHeader,
  RunPlan,
  RunTask,
  TaskReports,
} from '../model'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** A commit id of 40 characters. */
export const COMMIT = '4f2a9c1e5b7d3a6f8c0e1d2b3a4f5c6d7e8f9a0b'

/** A tree id of 64 characters. */
export const TREE = 'a3f1c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c2e4b6d8f0a1c3e5b7d9f2a4'

/** The clock every sample's times are near. */
export const NOW = 1765000000000

/** What the run pages of the sample repository begin with. */
export const RUN_PAGES = 'https://ci.example.com/acme/app/runs/'

/** A header of a change run that holds. */
export const HEADER: RunHeader = {
  schema: 1,
  commit: COMMIT,
  ref: null,
  trigger: 'change',
  change: { id: '218', title: 'Pack the tarball outside the build' },
  merges: null,
  actor: 'octocat',
  title: 'fix(app): pack the tarball outside the build',
  url: `${RUN_PAGES}8127`,
  sequence: 412,
  startedAt: NOW,
}

/** Where an inherited task ran, three days before the clock. */
export const ORIGIN: Origin = {
  ref: { host: 'ci', run: '8001', attempt: 1 },
  commit: COMMIT,
  url: `${RUN_PAGES}8001`,
  tree: TREE,
  node: 'v24.11.0',
  endedAt: NOW - 3 * 86400000,
}

/** A task of a plan that holds. */
export const TASK: RunTask = {
  id: 'lib-forge:test',
  target: 'test',
  needs: ['lib-forge:build'],
  weight: 'light',
  reasons: [{ rule: 'own-file', file: 'libs/forge/src/index.ts', path: ['lib-forge'], message: 'A file of the project changed.' }],
  reasonsOmitted: 0,
  inherited: ORIGIN,
}

/** A plan of two legs that holds. */
export const PLAN: RunPlan = {
  schema: 1,
  base: 'origin/main',
  head: null,
  mode: 'affected',
  main: false,
  legs: ['linux', 'windows'],
  chains: [
    { project: '@acme/forge', leg: 'linux', order: 0, tasks: [TASK, { ...TASK, id: 'lib-forge:lint', inherited: null }] },
    { project: 'lib-server', leg: 'linux', order: 1, tasks: [{ ...TASK, id: 'lib-server:test', inherited: null }] },
    { project: '@acme/forge', leg: 'windows', order: 0, tasks: [{ ...TASK, id: 'lib-forge:test' }] },
  ],
  skipped: [{ task: 'lib-docs:build', reasons: TASK.reasons, reasonsOmitted: 2 }],
  tested: { tree: TREE, head: COMMIT, base: COMMIT, merge: null },
}

/** A leg's ended report that holds. */
export const LEG: EndedLegReport = {
  schema: 1,
  leg: 'linux',
  state: 'ended',
  startedAt: NOW,
  endedAt: NOW + 60000,
  complete: true,
  node: 'v24.11.0',
  tested: { tree: TREE, head: null, base: null, merge: null },
}

/** A task's ended report that holds. */
export const ENDED_TASK: EndedTaskReport = {
  id: 'lib-forge:test',
  state: 'ended',
  outcome: 'success',
  exitCode: 0,
  detail: null,
  startedAt: NOW,
  endedAt: NOW + 1000,
  inherited: null,
}

/** One write of task reports that holds: a start and an end. */
export const TASKS: TaskReports = {
  schema: 1,
  tasks: [{ id: 'lib-forge:lint', state: 'running', startedAt: NOW }, ENDED_TASK],
}

/** An attempt's end that holds. */
export const END: AttemptEnd = { schema: 1, outcome: 'success', legs: { linux: 'success', windows: 'cancelled' } }

/** A graph document that holds. */
export const GRAPH: GraphDocument = { schema: 1, commit: COMMIT, generatedAt: NOW, body: { projects: [] } }

/** A list of one queued run that holds. */
export const QUEUED: QueuedRuns = {
  schema: 1,
  runs: [
    {
      ref: { host: 'ci', run: '8128', attempt: 1 },
      commit: COMMIT,
      branch: 'pack-outside',
      change: { id: '218', title: 'Pack the tarball outside the build', branch: 'pack-outside' },
      trigger: 'change',
      workflow: '.ci/workflows/change.yml',
      url: `${RUN_PAGES}8128`,
      actor: 'octocat',
      queuedAt: NOW,
    },
  ],
}

/**
 * Copies a document with one member replaced, wherever in the document the member is.
 *
 * @param document - A sample that holds.
 * @param member - The path of the member, as a check names it: `chains[0].tasks[1].id`.
 * @param value - What the member holds in the copy; `undefined` leaves the member out.
 * @returns The copy.
 */
export function withMember(document: unknown, member: string, value: unknown): unknown {
  // why: a sample shares its parts, and a copy that kept them shared would change every place a part stands
  const copy = parse(stringify(document)) as Record<string, unknown>
  const steps = member.split(/[.[\]]/).filter((step) => step !== '')
  const last = steps.pop() as string
  const parent = steps.reduce((at, step) => at[step] as Record<string, unknown>, copy)
  parent[last] = value
  return copy
}
