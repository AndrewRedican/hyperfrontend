'use client'

import type { Environment } from '@/lib/ci/model'
import type { RunSummary } from '@/lib/ci/run-browser'
import { STATE_CLIENT, STATE_NAME } from '@/host/run-state/client'
import { summaryOfState } from '@/host/run-state/convert'
import { formatAgo } from '@/lib/ci/pipeline-view'
import { useEffect, useState } from 'react'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'

/** How many runs are read to find the newest finished one on main: enough to pass the pull requests listed beside it. */
const RUNS_READ = 30

/** Each operating system as the card names it. */
const ENVIRONMENT_NAME: Record<Environment, string> = { linux: 'Linux', windows: 'Windows', macos: 'macOS' }

/** The card before the service has answered. */
interface Reading {
  /** Discriminator */
  kind: 'reading'
}

/** The card once the service answered with a run to show. */
interface Read {
  /** Discriminator */
  kind: 'read'
  /** The run */
  run: RunSummary
  /** When it was read, for the age */
  now: number
}

/** The card when the service did not answer, or listed no finished run on main. */
interface Failed {
  /** Discriminator */
  kind: 'failed'
}

/** Where the card stands: still reading, read, or the service did not answer. */
type CardState = Reading | Read | Failed

/** Props for {@link RunFigures}. */
interface RunFiguresProps {
  /** The run */
  run: RunSummary
  /** When it was read, for the age */
  now: number
}

/**
 * The newest run on main that has finished: the one whose outcome says
 * something, rather than one still under way.
 *
 * @param runs - The runs the service listed
 * @returns The run, or null when the list holds none
 */
function newestFinishedOnMain(runs: readonly RunSummary[]): RunSummary | null {
  const main = runs.filter((run) => (run.kind === 'merge' || run.kind === 'push') && run.status === 'completed' && run.plan !== null)
  return main.sort((left, right) => right.at - left.at)[0] ?? null
}

/**
 * The card's figures, once the run is read.
 *
 * @param props - The run and when it was read
 * @param props.run - The run
 * @param props.now - When it was read, for the age
 * @returns The figures
 */
function RunFigures({ run, now }: RunFiguresProps) {
  const plan = run.plan
  const passed = run.outcome === 'success'
  return (
    <>
      <p className="flex items-center gap-2 text-sm font-semibold">
        <span className={passed ? 'wp-outcome-success' : 'wp-outcome-failure'} aria-hidden="true">
          {passed ? '●' : '▲'}
        </span>
        <span className="text-slate-900 dark:text-white">{passed ? 'Passed' : 'Did not pass'}</span>
        <span className="font-normal text-slate-500 dark:text-slate-400">· {formatAgo(run.endedAt ?? run.at, now)}</span>
      </p>
      <p className="mt-2 line-clamp-2 font-display text-base leading-snug font-semibold text-slate-900 dark:text-white">
        {run.title ?? run.sha.slice(0, 7)}
      </p>
      {plan ? (
        <>
          <dl className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-50 px-3 py-3 dark:bg-slate-950/60">
              <dt className="text-xs text-slate-500 dark:text-slate-400">Tasks run</dt>
              <dd className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-white">{plan.tasks}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-3 dark:bg-slate-950/60">
              <dt className="text-xs text-slate-500 dark:text-slate-400">Chains</dt>
              <dd className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-white">{plan.chains}</dd>
            </div>
          </dl>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
            {plan.mode === 'affected' ? 'Selected from what the change reaches' : 'Every task in the workspace'}, on{' '}
            {plan.environments.map((environment) => ENVIRONMENT_NAME[environment]).join(', ')}.
          </p>
        </>
      ) : null}
    </>
  )
}

/**
 * This repository's newest finished run on main, read live from the
 * run-state service the pipeline page reads: the figures of a real run
 * rather than figures written into the page. Where the service does not
 * answer, it says so; the card around it links to the pipeline page.
 *
 * @returns The run's figures
 */
export function LatestRun() {
  const [state, setState] = useState<CardState>({ kind: 'reading' })

  useEffect(() => {
    let abandoned = false
    STATE_CLIENT.runs({ limit: RUNS_READ }).then(
      (page) => {
        if (abandoned) return
        const run = newestFinishedOnMain(page.runs.map(summaryOfState))
        setState(run ? { kind: 'read', run, now: dateNow() } : { kind: 'failed' })
      },
      () => {
        if (!abandoned) setState({ kind: 'failed' })
      }
    )
    return () => {
      abandoned = true
    }
  }, [])

  return (
    <div aria-busy={state.kind === 'reading'}>
      <div className="min-h-[11rem]">
        {state.kind === 'read' ? <RunFigures run={state.run} now={state.now} /> : null}
        {state.kind === 'reading' ? (
          <div className="animate-pulse space-y-3" aria-hidden="true">
            <div className="h-4 w-32 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-5 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-5 h-16 rounded-xl bg-slate-100 dark:bg-slate-800/70" />
          </div>
        ) : null}
        {state.kind === 'failed' ? (
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {STATE_NAME} did not answer just now. The pipeline page below lists every run, with the tasks each selected and why.
          </p>
        ) : null}
      </div>
    </div>
  )
}
