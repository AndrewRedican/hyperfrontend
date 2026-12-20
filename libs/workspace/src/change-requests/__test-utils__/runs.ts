/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * The documents of a run-state service a spec of `hf watch` reads: runs, attempts and queued
 * runs, each with what a case does not care about filled in.
 *
 * @module change-requests/__test-utils__/runs
 */

import type { AttemptState, LegState, QueuedRun, RunHeader, RunSummary, TaskState } from '@hyperfrontend/forge/runs'

/** The commit the specs follow. */
export const COMMIT = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'

/** What a run of a spec differs by. */
export interface RunShape {
  /** The CI host's id for the run. */
  readonly run?: string
  /** Which try. */
  readonly attempt?: number
  /** Which kind of writer wrote it. */
  readonly kind?: 'main' | 'change'
  /** The id of the change request it checks, or null. */
  readonly change?: string | null
  /** When the try started. */
  readonly startedAt?: number
  /** The run's page, or null. */
  readonly url?: string | null
}

/**
 * The header of a run.
 *
 * @param shape - What the case sets
 * @returns The header, of a push run unless it names a change request
 */
export function headerOf(shape: RunShape = {}): RunHeader {
  const { change = null } = shape
  return {
    schema: 1,
    commit: COMMIT,
    ref: null,
    trigger: change === null ? 'push' : 'change',
    change: change === null ? null : { id: change, title: 'Add a page' },
    merges: null,
    actor: 'spec',
    title: 'feat: add a page',
    url: shape.url === undefined ? `https://ci.example.com/runs/${shape.run ?? '7'}` : shape.url,
    sequence: null,
    startedAt: shape.startedAt ?? 1_000,
  }
}

/**
 * A run in a list.
 *
 * @param shape - What the case sets
 * @returns The run, its newest attempt running
 */
export function summaryOf(shape: RunShape = {}): RunSummary {
  return {
    ref: { host: 'github', run: shape.run ?? '7', attempt: shape.attempt ?? 1 },
    header: headerOf(shape),
    kind: shape.kind ?? 'main',
    status: 'running',
    outcome: null,
    planned: null,
    tasksEnded: 0,
    endedAt: null,
    runReceivedAt: 1_000,
    attempts: [],
  }
}

/**
 * An attempt of run 7, running and not planned unless a case says otherwise.
 *
 * @param state - The members the case sets
 * @returns The attempt, with what the case left out filled in
 */
export function attemptOf(state: Partial<AttemptState> = {}): AttemptState {
  return {
    schema: 1,
    ref: { host: 'github', run: '7', attempt: 1 },
    header: headerOf(),
    kind: 'main',
    status: 'running',
    outcome: null,
    planned: null,
    legs: [],
    tasks: {},
    phases: [],
    end: null,
    conflict: false,
    runReceivedAt: 1_000,
    receivedAt: 1_000,
    updatedAt: 1_000,
    ...state,
  }
}

/** How a leg of a spec ended. */
export interface LegEnd {
  /** What it ended as. */
  readonly outcome: 'success' | 'failure'
  /** When it ended. */
  readonly endedAt: number
}

/**
 * A leg that started, or ended when given its end.
 *
 * @param leg - Its name
 * @param ended - Its outcome and end, when it ended
 * @param url - Its job's page
 * @returns The leg, running or ended, started at 1000
 */
export function legOf(leg: string, ended?: LegEnd, url?: string): LegState {
  const started = {
    schema: 1 as const,
    leg,
    startedAt: 1_000,
    node: 'v24.24.0',
    tested: null,
    carriedFrom: null,
    conflict: false,
    ...(url === undefined ? {} : { url }),
  }
  return ended === undefined
    ? { ...started, state: 'running', outcome: null }
    : { ...started, state: 'ended', complete: true, endedAt: ended.endedAt, outcome: ended.outcome }
}

/**
 * A task that ended.
 *
 * @param id - Its id
 * @param outcome - What it ended as
 * @param detail - Why, where it says
 * @returns The task, ended at 2000
 */
export function taskOf(id: string, outcome: 'success' | 'failure' | 'skipped' | 'cancelled', detail: string | null = null): TaskState {
  return { id, state: 'ended', outcome, exitCode: null, detail, startedAt: 1_000, endedAt: 2_000, inherited: null, conflict: false }
}

/**
 * A run the host queued.
 *
 * @param commit - Its commit
 * @returns The queued run
 */
export function queuedOf(commit: string = COMMIT): QueuedRun {
  return {
    ref: { host: 'github', run: '8', attempt: 1 },
    commit,
    branch: 'feature',
    change: null,
    trigger: 'push',
    workflow: '.ci/main.yml',
    url: null,
    actor: 'spec',
    queuedAt: 1_767_225_600_000,
  }
}
