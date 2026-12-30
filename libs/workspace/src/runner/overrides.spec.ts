import type { ExecutorSchema } from './executors'
import { describe, expect, it } from '@hyperfrontend/testing'
import { asksForHelp, camelCase, parseOverrides, readFlag, typedOverrides, undeclaredOptions, undeclaredReason } from './overrides'

describe('asksForHelp', () => {
  it.each([
    ['a long help word among the arguments', [['-t', 'build', '--help']], true],
    ['a short help word among the arguments', [['origin', '-h']], true],
    ['a help word past the arguments read', [['run', 'pre-push', '--help'], 2], false],
    ['a help word within the arguments read', [['run', '-h', 'pre-push'], 2], true],
    ['a help word carrying a value', [['--help=true']], false],
    ['no argument', [[]], false],
  ] as const)('reads %s', (_, args, expected) => {
    expect(asksForHelp(...(args as readonly [readonly string[], number?]))).toBe(expected)
  })
})

describe('camelCase', () => {
  it('folds the dashes of a kebab-case name into capitals', () => {
    expect(camelCase('skip-if-version-commit')).toBe('skipIfVersionCommit')
  })

  it('lower-cases the name it folds', () => {
    expect(camelCase('Dry-Run')).toBe('dryRun')
  })

  it('keeps a name whose first dash comes before its third character', () => {
    expect(camelCase('a-b')).toBe('a-b')
  })

  it('keeps a name without a dash', () => {
    expect(camelCase('dryRun')).toBe('dryRun')
  })
})

describe('readFlag', () => {
  it('reads a name and a value', () => {
    expect(readFlag('--tag=next')).toEqual({ name: 'tag', value: 'next' })
  })

  it('reads a bare flag as true', () => {
    expect(readFlag('--dry-run')).toEqual({ name: 'dry-run', value: true })
  })

  it('reads an empty value as an empty string', () => {
    expect(readFlag('--otp=')).toEqual({ name: 'otp', value: '' })
  })

  it('keeps the equals signs of the value', () => {
    expect(readFlag('--define=a=b').value).toBe('a=b')
  })

  it.each(['plan', '-v', '--', '--=x', '---x'])('refuses %j', (arg) => {
    expect(() => readFlag(arg)).toThrow(`expected --name=value or --name after the task, got ${arg}`)
  })
})

describe('parseOverrides', () => {
  it('reads every argument into options by camelCase name', () => {
    expect(parseOverrides(['--dry-run', '--tag=next', '--max-commit-fallback=5'])).toEqual({
      options: { dryRun: true, tag: 'next', maxCommitFallback: '5' },
      args: ['--dry-run', '--tag=next', '--max-commit-fallback=5'],
    })
  })
})

describe('typedOverrides', () => {
  const schema: ExecutorSchema = {
    properties: {
      tag: { type: 'string' },
      dryRun: { type: 'boolean' },
      maxCommitFallback: { type: 'number' },
      depth: { type: 'integer' },
      libraries: { type: 'array', items: { type: 'string' } },
      formats: { type: 'array', items: {} },
      sizes: { type: 'array', items: { type: 'number' } },
      tags: { type: 'array' },
      scope: { type: 'object' },
    },
  }

  it.each([
    ['a digit-only string option as text', { tag: '2' }, { tag: '2' }],
    ['a boolean option written true', { dryRun: 'true' }, { dryRun: true }],
    ['a boolean option written false', { dryRun: 'false' }, { dryRun: false }],
    ['a bare boolean option as true', { dryRun: true }, { dryRun: true }],
    ['a number option as a number', { maxCommitFallback: '5' }, { maxCommitFallback: 5 }],
    ['an integer option as a number', { depth: '-3' }, { depth: -3 }],
    ['an undeclared option as text', { other: '7' }, { other: '7' }],
    ['a bare undeclared option as true', { other: true }, { other: true }],
    ['a list of strings as comma-separated text', { libraries: 'lib-core,lib-utils' }, { libraries: ['lib-core', 'lib-utils'] }],
    ['a list of strings without its empty entries', { libraries: ',lib-core,,' }, { libraries: ['lib-core'] }],
  ] as const)('reads %s', (_, options, typed) => {
    expect(typedOverrides(options, schema)).toEqual(typed)
  })

  it.each([
    [{ dryRun: 'maybe' }, '--dryRun takes true or false, got maybe'],
    [{ tag: true }, '--tag needs a value'],
    [{ maxCommitFallback: 'many' }, '--maxCommitFallback takes a number, got many'],
    [{ maxCommitFallback: ' ' }, '--maxCommitFallback takes a number, got  '],
    [{ libraries: true }, '--libraries needs a value'],
    [{ formats: 'esm' }, '--formats cannot be set from the command line'],
    [{ sizes: '1,2' }, '--sizes cannot be set from the command line'],
    [{ tags: 'a' }, '--tags cannot be set from the command line'],
    [{ scope: 'x' }, '--scope cannot be set from the command line'],
  ] as const)('refuses %j', (options, message) => {
    expect(() => typedOverrides(options, schema)).toThrow(message)
  })

  it('reads every option as text from a schema without properties', () => {
    expect(typedOverrides({ tag: '2' }, {})).toEqual({ tag: '2' })
  })
})

describe('undeclaredOptions', () => {
  const schema: ExecutorSchema = { properties: { dryRun: { type: 'boolean' }, tag: { type: 'string' } } }

  it('names each option the schema does not declare once, as written, in the order first written', () => {
    expect(undeclaredOptions(['--fix', '--tag=next', '--Reporter-Name=dot', '--fix=false'], schema)).toEqual(['--fix', '--Reporter-Name'])
  })

  it('matches a kebab-case option to the camelCase property it names', () => {
    expect(undeclaredOptions(['--dry-run'], schema)).toEqual([])
  })

  it('names every option for a schema without properties', () => {
    expect(undeclaredOptions(['--tag=next'], {})).toEqual(['--tag'])
  })

  it('takes no name an object inherits for a declared option', () => {
    expect(undeclaredOptions(['--constructor', '--to-string=x'], schema)).toEqual(['--constructor', '--to-string'])
  })
})

describe('undeclaredReason', () => {
  it('names the task, the options and the executor', () => {
    expect(undeclaredReason('lib-core:test', '@acme/tools:test', ['--dry-run', '--fix'])).toBe(
      'lib-core:test takes no --dry-run, --fix: its executor @acme/tools:test declares no such option'
    )
  })
})
