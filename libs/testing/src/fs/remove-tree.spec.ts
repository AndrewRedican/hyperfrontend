import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { removeTree, removeWhenReleased, waitWithoutYielding } from './remove-tree'

/**
 * Builds an error as the file system throws one.
 *
 * @param code - The error's code.
 * @returns The error.
 */
function failure(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code })
}

/**
 * Builds a removal that fails a number of times before it succeeds, and records its waits.
 *
 * @param failures - The errors of the first tries, in order.
 * @returns The steps, and a record of what was asked of them.
 */
function heldRemoval(failures: readonly Error[]): {
  steps: Parameters<typeof removeWhenReleased>[0]
  tries: () => number
  waits: number[]
} {
  const waits: number[] = []
  let tries = 0
  return {
    steps: {
      remove: () => {
        const error = failures[tries]
        tries += 1
        if (error !== undefined) throw error
      },
      pause: (ms) => void waits.push(ms),
    },
    tries: () => tries,
    waits,
  }
}

describe('removeWhenReleased', () => {
  it('removes at the first try, without a wait, when nothing holds the tree', () => {
    const removal = heldRemoval([])
    removeWhenReleased(removal.steps)
    assert.deepEqual({ tries: removal.tries(), waits: removal.waits }, { tries: 1, waits: [] })
  })

  for (const code of ['EPERM', 'EBUSY', 'ENOTEMPTY']) {
    it(`waits and tries again while the removal fails with ${code}`, () => {
      const removal = heldRemoval([failure(code), failure(code)])
      removeWhenReleased(removal.steps)
      assert.deepEqual({ tries: removal.tries(), waits: removal.waits }, { tries: 3, waits: [100, 100] })
    })
  }

  it('throws the last error once twenty tries are used up, having waited nineteen times', () => {
    const removal = heldRemoval(Array.from({ length: 25 }, () => failure('EPERM')))
    const thrown = (() => {
      try {
        removeWhenReleased(removal.steps)
        return null
      } catch (error) {
        return (error as Error).message
      }
    })()
    assert.deepEqual(
      { thrown, tries: removal.tries(), waits: removal.waits.length },
      { thrown: 'EPERM (still held after 20 tries over 1900 ms)', tries: 20, waits: 19 }
    )
  })

  it('throws at once for an error that is not about a held tree', () => {
    const removal = heldRemoval([failure('EACCES')])
    assert.throws(() => removeWhenReleased(removal.steps), { code: 'EACCES' })
  })

  it('throws at once for an error that carries no code', () => {
    const removal = heldRemoval([new Error('no code')])
    assert.throws(() => removeWhenReleased(removal.steps), { message: 'no code' })
  })
})

describe('waitWithoutYielding', () => {
  it('returns only after the time asked for', () => {
    const before = performance.now()
    waitWithoutYielding(30)
    assert.ok(performance.now() - before >= 25)
  })
})

describe('removeTree', () => {
  it('deletes a directory and what it holds', () => {
    const directory = mkdtempSync(join(tmpdir(), 'hf-remove-tree-'))
    writeFileSync(join(directory, 'file.txt'), 'x')
    removeTree(directory)
    assert.equal(existsSync(directory), false)
  })

  it('takes a directory that is not there for removed', () => {
    assert.doesNotThrow(() => removeTree(join(tmpdir(), 'hf-remove-tree-never-made')))
  })
})
