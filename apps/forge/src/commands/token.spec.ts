import type { OwnerTokenOptions } from '@hyperfrontend/forge/service'
import type { CommandRun } from '../__test-utils__/command'
import type { TokenCommandDeps } from './token'
import { resolve } from 'node:path'
import { issueOwnerToken } from '@hyperfrontend/forge/service'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { runOnStreams } from '../__test-utils__/command'
import { OWNER, SPEC_SETTINGS } from '../__test-utils__/settings'
import { tokenCommand } from './token'

const DATA = resolve('/data')
const TOKEN = 'forge_spec'
const ASKED = [`--data=${DATA}`, '--scopes=git:read,admin', '--days=7', '--name=recovery']

/**
 * Builds a function that makes no token and keeps what it was asked.
 *
 * @returns The command's dependencies, and what was asked.
 */
function standIn(): { deps: TokenCommandDeps; asked: OwnerTokenOptions[] } {
  const asked: OwnerTokenOptions[] = []
  return {
    asked,
    deps: {
      settings: SPEC_SETTINGS,
      issue: (options) => {
        asked.push(options)
        return promiseResolve(TOKEN)
      },
    },
  }
}

const making = (argv: readonly string[], deps: TokenCommandDeps): Promise<CommandRun> =>
  runOnStreams((output) => tokenCommand(argv, output, deps))

describe('tokenCommand', () => {
  it('asks for a token of the first owner the settings list', async () => {
    const { deps, asked } = standIn()
    await making(ASKED, deps)
    expect(asked).toEqual([{ dataDir: DATA, settings: SPEC_SETTINGS, scopes: ['git:read', 'admin'], days: 7, name: 'recovery' }])
  })

  it('asks for a token of the owner it is given', async () => {
    const { deps, asked } = standIn()
    await making([...ASKED, `--issuer=${OWNER.issuer}`, `--subject=${OWNER.subject}`], deps)
    expect(asked[0]?.owner).toEqual(OWNER)
  })

  it('prints the token and nothing else, and gives 0', async () => {
    expect(await making(ASKED, standIn().deps)).toEqual({ code: 0, stdout: `${TOKEN}\n`, stderr: '' })
  })

  it.each([
    ['no argument at all', [], '--data, --scopes, --days, --name must be given'],
    ['a relative data directory', ['--data=data', ...ASKED.slice(1)], '--data must be an absolute path'],
    ['an issuer without a subject', [...ASKED, `--issuer=${OWNER.issuer}`], '--issuer and --subject name an owner together'],
    ['a subject without an issuer', [...ASKED, `--subject=${OWNER.subject}`], '--issuer and --subject name an owner together'],
  ])('refuses %s', async (_what, argv, refusal) => {
    expect(await making(argv, standIn().deps)).toEqual({ code: 1, stdout: '', stderr: `${refusal}\n` })
  })

  describe('with Forge’s own function', () => {
    const dir = useTempDir({ prefix: 'service-forge-token-' })
    const refusal = async (...argv: string[]): Promise<string> =>
      (await making([`--data=${dir.path}`, ...argv], { settings: SPEC_SETTINGS, issue: issueOwnerToken })).stderr

    it('prints the one refusal of a directory no instance ran on', async () => {
      expect(await refusal('--scopes=admin', '--days=1', '--name=spec')).toContain('the data directory holds no instance')
    })

    it('prints the one refusal of a scope that is none of the three', async () => {
      expect(await refusal('--scopes=admin,root', '--days=1', '--name=spec')).toContain('the scopes must be one or more of')
    })

    it('prints the one refusal of days that are no number', async () => {
      expect(await refusal('--scopes=admin', '--days=week', '--name=spec')).toBe('the days must be a whole number from 1 to 366\n')
    })
  })
})
