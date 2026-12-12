import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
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
