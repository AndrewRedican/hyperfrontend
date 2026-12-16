import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseReject, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { runOnStreams } from '../__test-utils__/command'
import { readArguments, runCommand } from './arguments'

const read = (...argv: string[]): Readonly<Record<string, string | undefined>> => readArguments(argv, ['from', 'to'], ['set'])

describe('readArguments', () => {
  it('reads a value written with an equals sign and one written after its name', () => {
    expect({ ...read('--from=/a', '--to', '/b') }).toEqual({ from: '/a', to: '/b' })
  })

  it('reads a name it can do without', () => {
    expect(read('--from=/a', '--to=/b', '--set=latest')['set']).toBe('latest')
  })

  it('names every argument that is missing', () => {
    expect(() => read()).toThrow('--from, --to must be given')
  })

  it('takes an empty value for a missing one', () => {
    expect(() => read('--from=/a', '--to=')).toThrow('--to must be given')
  })

  it('refuses a name it does not know', () => {
    expect(() => read('--from=/a', '--to=/b', '--force=yes')).toThrow(/--force/)
  })

  it('refuses a name without a value', () => {
    expect(() => read('--from=/a', '--to')).toThrow(/--to/)
  })

  it('refuses a word with no name', () => {
    expect(() => read('--from=/a', '--to=/b', 'latest')).toThrow(/latest/)
  })
})

describe('runCommand', () => {
  it('prints what a command answers and gives 0', async () => {
    expect(await runOnStreams((output) => runCommand(output, () => promiseResolve('done')))).toEqual({
      code: 0,
      stdout: 'done\n',
      stderr: '',
    })
  })

  it('prints the refusal of a command alone and gives 1', async () => {
    expect(await runOnStreams((output) => runCommand(output, () => promiseReject(createError('the target holds files'))))).toEqual({
      code: 1,
      stdout: '',
      stderr: 'the target holds files\n',
    })
  })
})
