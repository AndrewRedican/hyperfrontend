import type { Mock } from '@hyperfrontend/testing'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { LOCK_FILE, withLock } from './lock'

jest.mock('node:fs', () => ({
  ...jest.requireActual<typeof import('node:fs')>('node:fs'),
  rmSync: jest.fn(),
}))

const directory = useTempDir({ prefix: 'lock-held-' })

/** A pid no process is likely to hold. */
const DEAD_PID = 1073741823

/**
 * Leaves a dead holder's lock in the directory and has its removal fail a number of times before it goes through, the way Windows
 * answers for a file another process is still releasing.
 *
 * @param code - The code each failed removal carries
 * @param failures - How many removals fail before one goes through
 */
function holdLock(code: string, failures: number): void {
  const path = join(directory.path, LOCK_FILE)
  const actual = jest.requireActual<typeof import('node:fs')>('node:fs')
  let left = failures
  writeFileSync(path, `${DEAD_PID}\n`)
  ;(rmSync as unknown as Mock).mockImplementation((target: string, options?: object) => {
    if (target !== path || left === 0) return actual.rmSync(target, options)
    left -= 1
    throw Object.assign(new Error(`${code}: operation not permitted, rm '${path}'`), { code })
  })
}

describe('withLock on a stale lock another process still has its hands on', () => {
  it.each(['EPERM', 'EBUSY'])('waits and takes the lock once a removal that failed with %s goes through', (code) => {
    holdLock(code, 3)
    expect(withLock(directory.path, () => 'taken', { timeoutMs: 5000, pollMs: 5 })).toBe('taken')
  })

  it('gives up at the timeout while the removal keeps failing', () => {
    holdLock('EPERM', Infinity)
    expect(() => withLock(directory.path, () => 'never', { timeoutMs: 60, pollMs: 10 })).toThrow('locked by another process')
  })

  it('fails at once on a removal refused for another reason', () => {
    holdLock('EACCES', Infinity)
    expect(() => withLock(directory.path, () => 'never', { timeoutMs: 5000, pollMs: 10 })).toThrow('EACCES')
  })
})
