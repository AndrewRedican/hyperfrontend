import type { TempDir } from '../fs/temp-dir'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createTempDir } from '../fs/temp-dir'
import { FILE_TIMEOUT_VAR, registerFileTimeout, renderFileTimeoutReport } from './file-timeout'

const WORKSPACE_ROOT = process.env['HF_TEST_WORKSPACE_ROOT'] ?? process.cwd()
const PACKAGE_SRC = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOOKS_URL = pathToFileURL(join(PACKAGE_SRC, 'hooks', 'index.ts')).href
const REPORTER_URL = pathToFileURL(join(PACKAGE_SRC, 'reporter', 'index.ts')).href

/**
 * What starts every line of a report.
 */
const TAG = '[file timeout]'

/**
 * Spec files that never end by themselves, each for its own reason, and the thread the blocked one starts first.
 */
const NEVER_ENDING = {
  'child.spec.ts': `import { spawn } from 'node:child_process'
import { describe, it } from 'node:test'

describe('a suite', () => {
  it('leaves nothing', () => {})

  it('keeps a child', () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' })
    process.on('exit', () => child.kill())
  })

  it('runs after it', () => {})
})
`,
  'listener.spec.ts': `import { createServer } from 'node:net'
import { it } from 'node:test'

it('keeps a listener', async () => {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
})

it('waits for a connection', () => new Promise(() => {}))
`,
  'blocked.spec.ts': `import { it } from 'node:test'
import { Worker } from 'node:worker_threads'

it('blocks its thread', async () => {
  const worker = new Worker(new URL('./idle.mjs', import.meta.url))
  await new Promise((resolve) => worker.once('online', resolve))
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000)
})
`,
  'idle.mjs': 'setInterval(() => {}, 1000)\n',
}

/**
 * The files one run takes one at a time: together they last longer than the limit they run under, and each ends far inside it, so starting a process late on a loaded machine cannot push a file past the limit.
 */
const SEQUENCE = ['first.spec.ts', 'second.spec.ts', 'third.spec.ts', 'fourth.spec.ts']

/** How long each file of the sequence lasts, in milliseconds. */
const SEQUENCE_FILE_MS = 2000

/** The limit the sequence runs under, in milliseconds: less than its four files together, five seconds more than one of them. */
const SEQUENCE_LIMIT_MS = 7000

/**
 * Spec files that end by themselves, and a script that is not a spec file at all.
 */
const ENDING = {
  'passing.spec.ts': `import { it } from 'node:test'

it('ends by itself', () => {})
`,
  ...Object.fromEntries(
    SEQUENCE.map((name) => [
      name,
      `import { it } from 'node:test'

it('takes a while', async () => {
  await new Promise((resolve) => setTimeout(resolve, ${SEQUENCE_FILE_MS}))
})
`,
    ])
  ),
  'plain.mjs': 'setTimeout(() => {}, 1000)\n',
}

/**
 * How a child ended and everything it printed.
 */
type Finished = {
  /** The exit code, or null when a signal ended it. */
  status: number | null
  /** Standard output followed by standard error. */
  output: string
}

/**
 * Starts Node with the hooks preloaded and a limit declared, as the runner starts a run.
 *
 * @param cwd - The directory the child runs from.
 * @param limit - The value of the limit variable.
 * @param args - What follows the preload on the command line.
 * @returns How the child ended and what it printed.
 */
function runNode(cwd: string, limit: string, args: string[]): Promise<Finished> {
  const env = { ...process.env, HF_TEST_WORKSPACE_ROOT: WORKSPACE_ROOT, [FILE_TIMEOUT_VAR]: limit }
  // why: Node marks its own test children with this, and a child that inherits it refuses to run any files at all.
  delete env['NODE_TEST_CONTEXT']

  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', HOOKS_URL, ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk))
    child.on('close', (status) => resolve({ status, output: Buffer.concat([...stdout, ...stderr]).toString('utf8') }))
  })
}

/**
 * Runs spec files on Node's test runner through the package's reporter, with a limit declared.
 *
 * @param cwd - The directory holding the spec files.
 * @param limit - The value of the limit variable.
 * @param args - Further runner arguments, then the spec files.
 * @returns How the run ended and what it printed.
 */
function runSpecs(cwd: string, limit: string, args: string[]): Promise<Finished> {
  return runNode(cwd, limit, ['--test', `--test-reporter=${REPORTER_URL}`, '--test-reporter-destination=stdout', ...args])
}

/**
 * Picks the lines one spec file's process reported, each without its tag.
 *
 * @param output - Everything a run printed.
 * @param name - The spec file's name.
 * @returns The line naming the file and the tagged lines that follow it.
 */
function reportOf(output: string, name: string): string[] {
  const lines = output.split(/\r?\n/)
  const report = lines.slice(lines.findIndex((line) => line.includes(`${name} was still alive after`)))
  return report
    .slice(
      0,
      report.findIndex((line) => !line.startsWith(TAG))
    )
    .map((line) => line.slice(TAG.length + 1))
}

describe('renderFileTimeoutReport', () => {
  it('names the file, the last test, what is held and the tests that ended with something held', () => {
    assert.equal(
      renderFileTimeoutReport({
        file: '/repo/src/server.spec.ts',
        limit: 180_000,
        lastTest: 'server > closes',
        running: false,
        held: ['TCPServerWrap', 'Timeout'],
        left: ['server > answers: TCPServerWrap', 'server > closes: TCPServerWrap, Timeout'],
      }),
      [
        '[file timeout] /repo/src/server.spec.ts was still alive after 180000 ms and has been ended.',
        '[file timeout] last test started: server > closes (ended)',
        '[file timeout] held now: TCPServerWrap, Timeout',
        '[file timeout] held as each test ended, first the test that began it:',
        '[file timeout]   server > answers: TCPServerWrap',
        '[file timeout]   server > closes: TCPServerWrap, Timeout',
        '',
      ].join('\n')
    )
  })

  it('says the last test was still running', () => {
    assert.match(
      renderFileTimeoutReport({ file: 'a.spec.ts', limit: 1, lastTest: 'waits', running: true, held: [], left: [] }),
      /last test started: waits \(still running\)\n/
    )
  })

  it('says no test had started', () => {
    assert.match(
      renderFileTimeoutReport({ file: 'a.spec.ts', limit: 1, lastTest: undefined, running: false, held: [], left: [] }),
      /last test started: none\n/
    )
  })

  it('says nothing is held when Node names nothing', () => {
    assert.match(
      renderFileTimeoutReport({ file: 'a.spec.ts', limit: 1, lastTest: 'waits', running: true, held: [], left: [] }),
      /held now: nothing Node names\n/
    )
  })

  it('says no test ended with something held', () => {
    assert.match(
      renderFileTimeoutReport({ file: 'a.spec.ts', limit: 1, lastTest: 'waits', running: true, held: ['Timeout'], left: [] }),
      /held as each test ended: nothing Node names\n$/
    )
  })

  it('lists the first twenty tests that ended with something held and counts the rest', () => {
    const left = Array.from({ length: 23 }, (_, index) => `test ${index + 1}: Timeout`)
    assert.match(
      renderFileTimeoutReport({ file: 'a.spec.ts', limit: 1, lastTest: 'test 23', running: false, held: ['Timeout'], left }),
      /\n\[file timeout\] {3}test 20: Timeout\n\[file timeout\] {3}and 3 more\n$/
    )
  })
})

describe('registerFileTimeout', () => {
  it('refuses a limit that is not a number', () => {
    assert.throws(
      () => registerFileTimeout('soon'),
      /^Error: HF_TEST_FILE_TIMEOUT_MS must be a positive whole number of milliseconds, received soon$/
    )
  })

  it('refuses a limit of zero', () => {
    assert.throws(() => registerFileTimeout('0'), /must be a positive whole number of milliseconds, received 0$/)
  })
})

/**
 * Every run the suites below read, started together so the file takes as long as its slowest run.
 */
type Runs = {
  /** The directory the spec files were written to. */
  dir: TempDir
  /** Three files that never end, under a limit of three seconds. */
  neverEnding: Finished
  /** One file that ends at once, under a limit of a minute. */
  passing: Finished
  /** Four files of two seconds each, one at a time, under a limit of seven seconds. */
  sequence: Finished
  /** A script that is not a spec file and lasts a second, under a limit of 200 milliseconds. */
  script: Finished
}

let runs: Runs

/** The time the hook that starts every run is given. */
const HOOK = { timeout: 120_000 }

before(async () => {
  const dir = createTempDir({ prefix: 'hf-file-timeout-', tree: { ...NEVER_ENDING, ...ENDING } })
  const [neverEnding, passing, sequence, script] = await Promise.all([
    runSpecs(dir.path, '3000', ['child.spec.ts', 'listener.spec.ts', 'blocked.spec.ts']),
    runSpecs(dir.path, '60000', ['passing.spec.ts']),
    runSpecs(dir.path, String(SEQUENCE_LIMIT_MS), ['--test-concurrency=1', ...SEQUENCE]),
    runNode(dir.path, '200', ['plain.mjs']),
  ])
  runs = { dir, neverEnding, passing, sequence, script }
  // why: four runs start their processes at once here, which takes many times longer on a loaded runner than the runs themselves
}, HOOK)

after(() => runs.dir.remove())

describe('spec files that outlive their limit', () => {
  it('fail the run instead of holding it', () => {
    assert.equal(runs.neverEnding.status, 1)
  })

  it('are named with the child one keeps and the test that began it', () => {
    const report = reportOf(runs.neverEnding.output, 'child.spec.ts')
    assert.deepEqual(
      {
        ended: report[0]?.endsWith('child.spec.ts was still alive after 3000 ms and has been ended.'),
        lastTest: report[1],
        held: report[2]?.includes('ProcessWrap'),
        heading: report[3],
        began: report[4]?.split(':')[0],
      },
      {
        ended: true,
        lastTest: 'last test started: a suite > runs after it (ended)',
        held: true,
        heading: 'held as each test ended, first the test that began it:',
        began: '  a suite > keeps a child',
      }
    )
  })

  it('are named with the listener one keeps and the test still running in it', () => {
    const report = reportOf(runs.neverEnding.output, 'listener.spec.ts')
    assert.deepEqual(
      { lastTest: report[1], held: report[2]?.includes('TCPServerWrap'), began: report[4]?.split(':')[0] },
      { lastTest: 'last test started: waits for a connection (still running)', held: true, began: '  keeps a listener' }
    )
  })

  it('are named with the test that blocked the thread of one', () => {
    const report = reportOf(runs.neverEnding.output, 'blocked.spec.ts')
    assert.deepEqual(
      {
        blocked: report[0]?.endsWith(
          'blocked.spec.ts was still alive after 3000 ms and has been ended. Its thread did not answer for a further 5000 ms, so it is blocked in a synchronous call.'
        ),
        lastTest: report[1],
      },
      { blocked: true, lastTest: 'last test started: blocks its thread' }
    )
  })

  it('are reported once each, with nothing reported from the thread one of them starts', () => {
    assert.equal(runs.neverEnding.output.split(' was still alive after 3000 ms').length - 1, 3)
  })
})

describe('processes that are within the limit or outside it', () => {
  it('leaves a spec file that ends by itself alone', () => {
    assert.deepEqual(
      { status: runs.passing.status, reported: runs.passing.output.includes('[file timeout]') },
      { status: 0, reported: false }
    )
  })

  it('never bounds the process that runs the files, so a run longer than the limit passes', () => {
    assert.deepEqual(
      { status: runs.sequence.status, reported: runs.sequence.output.includes('[file timeout]') },
      { status: 0, reported: false }
    )
  })

  it('starts nothing in a process Node did not start for a spec file', () => {
    assert.deepEqual(
      { status: runs.script.status, reported: runs.script.output.includes('[file timeout]') },
      { status: 0, reported: false }
    )
  })
})
