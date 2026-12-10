'use client'

import type { PollPace } from '@/host/pace'
import { formatAgo, formatClock, formatCountdown, formatWhen } from '@/lib/ci/pipeline-view'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** Props for {@link RefreshStatus}. */
export interface RefreshStatusProps {
  /** When the page last read the attempt from the run-state service, or null before it has */
  readAt: number | null
  /** When the page last read the list of runs from the service, or null before it has: what is known of the service while the attempt is unread */
  listReadAt: number | null
  /** When the run last reported anything to the service, or null before the attempt is read */
  heardAt: number | null
  /** Whether the attempt is under way */
  running: boolean
  /** When it is read next, or null when it will not be */
  pace: PollPace | null
  /** Why the last read failed, or null */
  failure: string | null
  /** The current time */
  now: number
  /** Reads again now */
  onRefresh: () => void
}

/** How long ago a time must be before its date is said with it, in milliseconds. */
const SAME_DAY_MS = 43_200_000

/**
 * A time for the line: the time of day when it is recent, the date with it when it is not.
 * @param at - The time
 * @param now - The current time
 * @returns The words
 */
function when(at: number, now: number): string {
  return now - at > SAME_DAY_MS ? formatWhen(at) : formatClock(at)
}

/**
 * The two times that tell a quiet site from a quiet run, kept apart: when this page last read the run-state service, and when the
 * run itself last reported to it. With them, when the page reads next, a failure of the last read, and a button to read now.
 * @param props - See {@link RefreshStatusProps}.
 * @param props.readAt
 * @param props.listReadAt
 * @param props.heardAt
 * @param props.running
 * @param props.pace
 * @param props.failure
 * @param props.now
 * @param props.onRefresh
 * @returns The line
 */
export function RefreshStatus({ readAt, listReadAt, heardAt, running, pace, failure, now, onRefresh }: RefreshStatusProps) {
  const progress = pace === null ? 0 : min(1, max(0, 1 - (pace.at - now) / pace.everyMs))
  return (
    <div className="mt-4 text-xs text-slate-500 dark:text-slate-400">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {failure === null || readAt === null ? (
          <span title="When this page last read the run-state service about this attempt">
            {readAt !== null
              ? `This page read the run state ${when(readAt, now)}.`
              : `This page has read nothing of the attempt yet${listReadAt === null ? '' : `; it last read the list of runs ${when(listReadAt, now)}`}.`}
          </span>
        ) : (
          <span role="alert" className="text-rose-700 dark:text-rose-300">
            {`This page last read the run state ${when(readAt, now)}, ${formatAgo(readAt, now)}, and every read since has failed. ${failure} What is drawn is as of then.`}
          </span>
        )}
        <span title="When the run itself last wrote anything to the run-state service, on the service's clock">
          {heardAt === null
            ? 'When the run last reported is not known yet.'
            : `The run last reported ${when(heardAt, now)}${running ? `, ${formatAgo(heardAt, now)}` : ''}.`}
        </span>
        {pace === null ? null : (
          <span className="inline-flex items-center gap-2">
            <span>Next read in {formatCountdown(pace.at, now)}</span>
            <span className="h-1 w-20 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden="true">
              <span
                className="block h-full rounded-full bg-slate-400 transition-[width] duration-1000 ease-linear dark:bg-slate-500"
                style={{ width: `${progress * 100}%` }}
              />
            </span>
          </span>
        )}
        <button
          type="button"
          onClick={onRefresh}
          className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
        >
          Read now
        </button>
      </div>
    </div>
  )
}
