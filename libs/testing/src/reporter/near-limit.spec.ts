import type { NearLimit } from '../runner/near-limit'
import type { TimedEvent, TimedEventData } from './near-limit'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { writeStatement } from '../lib/near-limit'
import { readNearLimits, renderNearLimits } from './near-limit'

const SPEC = join('src', 'server.spec.ts')
const LIMITS = { share: 0.8, testTimeout: 10_000, fileTimeout: 100_000, reportPath: 'unused.json' }

/**
 * Follows a fixed event stream and returns what it found close to a limit.
 *
 * @param events - The events, as the test runner would report them.
 * @param limits - What to change in the limits of the run.
 * @returns The entries.
 */
function read(events: readonly TimedEvent[], limits: Partial<typeof LIMITS> | { fileTimeout: null } = {}): NearLimit[] {
  const reader = readNearLimits({ ...LIMITS, ...limits })
  for (const event of events) reader.read(event)
  return reader.entries()
}

/**
 * Builds the event of a test that passed.
 *
 * @param name - Its title.
 * @param milliseconds - How long it took.
 * @param data - What else the event carries.
 * @returns The event.
 */
function passed(name: string, milliseconds: number, data: TimedEventData = {}): TimedEvent {
  return {
    type: 'test:pass',
    data: { name, nesting: 0, file: resolve(SPEC), entryFile: resolve(SPEC), details: { duration_ms: milliseconds }, ...data },
  }
}

/**
 * Builds the event of a spec file whose process ended.
 *
 * @param milliseconds - How long the process lived.
 * @param succeeded - Whether everything in it passed.
 * @returns The event.
 */
function ended(milliseconds: number, succeeded = true): TimedEvent {
  return {
    type: 'test:complete',
    data: { name: SPEC, nesting: 0, file: resolve(SPEC), details: { duration_ms: milliseconds, passed: succeeded } },
  }
}

const ownLimit = (milliseconds: number): TimedEvent => ({
  type: 'test:diagnostic',
  data: { message: writeStatement({ limitMs: milliseconds }) },
})

describe('readNearLimits', () => {
  it('keeps a test that passed above the share of the limit of the run', () => {
    assert.deepEqual(read([passed('answers', 8_001)]), [
      { file: 'src/server.spec.ts', test: 'answers', durationMs: 8_001, limitMs: 10_000 },
    ])
  })

  it('leaves out a test at the share', () => {
    assert.deepEqual(read([passed('answers', 8_000)]), [])
  })

  it('names a test by the suites that hold it', () => {
    const start = (name: string, nesting: number): TimedEvent => ({ type: 'test:start', data: { name, nesting } })
    const events = [
      start('client', 0),
      start('connects', 1),
      start('server', 0),
      start('under load', 1),
      start('answers', 2),
      passed('answers', 9_000, { nesting: 2 }),
    ]
    assert.deepEqual(
      read(events).map(({ test }) => test),
      ['server > under load > answers']
    )
  })

  it('names the spec file that ran a test declared in another file', () => {
    const entry = passed('answers', 9_000, { file: resolve('src/shared-suite.ts'), entryFile: resolve(SPEC) })
    assert.deepEqual(
      read([entry]).map(({ file }) => file),
      ['src/server.spec.ts']
    )
  })

  it('measures a test against the limit it states', () => {
    assert.deepEqual(
      read([passed('quick', 1_900), ownLimit(2_000), passed('patient', 9_000), ownLimit(60_000)]).map(({ test }) => test),
      ['quick']
    )
  })

  it('does not give the limit of a failed test to the test before it', () => {
    const failure: TimedEvent = { type: 'test:fail', data: { name: 'fails', nesting: 0, file: resolve(SPEC), details: { duration_ms: 1 } } }
    assert.deepEqual(read([passed('answers', 1_900), failure, ownLimit(2_000)]), [])
  })

  it('leaves out a failed test, a skipped one and a suite', () => {
    const events = [
      { ...passed('fails', 9_900), type: 'test:fail' },
      passed('skipped', 9_900, { skip: true }),
      passed('suite', 9_900, { details: { duration_ms: 9_900, type: 'suite' } }),
    ]
    assert.deepEqual(read(events), [])
  })

  it('keeps a spec file whose process lived above the share of its limit', () => {
    assert.deepEqual(read([ended(90_000)]), [{ file: 'src/server.spec.ts', test: null, durationMs: 90_000, limitMs: 100_000 }])
  })

  it('leaves out a spec file that failed', () => {
    assert.deepEqual(read([ended(90_000, false)]), [])
  })

  it('leaves spec files alone when the project gives them no limit', () => {
    assert.deepEqual(read([ended(90_000)], { fileTimeout: null }), [])
  })

  it('does not take a spec file that declares no test for a test', () => {
    assert.deepEqual(read([passed(SPEC, 9_900)]), [])
  })

  it('puts what came closest to its limit first', () => {
    assert.deepEqual(
      read([passed('close', 8_500), ended(99_000), passed('closer', 9_500)]).map(({ test }) => test),
      [null, 'closer', 'close']
    )
  })

  it('answers that every event but a stated limit is for the output', () => {
    const reader = readNearLimits(LIMITS)
    const events: TimedEvent[] = [
      passed('answers', 1),
      { type: 'test:diagnostic', data: { message: 'tests 1' } },
      { type: 'test:watch:drained' },
    ]
    assert.deepEqual(
      [...events, ownLimit(1)].filter((event) => !reader.read(event)),
      [ownLimit(1)]
    )
  })
})

describe('readNearLimits on the events of Node.js 22', () => {
  // note: recorded from Node.js 22.24.0, which names the file a test is declared in and carries no entryFile
  const HELPER = resolve('src/shared-suite.mjs')
  const start: TimedEvent = { type: 'test:start', data: { name: 'answers', nesting: 0, file: HELPER } }
  const pass = (declaredIn: string): TimedEvent => ({
    type: 'test:pass',
    data: { name: 'answers', nesting: 0, details: { duration_ms: 9_000.259644, type: 'test' }, file: declaredIn },
  })
  const says: TimedEvent = {
    type: 'test:diagnostic',
    data: { message: writeStatement({ file: resolve(SPEC) }), nesting: 0, file: HELPER },
  }

  it('names the spec file a test says it ran in', () => {
    assert.deepEqual(read([start, pass(HELPER), says, ended(9_100)]), [
      { file: 'src/server.spec.ts', test: 'answers', durationMs: 9_000, limitMs: 10_000 },
    ])
  })

  it('names the file that declares a test when it is a spec file of the run', () => {
    assert.deepEqual(
      read([start, pass(resolve(SPEC)), ended(9_100)]).map(({ file }) => file),
      ['src/server.spec.ts']
    )
  })

  it('names no file for a test of a shared module that does not say where it ran', () => {
    assert.deepEqual(
      read([start, pass(HELPER), ended(9_100)]).map(({ file }) => file),
      [null]
    )
  })
})

describe('renderNearLimits', () => {
  const FILE: NearLimit = { file: 'src/server.spec.ts', test: null, durationMs: 271_400, limitMs: 300_000 }

  it('prints nothing when nothing came close', () => {
    assert.equal(renderNearLimits([], 0.8), '')
  })

  it('prints each entry with its time, its limit and the part it took', () => {
    const test: NearLimit = { file: 'src/client.spec.ts', test: 'client > connects', durationMs: 8_500, limitMs: 10_000 }
    assert.equal(
      renderNearLimits([FILE, test], 0.8),
      [
        'passed above 80% of a time limit: 2',
        '  src/server.spec.ts: 271.4 s of 300.0 s (90%)',
        '  src/client.spec.ts > client > connects: 8.5 s of 10.0 s (85%)',
        '',
      ].join('\n')
    )
  })

  it('prints the test alone when its spec file is not known', () => {
    assert.match(
      renderNearLimits([{ file: null, test: 'client > connects', durationMs: 8_500, limitMs: 10_000 }], 0.8),
      /^ {2}client > connects: 8\.5 s of 10\.0 s \(85%\)$/m
    )
  })

  it('counts the entries past the twentieth instead of printing them', () => {
    assert.deepEqual(
      renderNearLimits(
        Array.from({ length: 23 }, () => FILE),
        0.8
      )
        .trimEnd()
        .split(/\r?\n/)
        .slice(-2),
      ['  src/server.spec.ts: 271.4 s of 300.0 s (90%)', '  and 3 more']
    )
  })
})
