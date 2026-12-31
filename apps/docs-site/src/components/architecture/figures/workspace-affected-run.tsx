import type { ReactNode } from 'react'
import { FigureFrame } from './figure-kit'

/** One step of the run: the part that takes it, the call, and what comes back. */
interface Step {
  /** The part of Workspace that answers */
  part: string
  /** The call, as code */
  call: string
  /** What it answers */
  answer: ReactNode
}

/** The steps between the command and its exit, in order. */
const STEPS: readonly Step[] = [
  { part: 'graph', call: 'workspaceGraph(root)', answer: 'the graph, with imports parsed only where content changed' },
  { part: 'graph', call: 'changeSet(base, head)', answer: 'the changed, renamed and deleted files' },
  { part: 'affected', call: 'selectAffected(graph, changes, targets)', answer: 'the selected and skipped tasks, each with its reasons' },
  { part: 'runner', call: 'planMany(tasks)', answer: 'an order with every prerequisite first' },
]

/** A task's outcome in the loop's example. */
type Outcome = 'passed' | 'failed' | 'skipped'

/** The loop's example: three tasks run, one fails, and the task that depends on it is skipped. */
const TASKS: ReadonlyArray<readonly [string, Outcome]> = [
  ['a:test', 'passed'],
  ['b:test', 'passed'],
  ['c:test', 'failed'],
  ['d:test', 'skipped'],
]

/** How an outcome is drawn. */
interface Drawn {
  /** The mark before the task's name */
  mark: string
  /** The class that colours it */
  className: string
}

/** What each outcome is drawn as. */
const OUTCOME: Record<Outcome, Drawn> = {
  passed: { mark: '✓', className: 'pa-task-passed' },
  failed: { mark: '✕', className: 'pa-task-failed' },
  skipped: { mark: '–', className: 'pa-task-skipped' },
}

/** Props for {@link Rung}. */
interface RungProps {
  /** Its place in the run, or null for the exit */
  number: number | null
  /** What happens */
  children: ReactNode
}

/**
 * One numbered step on the rail.
 *
 * @param props - The step's number and contents
 * @param props.number - Its place in the run
 * @param props.children - What happens
 * @returns The step
 */
function Rung({ number, children }: RungProps) {
  return (
    <li className="pa-rung relative grid grid-cols-[1.75rem_1fr] gap-3 pb-5 last:pb-0">
      <span className="pa-rung-dot relative z-10 flex h-7 w-7 items-center justify-center rounded-full font-mono text-[0.7rem] font-semibold leading-none tabular-nums">
        {number ?? (
          <svg viewBox="0 0 12 12" className="pa-exit h-3 w-3" aria-hidden="true">
            <path d="M10 2.5v3.5a1.5 1.5 0 0 1-1.5 1.5H2.5M5 5 2.5 7.5 5 10" />
          </svg>
        )}
      </span>
      <div className="min-w-0 pt-0.5">{children}</div>
    </li>
  )
}

/**
 * The affected run as a numbered timeline: the command, each call the command
 * line makes with what it gets back, the loop that runs every selected task in
 * a child process of its own, and the exit. The loop shows its one rule at
 * work: a task that fails takes the tasks that depend on it out of the run.
 *
 * @returns The figure
 */
export function WorkspaceAffectedRun() {
  return (
    <FigureFrame label="The affected run. The command line builds the graph, reads the change set, selects the affected tasks with reasons, and plans them prerequisites first. It then runs each task as a child hf run; a failed task skips the tasks that depend on it. The command exits 0 or 1.">
      <div className="mb-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[0.8rem] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
        <span className="text-slate-500">$</span> npx hf affected -t test
      </div>
      <ol className="pa-rail relative">
        {STEPS.map((step, index) => (
          <Rung key={step.call} number={index + 1}>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="pa-part rounded-md px-1.5 py-0.5 font-mono text-[0.65rem] font-semibold uppercase tracking-wider">
                {step.part}
              </span>
              <code className="min-w-0 break-all font-mono text-[0.8rem] font-semibold text-slate-900 dark:text-white">{step.call}</code>
            </div>
            <div className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              <span className="pa-answer mr-1.5" aria-hidden="true">
                →
              </span>
              {step.answer}
            </div>
          </Rung>
        ))}
        <Rung number={STEPS.length + 1}>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="pa-part rounded-md px-1.5 py-0.5 font-mono text-[0.65rem] font-semibold uppercase tracking-wider">runner</span>
            <span className="text-sm text-slate-600 dark:text-slate-300">
              for each task in order, a child{' '}
              <code className="font-mono text-[0.8rem] font-semibold text-slate-900 dark:text-white">hf run project:target</code>
            </span>
          </div>
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="An example run">
            {TASKS.map(([task, outcome]) => (
              <li
                key={task}
                className={`pa-task inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs ${OUTCOME[outcome].className}`}
              >
                <span aria-hidden="true">{OUTCOME[outcome].mark}</span>
                {task}
                <span className="sr-only">{outcome}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">d:test depends on c:test, so its failure skips it.</p>
        </Rung>
        <Rung number={null}>
          <code className="font-mono text-[0.8rem] font-semibold text-slate-900 dark:text-white">exit 0</code>
          <span className="text-sm text-slate-600 dark:text-slate-300"> when every task passed, otherwise </span>
          <code className="font-mono text-[0.8rem] font-semibold text-slate-900 dark:text-white">exit 1</code>
        </Rung>
      </ol>
    </FigureFrame>
  )
}
