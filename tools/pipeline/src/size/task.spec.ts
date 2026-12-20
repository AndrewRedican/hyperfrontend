import type { Fetched, SizeTaskDeps, SizeTaskOptions } from './task'
import { createHash } from 'node:crypto'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { EVERY_ROLE, packageTarball, tarball } from './__test-utils__/tarball'
import { failureLine, runSizeTask } from './task'

/** The sample package's tarball and npm's integrity of it. */
const TARBALL = packageTarball(EVERY_ROLE)
const INTEGRITY = `sha512-${createHash('sha512').update(TARBALL).digest('base64')}`

/** The task's options for the sample version. */
const OPTIONS: SizeTaskOptions = {
  name: '@acme/sample',
  version: '1.2.3',
  projectRoot: 'libs/sample',
  statistics: 'https://stats.test',
  registry: 'https://registry.test',
  afterPublish: false,
}

/** What each address answers, in turn where it is a list; an error rejects. */
type Script = Readonly<Record<string, Fetched | Error | readonly (Fetched | Error)[]>>

/**
 * A JSON answer.
 *
 * @param status - The HTTP status answered.
 * @param body - The document.
 * @returns The answer.
 */
function json(status: number, body: unknown): Fetched {
  return { status, body: Buffer.from(stringify(body)) }
}

/** npm's answer for the sample version. */
const NPM_KNOWS = json(200, { dist: { tarball: 'https://registry.test/sample.tgz', integrity: INTEGRITY } })

/**
 * Stands in for the process: scripted answers, a clock that only counts, and writes kept in memory.
 *
 * @param script - What each address answers.
 * @returns The deps, and what the task asked, slept and wrote.
 */
function standIn(script: Script): {
  readonly deps: SizeTaskDeps
  readonly asked: string[]
  readonly slept: number[]
  readonly written: Record<string, string>
} {
  const asked: string[] = []
  const slept: number[] = []
  const written: Record<string, string> = {}
  const turns: Record<string, number> = {}
  return {
    asked,
    slept,
    written,
    deps: {
      fetch: async (address) => {
        asked.push(address)
        const scripted = script[address]
        const turn = (turns[address] = (turns[address] ?? -1) + 1)
        const answer = Array.isArray(scripted) ? scripted[Math.min(turn, scripted.length - 1)] : scripted
        if (answer === undefined) return { status: 404, body: Buffer.alloc(0) }
        if (answer instanceof Error) throw answer
        return answer as Fetched
      },
      sleep: async (ms) => {
        slept.push(ms)
      },
      write: (path, text) => {
        written[path] = text
      },
    },
  }
}

/** The script of a version statistics holds nothing of and npm knows. */
const MEASURABLE: Script = {
  'https://stats.test/v1/sizes/@acme/sample': json(200, { schema: 1, versions: [] }),
  'https://registry.test/@acme%2fsample/1.2.3': NPM_KNOWS,
  'https://registry.test/sample.tgz': { status: 200, body: TARBALL },
}

describe('runSizeTask', () => {
  it('writes the report and answers its digest', async () => {
    const { deps, written } = standIn(MEASURABLE)
    const line = await runSizeTask(OPTIONS, deps)
    const text = written['dist/size/libs/sample/report.json'] as string
    expect(line).toBe(`size-report ${createHash('sha256').update(text).digest('hex')}`)
  })

  it.each([
    ['a verified report of the current format', { version: '1.2.3', format: ANALYSER_FORMAT, state: 'verified' }],
    ['a failure of the current format', { version: '1.2.3', format: ANALYSER_FORMAT, state: 'failed' }],
  ])('answers size-held where statistics holds %s', async (_, entry) => {
    const { deps } = standIn({ ...MEASURABLE, 'https://stats.test/v1/sizes/@acme/sample': json(200, { schema: 1, versions: [entry] }) })
    expect(await runSizeTask(OPTIONS, deps)).toBe('size-held')
  })

  it.each([
    ['an unverified report', { version: '1.2.3', format: ANALYSER_FORMAT, state: 'unverified' }],
    ['a refused report', { version: '1.2.3', format: ANALYSER_FORMAT, state: 'refused' }],
    ['a report of another version', { version: '1.2.2', format: ANALYSER_FORMAT, state: 'verified' }],
    ['a report with no format', { version: '1.2.3', state: 'verified' }],
  ])('measures where statistics holds only %s', async (_, entry) => {
    const { deps } = standIn({ ...MEASURABLE, 'https://stats.test/v1/sizes/@acme/sample': json(200, { schema: 1, versions: [entry] }) })
    expect(await runSizeTask(OPTIONS, deps)).toMatch(/^size-report /)
  })

  it('measures a package statistics does not track, or answers without versions', async () => {
    const lines = [
      await runSizeTask(OPTIONS, standIn({ ...MEASURABLE, 'https://stats.test/v1/sizes/@acme/sample': json(404, {}) }).deps),
      await runSizeTask(OPTIONS, standIn({ ...MEASURABLE, 'https://stats.test/v1/sizes/@acme/sample': json(200, null) }).deps),
    ]
    expect(lines.map((line) => line.split(' ')[0])).toEqual(['size-report', 'size-report'])
  })

  it('waits for npm every 15 seconds after a publish, up to five minutes', async () => {
    const { deps, slept } = standIn({
      ...MEASURABLE,
      'https://registry.test/@acme%2fsample/1.2.3': [json(404, {}), json(404, {}), NPM_KNOWS],
    })
    const line = await runSizeTask({ ...OPTIONS, afterPublish: true }, deps)
    expect({ line: line.split(' ')[0], slept }).toEqual({ line: 'size-report', slept: [15000, 15000] })
  })

  it('gives up on npm after five minutes', async () => {
    const { deps, slept } = standIn({ ...MEASURABLE, 'https://registry.test/@acme%2fsample/1.2.3': json(404, {}) })
    const line = await runSizeTask({ ...OPTIONS, afterPublish: true }, deps)
    expect({ line, waits: slept.length }).toEqual({ line: failureLine('transient', 'npm does not know @acme/sample@1.2.3'), waits: 20 })
  })

  it.each([
    ['statistics answers an error', { 'https://stats.test/v1/sizes/@acme/sample': json(503, {}) }, 'statistics answered 503'],
    [
      'statistics does not answer',
      { 'https://stats.test/v1/sizes/@acme/sample': createError('refused') },
      'statistics did not answer: Error: refused',
    ],
    [
      'npm does not know the version',
      { 'https://registry.test/@acme%2fsample/1.2.3': json(404, {}) },
      'npm does not know @acme/sample@1.2.3',
    ],
    ['npm answers an error', { 'https://registry.test/@acme%2fsample/1.2.3': json(500, {}) }, 'npm does not know @acme/sample@1.2.3'],
    ['npm does not answer', { 'https://registry.test/@acme%2fsample/1.2.3': createError('reset') }, 'npm did not answer: Error: reset'],
    [
      'the tarball differs from its integrity',
      { 'https://registry.test/sample.tgz': { status: 200, body: Buffer.from('other') } },
      `the tarball npm served does not match ${INTEGRITY}`,
    ],
    [
      'the download fails',
      { 'https://registry.test/sample.tgz': { status: 500, body: TARBALL } },
      `the tarball npm served does not match ${INTEGRITY}`,
    ],
  ] as [string, Script, string][])('answers a transient failure where %s', async (_, change, detail) => {
    expect(await runSizeTask(OPTIONS, standIn({ ...MEASURABLE, ...change }).deps)).toBe(failureLine('transient', detail))
  })

  it('answers an analyser error for a tarball npm vouches for that the analyser cannot read', async () => {
    const broken = packageTarball({ 'index.mjs': '' })
    const integrity = `sha512-${createHash('sha512').update(broken).digest('base64')}`
    const { deps } = standIn({
      ...MEASURABLE,
      'https://registry.test/@acme%2fsample/1.2.3': json(200, { dist: { tarball: 'https://registry.test/sample.tgz', integrity } }),
      'https://registry.test/sample.tgz': { status: 200, body: broken },
    })
    expect(await runSizeTask(OPTIONS, deps)).toBe(failureLine('analyser-error', 'the tarball holds no package.json'))
  })

  it('answers bound-exceeded for a report its check refuses', async () => {
    const odd = tarball([
      { path: 'package/package.json', content: stringify({ name: '@acme/sample', version: '1.2.3' }) },
      { path: `package/${'n'.repeat(520)}.txt`, content: 'x', pax: true },
    ])
    const integrity = `sha512-${createHash('sha512').update(odd).digest('base64')}`
    const { deps } = standIn({
      ...MEASURABLE,
      'https://registry.test/@acme%2fsample/1.2.3': json(200, { dist: { tarball: 'https://registry.test/sample.tgz', integrity } }),
      'https://registry.test/sample.tgz': { status: 200, body: odd },
    })
    expect(await runSizeTask(OPTIONS, deps)).toBe(failureLine('bound-exceeded', 'invalid files[0].path'))
  })
})

describe('failureLine', () => {
  it('writes the detail in base64, control characters as spaces, at most 512 characters', () => {
    const line = failureLine('analyser-error', `a\nb${'✓'.repeat(600)}`)
    expect(Buffer.from(line.split(' ')[2] as string, 'base64').toString('utf8')).toBe(`a b${'✓'.repeat(509)}`)
  })

  it('writes the reason itself where the detail is empty', () => {
    expect(failureLine('transient', '')).toBe(`size-failure transient ${Buffer.from('transient').toString('base64')}`)
  })
})
