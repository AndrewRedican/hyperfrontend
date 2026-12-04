/** Lets a turn run in the one process that holds it. */
export interface Lease {
  /** Takes the named lease for `ttlMs`, or answers `false` when another process holds it. A holder that asks again still holds. */
  acquire(name: string, ttlMs: number): Promise<boolean>
  /** Extends it. `false` when it is no longer this process's. */
  renew(name: string, ttlMs: number): Promise<boolean>
  /** Gives it up. Does nothing when this process no longer holds it. */
  release(name: string): Promise<void>
}

/** Remembers when a schedule's last completed turn started, so that its interval survives a restart. */
export interface ScheduleMemory {
  /** When the named schedule's last completed turn started, in wall milliseconds, or `null` when none has. Its signal aborts when the schedule ends or the read runs out of time. */
  read(name: string, signal: AbortSignal): Promise<number | null>
  /**
   * Records it. `replaces` is the value this schedule last read or wrote under the name, exactly as it was, or `null` when it knows of none:
   * a memory that can compare writes over that value and over no later start; one that cannot simply writes.
   * Not given a signal: the schedule waits for it, to its bound.
   */
  write(name: string, startedAt: number, replaces: number | null): Promise<void>
}
