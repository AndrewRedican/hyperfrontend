import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { parseForgeArgs } from './args'

describe('parseForgeArgs', () => {
  it.each([
    ['a value after its option', ['serve', '--settings', 'forge.json']],
    ['a value joined to its option', ['serve', '--settings=forge.json']],
  ])('reads %s', (_form, argv) => {
    expect(parseForgeArgs(argv)).toEqual({ kind: 'run', name: 'serve', options: { settings: 'forge.json' } })
  })

  it('keeps everything after the first equals sign of a joined value', () => {
    expect(parseForgeArgs(['serve', '--settings=--a=b.json'])).toMatchObject({ options: { settings: '--a=b.json' } })
  })

  it('reads every option of the token command', () => {
    expect(parseForgeArgs(['token', '--settings', 'a', '--scopes', 'admin', '--days', '1', '--name', 'two words'])).toEqual({
      kind: 'run',
      name: 'token',
      options: { settings: 'a', scopes: 'admin', days: '1', name: 'two words' },
    })
  })

  it('reads every option of the restore command', () => {
    expect(parseForgeArgs(['restore', '--settings', 'a', '--from', 'b', '--to', 'c', '--set=latest', '--tokens=drop'])).toEqual({
      kind: 'run',
      name: 'restore',
      options: { settings: 'a', from: 'b', to: 'c', set: 'latest', tokens: 'drop' },
    })
  })

  it.each([[['help']], [['--help']], [['token', '--help']]])('answers %j with a request for the usage', (argv) => {
    expect(parseForgeArgs(argv)).toEqual({ kind: 'help' })
  })

  it.each([[[]], [['start']], [['constructor']]])('refuses %j, which names no command', (argv) => {
    expect(parseForgeArgs(argv)).toEqual({ kind: 'usage', problems: ['The first argument must be serve, token or restore.'] })
  })

  it('names every problem of a command line at once', () => {
    expect(parseForgeArgs(['token', 'stray', '--port', '1', '--days', '1', '--days', '2', '--name', '--scopes='])).toEqual({
      kind: 'usage',
      problems: [
        'Argument 2 belongs to no option.',
        '--port is not an option of token.',
        '--days is given twice.',
        '--name needs a value.',
        '--scopes needs a value.',
        '--settings is missing.',
      ],
    })
  })

  it.each([
    ['days', ['x', '0x2', '1e1', '-1', '1.5', ' 1'], 'must be a whole number, in digits alone.'],
    [
      'scopes',
      ['foo', 'admin,', 'admin,admin', 'git:read, admin'],
      'must be one or more of git:read, git:write and admin, each once, with commas between them.',
    ],
    ['name', ['x'.repeat(65), 'two\nlines'], 'must be 1 to 64 characters with no control character.'],
  ])('refuses a value --%s cannot take', (option, values, must) => {
    const given: Record<string, string> = { settings: 'a', scopes: 'admin', days: '1', name: 'n' }
    const answers = values.map((value) =>
      parseForgeArgs(['token', ...entries({ ...given, [option]: value }).map(([name, text]) => `--${name}=${text}`)])
    )
    expect(answers).toEqual(values.map(() => ({ kind: 'usage', problems: [`--${option} ${must}`] })))
  })

  it('refuses a set that is no id and a word that says nothing of the tokens', () => {
    expect(parseForgeArgs(['restore', '--settings=a', '--from=b', '--to=c', '--set=newest', '--tokens=maybe'])).toEqual({
      kind: 'usage',
      problems: ['--set must be the 17 digits of a set, or latest.', '--tokens must be keep or drop.'],
    })
  })

  it('takes the id of a set', () => {
    expect(parseForgeArgs(['restore', '--settings=a', '--from=b', '--to=c', '--set=20251209000000000'])).toMatchObject({ kind: 'run' })
  })

  it('names the last option when its value is missing', () => {
    expect(parseForgeArgs(['serve', '--settings'])).toEqual({ kind: 'usage', problems: ['--settings needs a value.'] })
  })
})
