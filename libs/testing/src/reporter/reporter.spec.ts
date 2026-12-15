import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { createTempDir } from '../fs/temp-dir'
import { NEAR_LIMIT_VAR, READER_VAR, writeStatement } from '../lib/near-limit'
import hfReporter, { describeProcessEnd } from './index'

/**
 * Runs the reporter over a fixed event stream and returns everything it printed.
 *
 * @param events - The events to feed it, as the test runner would.
 * @returns The rendered output.
 */
async function render(events: { type: string; data: unknown }[]): Promise<string> {
  const source = (async function* stream() {
    for (const event of events) yield event
  })()

  let output = ''
  for await (const chunk of hfReporter(source)) output += chunk
  return output
}

const PASSED = { type: 'test:pass', data: { name: 'a passing test', nesting: 0, testNumber: 1, details: { duration_ms: 1 } } }
const COVERAGE = {
  type: 'test:coverage',
  data: {
    summary: {
      files: [{ path: '/workspace/src/a.ts', lines: [], branches: [], functions: [] }],
      totals: {},
      workingDirectory: '/workspace',
    },
  },
}

/**
 * Builds the failure of a file-level entry, as the test runner reports one.
 *
 * @param error - What the runner attached to the failure.
 * @returns The event.
 */
function failed(error: object): { type: string; data: unknown } {
  return {
    type: 'test:fail',
    data: { name: 'src/a.spec.ts', nesting: 0, testNumber: 1, details: { duration_ms: 1, error: { code: 'ERR_TEST_FAILURE', ...error } } },
  }
}

describe('describeProcessEnd', () => {
  it('names a code a program exits with as it is', () => {
    assert.equal(describeProcessEnd(1, null), 'its process exited with code 1')
  })

  it('adds the hexadecimal reading of a code the operating system assigned', () => {
    assert.equal(describeProcessEnd(3221225477, null), 'its process exited with code 3221225477 (0xC0000005)')
  })

  it('names the signal that ended the process', () => {
    assert.equal(describeProcessEnd(null, 'SIGKILL'), 'its process was ended by SIGKILL')
  })
})

describe('hfReporter', () => {
  it('renders the tests the run reported', async () => {
    assert.equal((await render([PASSED])).includes('a passing test'), true)
  })

  it('holds back Node coverage summary', async () => {
    assert.equal((await render([PASSED, COVERAGE])).includes('src/a.ts'), false)
  })

  it('adds the exit code to the failure of a spec file whose process ended badly after its tests', async () => {
    const output = await render([failed({ failureType: 'testCodeFailure', cause: 'test failed', exitCode: 3221225477, signal: null })])
    assert.equal(output.includes('test failed: its process exited with code 3221225477 (0xC0000005)'), true)
  })

  it('adds the signal to the failure of a spec file whose process was ended by one', async () => {
    const output = await render([failed({ failureType: 'testCodeFailure', cause: 'test failed', exitCode: null, signal: 'SIGKILL' })])
    assert.equal(output.includes('test failed: its process was ended by SIGKILL'), true)
  })

  it('leaves the failure of a test alone', async () => {
    const output = await render([failed({ failureType: 'testCodeFailure', cause: 'expected 1 to be 2' })])
    assert.equal(output.includes('its process'), false)
  })

  it('leaves the failure of a file whose own tests failed alone', async () => {
    const output = await render([failed({ failureType: 'subtestsFailed', cause: 'test failed', exitCode: 1, signal: null })])
    assert.equal(output.includes('its process'), false)
  })

  it('leaves a failure that carries no error alone', async () => {
    const output = await render([
      { type: 'test:fail', data: { name: 'src/a.spec.ts', nesting: 0, testNumber: 1, details: { duration_ms: 1 } } },
    ])
    assert.equal(output.includes('its process'), false)
  })

  it('renders nothing for a run with no events', async () => {
    assert.equal(await render([]), '')
  })
})

describe('hfReporter handed the limits of a run', () => {
  const SLOW = {
    type: 'test:pass',
    data: { name: 'a slow test', nesting: 0, testNumber: 1, entryFile: resolve('src/slow.spec.ts'), details: { duration_ms: 9_000 } },
  }
  const inherited = [NEAR_LIMIT_VAR, READER_VAR].map((name) => ({ name, value: process.env[name] }))
  let reportPath = ''

  beforeEach(() => {
    reportPath = createTempDir({ prefix: 'hf-reporter-' }).resolve('near-limit.node.json')
    process.env[NEAR_LIMIT_VAR] = JSON.stringify({ share: 0.8, testTimeout: 10_000, fileTimeout: null, reportPath })
  })

  afterEach(() => {
    for (const { name, value } of inherited) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })

  it('ends the output with what passed close to its limit', async () => {
    assert.match(await render([SLOW]), /passed above 80% of a time limit: 1\n {2}src\/slow\.spec\.ts.*: 9\.0 s of 10\.0 s \(90%\)\n$/)
  })

  it('writes what passed close to its limit where the runner gathers it', async () => {
    await render([SLOW])
    assert.deepEqual(
      (JSON.parse(readFileSync(reportPath, 'utf8')) as { durationMs: number }[]).map(({ durationMs }) => durationMs),
      [9_000]
    )
  })

  it('says nothing about limits when nothing came close', async () => {
    assert.equal((await render([PASSED])).includes('time limit'), false)
  })

  it('keeps what a test says about itself out of the output', async () => {
    const stated = { type: 'test:diagnostic', data: { message: writeStatement({ limitMs: 60_000 }), nesting: 0 } }
    assert.equal((await render([PASSED, stated])).includes('hf:test'), false)
  })
})
