'use client'

import type { HistoryState, RunEstimate } from '@/lib/ci/estimate'
import type { Execution, StateCounts, TaskState } from '@/lib/ci/execution'
import type { ProjectGroup } from '@/lib/ci/projects'
import type { TaskRef } from './task-detail'
import { formatDuration } from '@/lib/ci/pipeline-view'
import { filterProjects } from '@/lib/ci/project-filter'
import { groupProjects } from '@/lib/ci/projects'
import { AWAITED_LABEL, CHAIN_STATUS_LABEL, ENVIRONMENT_LABEL, STATE_COLOUR, STATE_LABEL } from '@/lib/ci/vocabulary'
import { memo, useMemo, useRef, useState } from 'react'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { InlineIcon } from '../node-icon'
import { ChainGraph } from './chain-graph'
import { ChainMark, ExternalLink, OsIcon } from './marks'
import { RunProgress } from './run-progress'

/** Props for {@link ProjectView}. */
export interface ProjectViewProps {
  /** The execution */
  execution: Execution
  /** The selected task, or null */
  selected: TaskRef | null
  /** Selects a task */
  onSelect: (ref: TaskRef) => void
  /** The run's estimate */
  estimate: RunEstimate
  /** Where the history behind the estimate stands */
  history: HistoryState
  /** The current time, held still for a run that has ended */
  now: number
  /** Whether the outlines of running tasks hold still between reads, for a reader who asked for less motion */
  still: boolean
}

/** The states a progress strip shows, ended ones first. */
const STRIP_STATES: readonly TaskState[] = [
  'success',
  'failure',
  'unended',
  'skipped',
  'cancelled',
  'ready',
  'blocked',
  'queued',
  'unknown',
]

/**
 * The counts of a group in words, for a tooltip and a screen reader.
 * @param counts - The counts
 * @param total - How many tasks
 * @returns `7 tasks: 5 succeeded, 1 failed, 1 skipped`
 */
function wordCounts(counts: StateCounts, total: number): string {
  const parts = STRIP_STATES.filter((state) => counts[state] > 0).map((state) => `${counts[state]} ${STATE_LABEL[state]}`)
  return `${total} task${total === 1 ? '' : 's'}: ${parts.join(', ')}`
}

/** Props for {@link ProgressStrip}. */
interface ProgressStripProps {
  /** The counts */
  counts: StateCounts
  /** How many tasks */
  total: number
}

/**
 * A group's tasks as a strip, one segment per state, in proportion.
 * @param props - See {@link ProgressStripProps}.
 * @param props.counts
 * @param props.total
 * @returns The strip
 */
function ProgressStrip({ counts, total }: ProgressStripProps) {
  return (
    <span
      className="inline-flex h-2 w-20 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
      role="img"
      aria-label={wordCounts(counts, total)}
      title={wordCounts(counts, total)}
    >
      {STRIP_STATES.filter((state) => counts[state] > 0).map((state) => (
        <span
          key={state}
          className={`h-full ${state === 'ready' ? 'ci-pulse' : ''}`}
          style={{
            width: `${(counts[state] / total) * 100}%`,
            background: state === 'queued' || state === 'blocked' || state === 'unknown' ? 'transparent' : STATE_COLOUR[state],
            borderRight: '1px solid var(--ci-surface)',
          }}
        />
      ))}
    </span>
  )
}

/** Props for {@link ProjectRow}. */
interface ProjectRowProps {
  /** The project */
  group: ProjectGroup
  /** The targets the filter names among its tasks; empty when it names none */
  named: ReadonlySet<string>
  /** Whether it is opened */
  open: boolean
  /** Opens or closes it */
  onToggle: () => void
  /** The selected task, or null */
  selected: TaskRef | null
  /** Selects a task */
  onSelect: (ref: TaskRef) => void
  /** The run's estimate */
  estimate: RunEstimate
  /** The time the outlines of running tasks are drawn for */
  now: number
}

/**
 * One project: a summary row that opens into its chain on every runner, where the tasks a filter names stand out.
 * @param props - See {@link ProjectRowProps}.
 * @param props.group
 * @param props.named
 * @param props.open
 * @param props.onToggle
 * @param props.selected
 * @param props.onSelect
 * @param props.estimate
 * @param props.now
 * @returns The row
 */
function ProjectRow({ group, named, open, onToggle, selected, onSelect, estimate, now }: ProjectRowProps) {
  const ended = group.counts.success + group.counts.failure + group.counts.skipped + group.counts.cancelled
  const span = group.startedAt !== null && group.endedAt !== null ? group.endedAt - group.startedAt : null
  return (
    <li className="border-t border-slate-200 first:border-t-0 dark:border-slate-700">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-2 py-1.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60"
      >
        {/* why: the name is set in another font than the counts after it, so the row shares one baseline, and each mark stands a fixed step under it, centred on the capitals whatever the fonts */}
        <span aria-hidden="true" className="w-3 text-xs text-slate-400">
          {open ? '▾' : '▸'}
        </span>
        <ChainMark status={group.status} of={group.project} size={14} className="relative top-[2px]" />
        <span className="inline-flex min-w-0 items-baseline gap-1.5 font-mono text-slate-900 dark:text-white" title={group.project}>
          <InlineIcon kind={group.presentation.icon} className="relative top-[2px] h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          <span className="truncate">{group.presentation.label}</span>
        </span>
        <span className="relative top-px inline-flex gap-1 text-slate-500 dark:text-slate-400">
          {group.lanes.map((lane) => (
            <span
              key={lane.environment}
              className="inline-flex items-center gap-0.5"
              title={`${ENVIRONMENT_LABEL[lane.environment]}: ${lane.awaited ? AWAITED_LABEL : CHAIN_STATUS_LABEL[lane.chain.status]}`}
            >
              <OsIcon environment={lane.environment} className="h-3 w-3" />
              <ChainMark
                status={lane.chain.status}
                of={`${group.project} on ${ENVIRONMENT_LABEL[lane.environment]}`}
                size={10}
                awaited={lane.awaited}
              />
            </span>
          ))}
        </span>
        <span className="ml-auto inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          {group.attention.length === 0 ? null : (
            <span className="font-medium text-[var(--ci-critical)]">
              {group.attention.length} {group.attention.length === 1 ? 'needs' : 'need'} attention
            </span>
          )}
          <span className="tabular-nums">
            {ended}/{group.total} ended
          </span>
          <ProgressStrip counts={group.counts} total={group.total} />
          <span className="w-14 text-right tabular-nums">{span === null ? '' : formatDuration(span)}</span>
        </span>
      </button>
      {open ? (
        <ul className="space-y-2 px-2 pb-3 pl-8">
          {group.lanes.map((lane) => (
            <li key={lane.environment} className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex w-24 items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                <OsIcon environment={lane.environment} className="h-3.5 w-3.5" named />
                <ChainMark
                  status={lane.chain.status}
                  of={`${group.project} on ${ENVIRONMENT_LABEL[lane.environment]}`}
                  size={12}
                  awaited={lane.awaited}
                />
              </span>
              <div className="overflow-x-auto">
                <ChainGraph graph={lane.graph} selected={selected} onSelect={onSelect} estimate={estimate} now={now} named={named} />
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {lane.chain.startedAt !== null && lane.chain.endedAt !== null
                  ? formatDuration(lane.chain.endedAt - lane.chain.startedAt)
                  : lane.awaited
                    ? AWAITED_LABEL
                    : CHAIN_STATUS_LABEL[lane.chain.status]}
                {lane.chain.url === null ? null : (
                  <>
                    {' · '}
                    <ExternalLink href={lane.chain.url}>check run</ExternalLink>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  )
}

/**
 * The run by project: its progress and, while it runs, its estimated end, then each project
 * once, with its state across every runner and its tasks ended so far, opening into one small
 * graph of its chain per runner. A filter narrows the projects to those whose name or targets
 * hold every word a reader types.
 * @param props - See {@link ProjectViewProps}.
 * @param props.execution
 * @param props.selected
 * @param props.onSelect
 * @param props.estimate
 * @param props.history
 * @param props.now
 * @param props.still
 * @returns The view
 */
export const ProjectView = memo(function ProjectView({ execution, selected, onSelect, estimate, history, now, still }: ProjectViewProps) {
  const groups = useMemo(() => groupProjects(execution), [execution])
  const [opened, setOpened] = useState<ReadonlySet<string>>(createSet())
  const [attentionOnly, setAttentionOnly] = useState(false)
  const [query, setQuery] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const found = useMemo(() => filterProjects(groups, query), [groups, query])
  const shown = attentionOnly ? found.filter((match) => match.group.status !== 'success') : found
  const filtering = query.trim() !== ''
  const toggle = (project: string) =>
    setOpened((current) => {
      const next = createSet(current)
      if (next.has(project)) next.delete(project)
      else next.add(project)
      return next
    })
  return (
    <div className="ci-explorer mt-3">
      <RunProgress execution={execution} estimate={estimate} history={history} now={now} />
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
        <label className="inline-flex w-full min-w-0 items-center gap-1.5 sm:w-auto">
          <span className="shrink-0">Filter</span>
          <input
            ref={field}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              // why: a search field empties on Escape by itself in some browsers only, so the page does it in all of them
              if (event.key !== 'Escape' || query === '') return
              event.preventDefault()
              setQuery('')
            }}
            placeholder="project or target, such as network test"
            title="Shows the projects whose name or targets hold every word. A target is a kind of task, such as test, build or lint."
            autoComplete="off"
            spellCheck={false}
            className="w-full min-w-0 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-900 placeholder:text-slate-400 sm:w-72 dark:border-slate-600 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
          />
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={attentionOnly} onChange={(event) => setAttentionOnly(event.target.checked)} />
          only what is not green
        </label>
        <span>
          <span role="status">
            {shown.length} of {groups.length} projects
          </span>
          {' · in the order the scheduler serves them'}
        </span>
        <button
          type="button"
          onClick={() => setOpened(opened.size === groups.length ? createSet() : createSet(groups.map((group) => group.project)))}
          className="ml-auto underline-offset-2 hover:underline"
        >
          {opened.size === groups.length ? 'close all' : 'open all'}
        </button>
      </div>
      <ul className="mt-2 rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        {shown.length > 0 ? null : (
          <li className="px-2 py-3 text-xs text-slate-500 dark:text-slate-400">
            {found.length === 0
              ? 'No project or target matches the filter.'
              : filtering
                ? 'Every project the filter matches is green.'
                : 'Every project is green.'}
            {filtering ? (
              <>
                {' '}
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    field.current?.focus()
                  }}
                  className="underline underline-offset-2 hover:text-slate-900 dark:hover:text-white"
                >
                  Clear the filter
                </button>
              </>
            ) : null}
          </li>
        )}
        {shown.map(({ group, targets }) => (
          <ProjectRow
            key={group.project}
            group={group}
            named={targets}
            open={opened.has(group.project)}
            onToggle={() => toggle(group.project)}
            selected={selected}
            onSelect={onSelect}
            estimate={estimate}
            now={still ? estimate.asOf : now}
          />
        ))}
      </ul>
    </div>
  )
})
