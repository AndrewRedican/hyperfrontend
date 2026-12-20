import type { CheckRun, VersionNote } from './version-check'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseReject } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { taskCommand } from '../pipeline/commands'
import { versionCheck, versionChecker, versionNote, versionVerdict } from './version-check'

/** What a check prints for a version that matches. */
const MATCHED: CheckRun = { exitCode: 0, output: 'lib-a: version 1.2.0 matches expected 1.2.0\n' }

/** What a check prints for a library that needs no bump. */
const SKIPPED: CheckRun = { exitCode: 0, output: 'lib-b: nothing to release\n' }

/** What a check prints for a version that does not match. */
const MISMATCHED: CheckRun = { exitCode: 1, output: 'lib-c: version 1.1.0\nexpected 1.2.0\n' }

/** What the cases record. */
interface Checked {
  /** Whether the check passed. */
  readonly passed: boolean
  /** Every line and warning, in order. */
  readonly events: string[]
}

/**
 * Runs the check over the given runs, with a note that records what it is set to.
 *
 * @param runs - Each library's run, by name
 * @param note - The note, or a reason; a note that records its bodies when left out
 * @returns Whether it passed and what was said and set, in order
 */
async function checked(runs: Readonly<Record<string, CheckRun>>, note?: VersionNote | string): Promise<Checked> {
  const events: string[] = []
  const recording: VersionNote = {
    branch: 'feature/login',
    set: async (body) => void events.push(`note ${body === null ? 'removed' : body.split(/\r?\n/)[0]}`),
  }
  const passed = await versionCheck({
    projects: () => (events.push('select'), keys(runs)),
    check: async (project) => (events.push(`check ${project}`), runs[project] as CheckRun),
    note: note ?? recording,
    say: (line) => events.push(line),
    warn: (line) => events.push(`warning ${line}`),
  })
  return { passed, events }
}

describe('versionVerdict', () => {
  it.each([
    [MATCHED, 'valid'],
    [SKIPPED, 'skipped'],
    [MISMATCHED, 'invalid'],
    [{ exitCode: null, output: 'version 1.2.0 matches expected 1.2.0' }, 'invalid'],
    [{ exitCode: 0, output: 'version 1.2.0\nmatches expected' }, 'skipped'],
  ])('reads %j as %s', (run, verdict) => {
    expect(versionVerdict(run)).toBe(verdict)
  })
})

describe('versionNote', () => {
  it('names the libraries, how to fix them on the branch, and what each check printed', () => {
    expect(
      versionNote(
        [
          { project: 'lib-c', output: MISMATCHED.output },
          { project: 'lib-d', output: 'bad' },
        ],
        'feature/login'
      )
    ).toBe(
      [
        '## ❌ Version Check Failed',
        '',
        '**Libraries with version issues:** lib-c, lib-d',
        '',
        '### How to Fix',
        '',
        '1. Pull latest: `git pull origin feature/login`',
        '2. Push with the command that bumps the libraries that are due, commits the bump and pushes:',
        '   ```bash',
        '   npx hf push',
        '   ```',
        '',
        'A plain `git push` is refused by the pre-push hook while a bump is due; this comment means the hook was skipped or not installed (`npm install` installs it).',
        '',
        '---',
        '',
        '<details>',
        '<summary>Validation Details</summary>',
        '',
        '### lib-c',
        '```',
        'lib-c: version 1.1.0',
        'expected 1.2.0',
        '```',
        '',
        '### lib-d',
        '```',
        'bad',
        '```',
        '',
        '</details>',
        '',
        '---',
        '*This validation ensures version bumps are applied locally before merge.*',
      ].join('\n')
    )
  })
})

describe('versionCheck', () => {
  it('removes the stale note, then checks each library in turn and passes when none is invalid', async () => {
    expect(await checked({ 'lib-a': MATCHED, 'lib-b': SKIPPED })).toEqual({
      passed: true,
      events: [
        'note removed',
        'select',
        'Affected libraries: lib-a lib-b',
        'Checking lib-a...',
        'check lib-a',
        '  ✓ lib-a: version valid',
        'Checking lib-b...',
        'check lib-b',
        '  ○ lib-b: skipped (no changes needed)',
        '✅ All version checks passed',
      ],
    })
  })

  it('fails when a version is invalid, prints what its check printed and writes the note last', async () => {
    expect(await checked({ 'lib-a': MATCHED, 'lib-c': MISMATCHED })).toEqual({
      passed: false,
      events: [
        'note removed',
        'select',
        'Affected libraries: lib-a lib-c',
        'Checking lib-a...',
        'check lib-a',
        '  ✓ lib-a: version valid',
        'Checking lib-c...',
        'check lib-c',
        '  ✗ lib-c: version mismatch',
        '    lib-c: version 1.1.0',
        '    expected 1.2.0',
        '❌ Version validation failed for: lib-c',
        'note ## ❌ Version Check Failed',
      ],
    })
  })

  it('passes with nothing to check once the stale note is removed', async () => {
    expect(await checked({})).toEqual({
      passed: true,
      events: ['note removed', 'select', 'No affected libraries with a version-check target'],
    })
  })

  it('removes the stale note before the selection, so a selection that fails leaves none', async () => {
    const events: string[] = []
    const failing = versionCheck({
      projects: () => {
        throw createError('no target version-check')
      },
      check: async () => MATCHED,
      note: { branch: 'b', set: async (body) => void events.push(`note ${body === null ? 'removed' : 'written'}`) },
      say: (line) => events.push(line),
      warn: (line) => events.push(line),
    })
    await expect(
      failing.then(
        () => events,
        () => events
      )
    ).resolves.toEqual(['note removed'])
  })

  it('warns once where no note can be kept, and still fails on an invalid version', async () => {
    expect((await checked({ 'lib-c': MISMATCHED }, 'no token')).events.filter((event) => event.startsWith('warning'))).toEqual([
      'warning the version-check note is not kept: no token',
    ])
  })

  it('warns where the stale note cannot be removed, and checks all the same', async () => {
    const note: VersionNote = { branch: 'b', set: async () => promiseReject(createError('GET answered 502')) }
    expect(await checked({ 'lib-a': MATCHED }, note)).toEqual({
      passed: true,
      events: [
        'warning the version-check note could not be removed: GET answered 502',
        'select',
        'Affected libraries: lib-a',
        'Checking lib-a...',
        'check lib-a',
        '  ✓ lib-a: version valid',
        '✅ All version checks passed',
      ],
    })
  })

  it('warns where the note cannot be written, and the outcome is the versions alone', async () => {
    const note: VersionNote = { branch: 'b', set: async (body) => (body === null ? undefined : promiseReject('refused')) }
    expect(await checked({ 'lib-c': MISMATCHED }, note)).toEqual(
      expect.objectContaining({
        passed: false,
        events: expect.arrayContaining(['warning the version-check note could not be written: refused']),
      })
    )
  })
})

describe('versionChecker', () => {
  it("runs the library's check verbosely in the workspace, without the variables withheld, and answers its exit and output", async () => {
    const calls: unknown[] = []
    const check = versionChecker({
      root: '/workspace',
      withhold: ['GITHUB_TOKEN'],
      run: async (command, options) => {
        calls.push([command, options])
        return { exitCode: 0, signal: null, output: 'out', stdout: 'out', stderr: '', timedOut: false, error: null }
      },
    })
    expect({ run: await check('lib-a'), calls }).toEqual({
      run: { exitCode: 0, output: 'out' },
      calls: [[[...taskCommand('lib-a:version-check'), '--verbose=true'], { cwd: '/workspace', withhold: ['GITHUB_TOKEN'] }]],
    })
  })
})
