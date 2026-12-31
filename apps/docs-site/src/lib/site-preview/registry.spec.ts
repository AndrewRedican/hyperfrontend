import type { ReviewRecord } from './registry'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { endBuildTurn, processAlive, recordReview, releaseReview, reviewName, runningReviews, takeBuildTurn } from './registry'

let directory = ''

beforeEach(() => {
  directory = join(mkdtempSync(join(tmpdir(), 'site-preview-')), 'running')
})

afterEach(() => {
  rmSync(join(directory, '..'), { recursive: true, force: true })
})

/**
 * A record of a running review.
 *
 * @param name - What the review is listed and stopped by
 * @param pid - Its process
 * @param ports - Its ports
 * @returns A built review's record, opened at its first port
 */
const review = (name: string, pid: number, ports: number[]): ReviewRecord => ({
  name,
  pid,
  mode: 'built',
  ports,
  url: `http://localhost:${ports[0]}/`,
  startedAt: '2026-12-31T00:00:00.000Z',
})

const alive = (pid: number): boolean => pid < 100

describe('processAlive', () => {
  it('finds this process running', () => {
    expect(processAlive(process.pid)).toBe(true)
  })

  it('finds a process id nothing holds not running', () => {
    expect(processAlive(2 ** 22 + 1)).toBe(false)
  })
})

describe('reviewName', () => {
  it.each(['3200', 'agent-08.built_1'])('takes %s', (name) => {
    expect(reviewName(name)).toBe(name)
  })

  it.each(['../x', 'a/b', '.hidden', ''])('refuses %j', (name) => {
    expect(() => reviewName(name)).toThrow('A review name keeps to')
  })
})

describe('runningReviews', () => {
  it('lists nothing before any review recorded itself', () => {
    expect(runningReviews(directory, alive)).toEqual([])
  })

  it('lists the running reviews by name', () => {
    recordReview(directory, review('b', 2, [3300]), alive)
    recordReview(directory, review('a', 1, [3200]), alive)
    expect(runningReviews(directory, alive).map((record) => record.name)).toEqual(['a', 'b'])
  })

  it('removes the record of a review whose process is gone', () => {
    recordReview(directory, review('gone', 500, [3200]), () => true)
    runningReviews(directory, alive)
    expect(readdirSync(directory)).toEqual([])
  })

  it('removes a record that cannot be read', () => {
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'torn.json'), '{')
    runningReviews(directory, alive)
    expect(existsSync(join(directory, 'torn.json'))).toBe(false)
  })
})

describe('recordReview', () => {
  it('refuses a name a running review has', () => {
    recordReview(directory, review('a', 1, [3200]), alive)
    expect(() => recordReview(directory, review('a', 2, [3300]), alive)).toThrow(
      'A review named a is running at http://localhost:3200/ (process 1)'
    )
  })

  it('refuses a port a running review listens on, naming that review', () => {
    recordReview(directory, review('a', 1, [3200, 3201]), alive)
    expect(() => recordReview(directory, review('b', 2, [3201]), alive)).toThrow('The review a (process 1) listens on 3200, 3201')
  })

  it('takes the name of a review whose process is gone', () => {
    recordReview(directory, review('a', 500, [3200]), () => true)
    recordReview(directory, review('a', 2, [3200]), alive)
    expect(runningReviews(directory, alive)).toEqual([review('a', 2, [3200])])
  })
})

describe('releaseReview', () => {
  it('removes the record of the process that wrote it', () => {
    recordReview(directory, review('a', 1, [3200]), alive)
    releaseReview(directory, 'a', 1)
    expect(readdirSync(directory)).toEqual([])
  })

  it('leaves the record another process wrote under the name', () => {
    recordReview(directory, review('a', 1, [3200]), alive)
    releaseReview(directory, 'a', 2)
    expect(readdirSync(directory)).toEqual(['a.json'])
  })

  it('does nothing for a name without a record', () => {
    expect(() => releaseReview(directory, 'none', 1)).not.toThrow()
  })

  it('removes a record that cannot be read', () => {
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'torn.json'), '{')
    releaseReview(directory, 'torn', 1)
    expect(readdirSync(directory)).toEqual([])
  })
})

describe('takeBuildTurn', () => {
  const turn = (): string => {
    mkdirSync(directory, { recursive: true })
    return join(directory, 'build.lock')
  }

  it('takes a turn nobody holds', () => {
    expect(takeBuildTurn(turn(), 1, alive)).toBeNull()
  })

  it('answers the running process that holds the turn', () => {
    const path = turn()
    takeBuildTurn(path, 1, alive)
    expect(takeBuildTurn(path, 2, alive)).toBe(1)
  })

  it('takes the turn again for the process that holds it', () => {
    const path = turn()
    takeBuildTurn(path, 1, alive)
    expect(takeBuildTurn(path, 1, alive)).toBeNull()
  })

  it('takes over a turn whose holder is gone', () => {
    const path = turn()
    takeBuildTurn(path, 500, alive)
    expect(takeBuildTurn(path, 2, alive)).toBeNull()
  })

  it('takes over a turn whose file names no process', () => {
    const path = turn()
    writeFileSync(path, 'x')
    expect(takeBuildTurn(path, 2, alive)).toBeNull()
  })

  it('passes on a failure other than a held turn', () => {
    expect(() => takeBuildTurn(join(directory, 'missing', 'build.lock'), 1, alive)).toThrow('ENOENT')
  })
})

describe('endBuildTurn', () => {
  it('gives up the turn its process holds', () => {
    mkdirSync(directory, { recursive: true })
    const path = join(directory, 'build.lock')
    takeBuildTurn(path, 1, alive)
    endBuildTurn(path, 1)
    expect(existsSync(path)).toBe(false)
  })

  it('leaves a turn another process holds', () => {
    mkdirSync(directory, { recursive: true })
    const path = join(directory, 'build.lock')
    takeBuildTurn(path, 1, alive)
    endBuildTurn(path, 2)
    expect(existsSync(path)).toBe(true)
  })
})
