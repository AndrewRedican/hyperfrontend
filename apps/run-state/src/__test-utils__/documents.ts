import type {
  AttemptEnd,
  EndedLegReport,
  EndedPhaseReport,
  EndedTaskReport,
  GraphDocument,
  RunHeader,
  RunningLegReport,
  RunningPhaseReport,
  RunningTaskReport,
  RunPlan,
  RunTask,
} from '@hyperfrontend/forge/runs'

/** The clock every sample's times are at, and the clock a spec's service starts on. */
export const NOW = 1765000000000

/** A commit id of 40 characters. */
export const COMMIT = '4f2a9c1e5b7d3a6f8c0e1d2b3a4f5c6d7e8f9a0b'

/** Another commit id. */
export const OTHER_COMMIT = '0b9a8f7e6d5c4f3a2b1d0e8c6f7a3d5b1e9c2a4f'

/** A tree id of 64 characters. */
export const TREE = 'a3f1c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c2e4b6d8f0a1c3e5b7d9f2a4'

/** What the run pages of the sample repository begin with. */
export const RUN_PAGES = 'https://ci.example.com/acme/app/runs/'

/** The header of a main run. */
export const MAIN_HEADER: RunHeader = {
  schema: 1,
  commit: COMMIT,
  ref: 'refs/heads/main',
  trigger: 'push',
  change: null,
  merges: { id: '217', title: 'Pack the tarball outside the build' },
  actor: 'octocat',
  title: 'fix(app): pack the tarball outside the build',
  url: `${RUN_PAGES}8127`,
  sequence: 412,
  startedAt: NOW,
}

/** The header of a run that checks change request 218. */
export const CHANGE_HEADER: RunHeader = {
  ...MAIN_HEADER,
  ref: null,
  trigger: 'change',
  change: { id: '218', title: 'Count reads by address' },
  merges: null,
}

/**
 * Makes a task of a plan.
 *
 * @param id - What the plan calls it, as `<project>:<target>`.
 * @returns The task, which runs and inherits nothing.
 */
export function planTask(id: string): RunTask {
  return { id, target: 'test', needs: [], weight: 'light', reasons: [], reasonsOmitted: 0, inherited: null }
}

/** A plan of two legs that does not publish: two projects on Linux, one of them on Windows too. */
export const PLAN: RunPlan = {
  schema: 1,
  base: 'origin/main',
  head: null,
  mode: 'affected',
  main: false,
  legs: ['linux', 'windows'],
  chains: [
    { project: '@acme/forge', leg: 'linux', order: 0, tasks: [planTask('forge:test'), planTask('forge:lint')] },
    { project: 'lib-server', leg: 'linux', order: 1, tasks: [planTask('server:test')] },
    { project: '@acme/forge', leg: 'windows', order: 0, tasks: [planTask('forge:test')] },
  ],
  skipped: [],
  tested: null,
}

/** The same plan, of a main run that publishes. */
export const MAIN_PLAN: RunPlan = { ...PLAN, main: true }

/**
 * Makes the report of a leg that started.
 *
 * @param leg - The leg's name.
 * @returns The report.
 */
export function running(leg: string): RunningLegReport {
  return { schema: 1, leg, state: 'running', startedAt: NOW, node: 'v24.11.0', tested: null }
}

/**
 * Makes the report of a leg that ended by itself.
 *
 * @param leg - The leg's name.
 * @returns The report.
 */
export function ended(leg: string): EndedLegReport {
  return { schema: 1, leg, state: 'ended', startedAt: NOW, endedAt: NOW + 60000, complete: true, node: 'v24.11.0', tested: null }
}

/**
 * Makes the report of a task that ended.
 *
 * @param id - What the plan calls it, as `<project>:<target>`.
 * @param outcome - What it ended as; a success when left out.
 * @returns The report.
 */
export function endedTask(id: string, outcome: EndedTaskReport['outcome'] = 'success'): EndedTaskReport {
  return {
    id,
    state: 'ended',
    outcome,
    exitCode: outcome === 'success' ? 0 : 1,
    detail: null,
    startedAt: NOW,
    endedAt: NOW + 1000,
    inherited: null,
  }
}

/**
 * Makes the report of a task that started.
 *
 * @param id - What the plan calls it, as `<project>:<target>`.
 * @returns The report.
 */
export function runningTask(id: string): RunningTaskReport {
  return { id, state: 'running', startedAt: NOW }
}

/**
 * Makes the report of a phase that started.
 *
 * @param phase - One of the names the repository's settings list.
 * @returns The report.
 */
export function runningPhase(phase: string): RunningPhaseReport {
  return { schema: 1, phase, state: 'running', startedAt: NOW }
}

/**
 * Makes the report of a phase that ended.
 *
 * @param phase - One of the names the repository's settings list.
 * @param outcome - What it ended as; a success when left out.
 * @returns The report.
 */
export function endedPhase(phase: string, outcome: EndedPhaseReport['outcome'] = 'success'): EndedPhaseReport {
  return { schema: 1, phase, state: 'ended', outcome, startedAt: NOW, endedAt: NOW + 2000 }
}

/** An attempt's end in which the host says both legs succeeded. */
export const END: AttemptEnd = { schema: 1, outcome: 'success', legs: { linux: 'success', windows: 'success' } }

/** A graph document. */
export const GRAPH: GraphDocument = { schema: 1, commit: COMMIT, generatedAt: NOW, body: { projects: ['@acme/forge'] } }
