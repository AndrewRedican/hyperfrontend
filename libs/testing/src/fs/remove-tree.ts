import { rmSync } from 'node:fs'

// note: The codes a removal fails with while another process still holds a handle inside the tree. Windows answers one for a moment after a child that worked there has ended.
const HELD_CODES: readonly string[] = ['EPERM', 'EBUSY', 'ENOTEMPTY']

// note: How often the removal of a held tree is tried, and how long each wait between two tries is: two seconds in all.
const ATTEMPTS = 20
const WAIT_MS = 100

/**
 * The two things a removal does, so a spec can stand in for the file system and the wait.
 */
export type RemovalSteps = {
  /** Removes the tree, throwing an error with a `code` when it cannot. */
  remove: () => void
  /** Waits a number of milliseconds before the next try. */
  pause: (ms: number) => void
}

/**
 * Tries a removal again, after a wait, while it fails because something still holds a handle
 * inside the tree, and gives up after twenty tries.
 *
 * The `maxRetries` of `rmSync` does not serve here: it never retries the error Windows answers
 * for a directory another process has open, and the wait it makes between two tries rounds
 * down to nothing.
 *
 * @param steps - How the tree is removed and how a wait is made.
 * @throws {Error} The removal's own error, when it is not about a held tree or the tries are used up.
 * @example A removal that succeeds once the other process has let go
 * ```ts
 * removeWhenReleased({
 *   remove: () => rmSync(directory, { recursive: true, force: true }),
 *   pause: waitWithoutYielding,
 * })
 * ```
 */
export function removeWhenReleased(steps: RemovalSteps): void {
  for (let attempt = 1; ; attempt += 1) {
    try {
      steps.remove()
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === undefined || !HELD_CODES.includes(code)) throw error
      if (attempt === ATTEMPTS) {
        // why: the code alone reads as a first-try failure, and whoever reads it needs to know the wait was made
        ;(error as Error).message += ` (still held after ${ATTEMPTS} tries over ${(ATTEMPTS - 1) * WAIT_MS} ms)`
        throw error
      }
      steps.pause(WAIT_MS)
    }
  }
}

/**
 * Waits without yielding to the event loop, since the hooks and the handles that remove a
 * directory are synchronous. What the wait is for happens in other processes, so nothing in
 * this one is held up by it.
 *
 * @param ms - How long to wait, in milliseconds.
 * @example Giving another process a tenth of a second
 * ```ts
 * waitWithoutYielding(100)
 * ```
 */
export function waitWithoutYielding(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * Deletes a directory tree, waiting up to two seconds while another process still holds a
 * handle inside it. A tree that is not there is no error.
 *
 * @param path - The directory to delete.
 * @example Removing what a spec made, after a child that worked inside it was ended
 * ```ts
 * child.kill()
 * removeTree(directory)
 * ```
 */
export function removeTree(path: string): void {
  removeWhenReleased({ remove: () => rmSync(path, { recursive: true, force: true }), pause: waitWithoutYielding })
}
