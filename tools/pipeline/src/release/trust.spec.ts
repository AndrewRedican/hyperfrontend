import type { CapturedNpm, TrustRun } from './trust'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  attachArguments,
  establishTrust,
  publisherIdsOf,
  stageIdOf,
  stubManifest,
  TRUST_COMMAND,
  unseenLines,
  unseenWarning,
} from './trust'

/** What npm prints for a stub it staged. */
const STAGED = '{ "@fixture/beta": { "version": "0.0.0", "stageId": "stage-1" } }'

/** What npm prints for a package with one publisher. */
const ONE_PUBLISHER = '{\n  "id": "publisher-1",\n  "type": "github",\n  "file": "ci-main.yml"\n}'

/**
 * The command that attaches the publisher of a fixture package.
 *
 * @param name - The package name
 * @returns The arguments after `npm`, joined
 */
const attach = (name: string): string => `trust github ${name} --repo acme/widgets --file ci-main.yml --allow-publish --yes`

/** A run and what it did. */
interface Harness {
  /** The run. */
  readonly run: TrustRun
  /** The lines said. */
  readonly lines: string[]
  /** Every npm command and pause, in order. */
  readonly calls: string[]
  /** The manifests written. */
  readonly stubs: string[]
}

/**
 * A run over two libraries, the second of which the registry has never seen, with an npm that succeeds at everything unless told
 * what a command ends as.
 *
 * @param overrides - The fields that differ
 * @param terminal - Which commands fail on the terminal, by their first words
 * @param captured - What each captured command answers in turn, by its first words
 * @returns The run and what it records
 */
function harness(
  overrides: Partial<TrustRun> = {},
  terminal: readonly string[] = [],
  captured: Readonly<Record<string, readonly CapturedNpm[]>> = {}
): Harness {
  const lines: string[] = []
  const calls: string[] = []
  const stubs: string[] = []
  const queues = entries(captured).map(([command, results]) => ({ command, results: [...results] }))
  const run: TrustRun = {
    releasing: [
      { project: 'lib-alpha', name: '@fixture/alpha' },
      { project: 'lib-beta', name: '@fixture/beta' },
    ],
    named: [],
    probe: async (name) => (name === '@fixture/beta' ? 'absent' : 'present'),
    repository: 'acme/widgets',
    workflow: 'ci-main.yml',
    dryRun: false,
    npm: {
      onTerminal: (args, cwd) => {
        calls.push(`terminal ${cwd}: ${args.join(' ')}`)
        return !terminal.some((command) => args.join(' ').startsWith(command))
      },
      captured: (args, cwd) => {
        calls.push(`captured ${cwd}: ${args.join(' ')}`)
        const queued = queues.find((queue) => args.join(' ').startsWith(queue.command))?.results.shift()
        return queued ?? { ok: true, stdout: args[0] === 'stage' ? STAGED : ONE_PUBLISHER }
      },
    },
    stubDirectory: (manifest) => {
      stubs.push(manifest)
      return '/stub'
    },
    home: '/home',
    say: (line) => lines.push(line),
    pause: async () => {
      calls.push('pause')
    },
    ...overrides,
  }
  return { run, lines, calls, stubs }
}

describe('stubManifest', () => {
  it('holds the name at the version no package releases', () => {
    expect(parse(stubManifest('@fixture/beta'))).toEqual({
      name: '@fixture/beta',
      version: '0.0.0',
      description: 'Holds the name until its first release. Never approved.',
    })
  })
})

describe('attachArguments', () => {
  it('names the repository and the workflow, and allows a publish', () => {
    expect(attachArguments('@fixture/beta', 'acme/widgets', 'ci-main.yml').join(' ')).toBe(attach('@fixture/beta'))
  })
})

describe('stageIdOf', () => {
  it('reads the id npm gave the staged version', () => {
    expect(stageIdOf(STAGED, '@fixture/beta')).toBe('stage-1')
  })

  it.each([
    ['nothing', ''],
    ['no value', 'null'],
    ['another package', '{ "@fixture/alpha": { "stageId": "stage-9" } }'],
    ['the package without an id', '{ "@fixture/beta": { "version": "0.0.0" } }'],
  ])('reads no id when npm printed %s', (_, stdout) => {
    expect(stageIdOf(stdout, '@fixture/beta')).toBeNull()
  })
})

describe('publisherIdsOf', () => {
  it('reads the id of each publisher printed', () => {
    expect(publisherIdsOf(`${ONE_PUBLISHER}\n{\n  "id": "publisher-2"\n}`)).toEqual(['publisher-1', 'publisher-2'])
  })

  it('reads none when npm printed nothing', () => {
    expect(publisherIdsOf('')).toEqual([])
  })
})

describe('unseenWarning', () => {
  it('names the packages and the command', () => {
    expect(
      unseenWarning([
        { project: 'lib-beta', name: '@fixture/beta' },
        { project: 'lib-gamma', name: '@fixture/gamma' },
      ])
    ).toBe(
      `npm has never seen @fixture/beta, @fixture/gamma. The main run cannot create a name: on the day of the merge, from a terminal logged in to npm, run \`${TRUST_COMMAND}\`.`
    )
  })
})

describe('unseenLines', () => {
  it('says nothing when the registry has seen every name', () => {
    expect(unseenLines([])).toEqual([])
  })

  it('lists each package with its project above the command', () => {
    expect(unseenLines([{ project: 'lib-beta', name: '@fixture/beta' }]).slice(0, 9)).toEqual([
      '### npm has never seen',
      '',
      '- `@fixture/beta` (lib-beta)',
      '',
      expect.stringContaining('cannot create a name'),
      '',
      '```bash',
      TRUST_COMMAND,
      '```',
    ])
  })
})

describe('establishTrust', () => {
  it('refuses a project that releases nothing, naming those that do', async () => {
    const { run, lines, calls } = harness({ named: ['lib-gamma'] })
    expect({ done: await establishTrust(run), lines, calls }).toEqual({
      done: false,
      lines: ['lib-gamma: no library that releases. Those that do: lib-alpha, lib-beta.'],
      calls: [],
    })
  })

  it('changes nothing when npm cannot be asked about a named project', async () => {
    const { run, lines, calls } = harness({ named: ['lib-alpha'], probe: async () => 'unknown' })
    expect({ done: await establishTrust(run), lines, calls }).toEqual({
      done: false,
      lines: ['npm could not be asked about @fixture/alpha. Nothing was changed.'],
      calls: [],
    })
  })

  it('has nothing to do when npm has seen every name and no project is named', async () => {
    const { run, lines, calls } = harness({ probe: async () => 'present' })
    expect({ done: await establishTrust(run), lines, calls }).toEqual({
      done: true,
      lines: ['npm has seen the name of every library that releases. Name a project to make its publisher again.'],
      calls: [],
    })
  })

  it('leaves alone a name npm could not be asked about when its project is not named', async () => {
    const { run, calls } = harness({ probe: async () => 'unknown' })
    await establishTrust(run)
    expect(calls).toEqual([])
  })

  it('asks for a login before anything else', async () => {
    const { run, lines, calls } = harness({}, ['whoami'])
    expect({ done: await establishTrust(run), last: lines.at(-1), calls }).toEqual({
      done: false,
      last: 'Log in to npm first: npm login',
      calls: ['terminal /home: whoami'],
    })
  })

  it('stages a stub, attaches the publisher and rejects the stub for a name npm has never seen', async () => {
    const { run, calls } = harness()
    await establishTrust(run)
    expect(calls).toEqual([
      'terminal /home: whoami',
      'captured /stub: stage publish --access public --json',
      `terminal /home: ${attach('@fixture/beta')}`,
      'terminal /home: stage reject stage-1',
    ])
  })

  it('stages the stub of the name it creates', async () => {
    const { run, stubs } = harness()
    await establishTrust(run)
    expect(stubs).toEqual([stubManifest('@fixture/beta')])
  })

  it('ends by saying when a publisher expires', async () => {
    const { run, lines } = harness()
    expect({ done: await establishTrust(run), last: lines.at(-1) }).toEqual({
      done: true,
      last: 'npm expires a publisher that has not published within two days: merge, or run main again, before then.',
    })
  })

  it('stops when the stub cannot be staged', async () => {
    const { run, lines, calls } = harness({}, [], { 'stage publish': [{ ok: false, stdout: '' }] })
    expect({ done: await establishTrust(run), last: lines.at(-1), ran: calls.length }).toEqual({
      done: false,
      last: 'npm stage publish failed. Nothing after it was run.',
      ran: 2,
    })
  })

  it('leaves the stub staged when the publisher cannot be attached', async () => {
    const { run, lines, calls } = harness({}, ['trust github'])
    expect({ done: await establishTrust(run), last: lines.at(-1), rejected: calls.some((call) => call.includes('stage reject')) }).toEqual({
      done: false,
      last: 'npm trust github failed. Nothing after it was run.',
      rejected: false,
    })
  })

  it('hands the rejection to a person when npm named no staged version', async () => {
    const { run, lines } = harness({}, [], { 'stage publish': [{ ok: true, stdout: '{}' }] })
    expect({ done: await establishTrust(run), said: lines.at(-2) }).toEqual({
      done: true,
      said: 'npm did not say which version it staged: reject the stub of @fixture/beta on npmjs.com, under Staged Packages.',
    })
  })

  it('revokes the publisher a named project has before attaching another', async () => {
    const { run, calls } = harness({ named: ['lib-alpha'], probe: async () => 'present' })
    await establishTrust(run)
    expect(calls).toEqual([
      'terminal /home: whoami',
      'captured /home: trust list @fixture/alpha --json',
      'terminal /home: trust revoke @fixture/alpha --id publisher-1',
      `terminal /home: ${attach('@fixture/alpha')}`,
    ])
  })

  it('attaches a publisher to a named project that has none', async () => {
    const { run, calls } = harness({ named: ['lib-alpha'], probe: async () => 'present' }, [], { 'trust list': [{ ok: true, stdout: '' }] })
    await establishTrust(run)
    expect(calls.slice(2)).toEqual([`terminal /home: ${attach('@fixture/alpha')}`])
  })

  it('lists on the terminal and reads again when npm refuses to list', async () => {
    const { run, calls } = harness({ named: ['lib-alpha'], probe: async () => 'present' }, [], {
      'trust list': [{ ok: false, stdout: '' }],
    })
    await establishTrust(run)
    expect(calls.slice(1, 5)).toEqual([
      'captured /home: trust list @fixture/alpha --json',
      'terminal /home: trust list @fixture/alpha',
      'captured /home: trust list @fixture/alpha --json',
      'terminal /home: trust revoke @fixture/alpha --id publisher-1',
    ])
  })

  it('stops when npm fails to list on the terminal', async () => {
    const { run, lines } = harness({ named: ['lib-alpha'], probe: async () => 'present' }, ['trust list'], {
      'trust list': [{ ok: false, stdout: '' }],
    })
    expect({ done: await establishTrust(run), last: lines.at(-1) }).toEqual({
      done: false,
      last: 'npm trust list failed. Nothing after it was run.',
    })
  })

  it('stops when npm refuses to list a second time', async () => {
    const refused = { ok: false, stdout: '' }
    const { run, lines } = harness({ named: ['lib-alpha'], probe: async () => 'present' }, [], { 'trust list': [refused, refused] })
    expect({ done: await establishTrust(run), last: lines.at(-1) }).toEqual({
      done: false,
      last: 'npm would not list the publisher of @fixture/alpha. Nothing after it was run.',
    })
  })

  it('attaches nothing when the publisher a project has cannot be revoked', async () => {
    const { run, calls } = harness({ named: ['lib-alpha'], probe: async () => 'present' }, ['trust revoke'])
    expect({ done: await establishTrust(run), attached: calls.some((call) => call.includes('trust github')) }).toEqual({
      done: false,
      attached: false,
    })
  })

  it('creates the name of a named project npm has never seen', async () => {
    const { run, calls } = harness({ named: ['lib-beta'] })
    await establishTrust(run)
    expect(calls[1]).toBe('captured /stub: stage publish --access public --json')
  })

  it('waits between two packages', async () => {
    const { run, calls } = harness({ named: ['lib-alpha'] })
    await establishTrust(run)
    expect(calls.filter((call) => call === 'pause' || call.includes('trust github'))).toEqual([
      `terminal /home: ${attach('@fixture/alpha')}`,
      'pause',
      `terminal /home: ${attach('@fixture/beta')}`,
    ])
  })

  it('runs nothing on a dry run', async () => {
    const { run, calls } = harness({ named: ['lib-alpha'], dryRun: true })
    await establishTrust(run)
    expect(calls).toEqual([])
  })

  it('shows the commands of each package on a dry run', async () => {
    const { run, lines } = harness({ named: ['lib-alpha'], dryRun: true })
    await establishTrust(run)
    expect(lines).toEqual([
      '@fixture/alpha: making its publisher again.',
      '  npm trust revoke @fixture/alpha --id <id>, for the publisher `npm trust list @fixture/alpha` shows',
      `  npm ${attach('@fixture/alpha')}`,
      '@fixture/beta: npm has never seen it. A staged stub creates the name, and is rejected once the publisher is attached.',
      '  npm stage publish --access public --json',
      `  npm ${attach('@fixture/beta')}`,
      '  npm stage reject <stage-id>',
      'Nothing was run.',
    ])
  })
})
