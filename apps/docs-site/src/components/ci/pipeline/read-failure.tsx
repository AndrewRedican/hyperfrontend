'use client'

import { formatAgo, formatClock, formatWhen } from '@/lib/ci/pipeline-view'

/** Props for {@link ReadFailure}. */
export interface ReadFailureProps {
  /** When the page last read the attempt from the run-state service, or null before it has */
  readAt: number | null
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
 * What a reader must know when the drawing is older than it looks: the reads of an attempt under way have failed since the one that
 * drew it. Nothing is said while the reads answer.
 * @param props - See {@link ReadFailureProps}.
 * @param props.readAt
 * @param props.failure
 * @param props.now
 * @param props.onRefresh
 * @returns The notice with a button to read now, or nothing
 */
export function ReadFailure({ readAt, failure, now, onRefresh }: ReadFailureProps) {
  if (failure === null || readAt === null) return null
  return (
    <p role="alert" className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-rose-700 dark:text-rose-300">
      <span>
        {`This page last read the run state ${now - readAt > SAME_DAY_MS ? formatWhen(readAt) : formatClock(readAt)}, ${formatAgo(readAt, now)}, and every read since has failed. ${failure} What is drawn is as of then.`}
      </span>
      <button
        type="button"
        onClick={onRefresh}
        className="rounded border border-current px-2 py-0.5 hover:bg-rose-50 dark:hover:bg-rose-950/40"
      >
        Read now
      </button>
    </p>
  )
}
