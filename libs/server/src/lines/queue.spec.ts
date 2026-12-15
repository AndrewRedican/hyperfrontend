import { describe, expect, it } from '@hyperfrontend/testing'
import { batchBody, lineQueue, LONGEST_LINE, MOST_BYTES } from './queue'

/**
 * Reads the lines of a body.
 *
 * @param body - The JSON text.
 * @returns The text of each line.
 */
const linesOf = (body: string): string[] => (JSON.parse(body) as { lines: { line: string }[] }).lines.map(({ line }) => line)

describe('lineQueue', () => {
  it('writes the body the store takes', () => {
    const queue = lineQueue(10)
    queue.add(7, 'a "b"')
    queue.add(8, 'c')
    expect(JSON.parse(batchBody(queue.take()))).toEqual({
      schema: 1,
      lines: [
        { at: 7, line: 'a "b"' },
        { at: 8, line: 'c' },
      ],
    })
  })

  it('gives at most 500 lines at once', () => {
    const queue = lineQueue(1000)
    Array.from({ length: 501 }, (_, index) => queue.add(index, 'a'))
    const taken = queue.take().length
    expect({ taken, left: queue.size() }).toEqual({ taken: 500, left: 1 })
  })

  it('fills a body to its bound in bytes and never past it, whatever the lines are made of', () => {
    const queue = lineQueue(1000)
    Array.from({ length: 60 }, (_, index) => queue.add(index, '\u0001'.repeat(LONGEST_LINE)))
    const sizes = [queue.take(), queue.take()].map((batch) => ({
      lines: batch.length,
      fits: Buffer.byteLength(batchBody(batch)) <= MOST_BYTES,
    }))
    expect(sizes).toEqual([
      { lines: 5, fits: true },
      { lines: 5, fits: true },
    ])
  })

  it('drops the oldest lines past its count and says so', () => {
    const queue = lineQueue(2)
    const dropped = ['a', 'b', 'c'].map((line, at) => queue.add(at, line))
    expect({ dropped, lines: linesOf(batchBody(queue.take())) }).toEqual({ dropped: [false, false, true], lines: ['b', 'c'] })
  })

  it('drops the oldest lines past 4 MiB, whatever their count', () => {
    const queue = lineQueue(100000)
    Array.from({ length: 600 }, (_, index) => queue.add(index, 'a'.repeat(LONGEST_LINE)))
    expect(queue.size()).toBe(510)
  })

  it('puts a batch back ahead of what was queued since', () => {
    const queue = lineQueue(10)
    queue.add(1, 'a')
    const batch = queue.take()
    queue.add(2, 'b')
    const dropped = queue.giveBack(batch)
    expect({ dropped, lines: linesOf(batchBody(queue.take())) }).toEqual({ dropped: false, lines: ['a', 'b'] })
  })

  it('drops the oldest of a batch put back into a full queue', () => {
    const queue = lineQueue(2)
    queue.add(1, 'a')
    queue.add(2, 'b')
    const batch = queue.take()
    queue.add(3, 'c')
    const dropped = queue.giveBack(batch)
    expect({ dropped, lines: linesOf(batchBody(queue.take())) }).toEqual({ dropped: true, lines: ['b', 'c'] })
  })
})
