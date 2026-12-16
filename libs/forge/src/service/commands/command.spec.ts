import type { Mock } from '@hyperfrontend/testing'
import type { ForgeOptions } from '../runtime'
import type { ForgeSettings } from '../settings'
import type { ForgeCommandDeps } from './command'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach } from 'node:test'
import { pathToFileURL } from 'node:url'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { OWNED } from '../__test-utils__/owner'
import { restoreForge } from '../backup/restore'
import { runForge } from '../define'
import { forgeCommand } from './command'
import { findReadmeParser, handReadmeParser } from './readme-parser'
import { issueOwnerToken } from './token'

jest.mock('../define', () => ({ runForge: jest.fn() }))
jest.mock('../backup/restore', () => ({ restoreForge: jest.fn() }))
jest.mock('./token', () => ({ issueOwnerToken: jest.fn() }))
jest.mock('./readme-parser', () => ({ findReadmeParser: jest.fn(), handReadmeParser: jest.fn(), serveHandedParser: jest.fn() }))

const mockRun = runForge as unknown as Mock
const mockRestore = restoreForge as unknown as Mock
const mockToken = issueOwnerToken as unknown as Mock
const mockFind = findReadmeParser as unknown as Mock
const mockHand = handReadmeParser as unknown as Mock

const PARSER = 'file:///srv/node_modules/@hyperfrontend/linter/helpers/index.cjs'
const ABSENT = { kind: 'absent' }
const OUTDATED = { kind: 'outdated' }
const TENANTED: ForgeSettings = { ...OWNED, tenant: 'orchard' }
const TEXT_LINE = /^READMEs are shown as text: no @hyperfrontend\/linter is installed beside this command\..*--linter\.\n$/

/** What a run of the command did. */
interface Ran {
  /** Its exit code. */
  readonly code: number
  /** Everything on standard output. */
  readonly out: string
  /** Everything on standard error. */
  readonly errors: string
  /** The options each instance was run with. */
  readonly instances: readonly ForgeOptions[]
  /** The masks the process was given. */
  readonly masks: readonly number[]
}

describe('forgeCommand', () => {
  const temp = useTempDir()

  /**
   * Runs the command in the spec's directory, where `forge.json` holds settings, under a stand-in for its process.
   *
   * @param argv - The arguments.
   * @param env - The environment.
   * @param settings - The settings of the file.
   * @returns What it did.
   */
  const ran = async (argv: readonly string[], env: Record<string, string> = {}, settings: unknown = TENANTED): Promise<Ran> => {
    temp.write('forge.json', stringify(settings))
    const out: string[] = []
    const errors: string[] = []
    const instances: ForgeOptions[] = []
    const masks: number[] = []
    const deps: ForgeCommandDeps = {
      process: {
        env,
        cwd: () => temp.path,
        umask: (mask) => masks.push(mask),
        stdout: { write: (text) => out.push(text) },
        stderr: { write: (text) => errors.push(text) },
      },
      run: async (options) => {
        instances.push(options)
        return 7
      },
    }
    const code = await forgeCommand({ argv, module: commandModule() }, deps)
    return { code, out: out.join(''), errors: errors.join(''), instances, masks }
  }
  const commandModule = (): URL => pathToFileURL(join(temp.path, 'install', 'forge.mjs'))
  // note: No linter is installed anywhere unless a test says where one is.
  const linterAt = (place: URL | string): void =>
    void mockFind.mockImplementation((from: unknown) => (String(from) === String(place) ? { kind: 'found', href: PARSER } : ABSENT))

  beforeEach(() => void mockFind.mockImplementation(() => ABSENT))

  it('prints the usage when it is asked for', async () => {
    expect(await ran(['--help'])).toMatchObject({ code: 0, out: expect.stringContaining('usage: forge serve'), errors: '' })
  })

  it('answers 64 to a command line it cannot run, with the problems and the usage', async () => {
    expect(await ran(['serve', '--port', '1'])).toMatchObject({
      code: 64,
      out: '',
      errors: expect.stringMatching(
        /^forge cannot run this command line:\n {2}- --port is not an option of serve\.\n {2}- --settings is missing\.\n\nusage: /
      ),
    })
  })

  it('answers 78 to settings it cannot use, with its problems, and runs nothing', async () => {
    expect(await ran(['serve', '--settings', 'forge.json'], {}, { ...TENANTED, schema: 2, extra: 1 })).toEqual({
      code: 78,
      out: '',
      errors: 'The settings file cannot be used:\n  - "settings.extra" is not a setting.\n  - "schema" must be 1.\n',
      instances: [],
      masks: [],
    })
  })

  it('shows the name of an unknown member without its control and format characters', async () => {
    const settings = { ...TENANTED, 'a\u001b[2J\nb\u202ec': 1 }
    expect((await ran(['serve', '--settings', 'forge.json'], {}, settings)).errors).toBe(
      'The settings file cannot be used:\n  - "settings.a\\u{1b}[2J\\u{a}b\\u{202e}c" is not a setting.\n'
    )
  })

  it('answers 78 to settings that nest without an end', async () => {
    temp.write('deep.json', `${'['.repeat(6000)}${']'.repeat(6000)}`)
    expect((await ran(['serve', '--settings', 'deep.json'])).code).toBe(78)
  })

  describe('serve', () => {
    it('answers the runner’s exit code', async () => {
      expect((await ran(['serve', '--settings', 'forge.json'])).code).toBe(7)
    })

    it('runs without a render worker when no linter is installed beside it, and says so', async () => {
      expect(await ran(['serve', '--settings', 'forge.json'])).toMatchObject({
        out: expect.stringMatching(TEXT_LINE),
        instances: [{ settings: TENANTED }],
      })
    })

    it('starts the render worker on the module that called it when a linter is installed beside it', async () => {
      linterAt(commandModule())
      expect(await ran(['serve', '--settings', 'forge.json'])).toMatchObject({
        out: '',
        instances: [{ settings: TENANTED, readmeWorker: commandModule() }],
      })
    })

    it('hands the worker the linter of the directory it is told', async () => {
      mkdirSync(join(temp.path, 'elsewhere'))
      linterAt(join(temp.path, 'elsewhere'))
      await ran(['serve', '--settings', 'forge.json', '--linter', 'elsewhere'])
      expect(mockHand).toHaveBeenLastCalledWith(PARSER)
    })

    it('does not look for a linter in the working directory unasked', async () => {
      linterAt(temp.path)
      expect((await ran(['serve', '--settings', 'forge.json'])).out).toMatch(TEXT_LINE)
    })

    it('says that the linter beside it is too old', async () => {
      mockFind.mockImplementation(() => OUTDATED)
      expect(await ran(['serve', '--settings', 'forge.json'])).toMatchObject({
        out: 'READMEs are shown as text: the @hyperfrontend/linter installed beside this command is too old to render them. Install a newer version.\n',
        instances: [{ settings: TENANTED }],
      })
    })

    it.each([
      ['does not exist', 'nowhere'],
      ['is a file', 'forge.json'],
    ])('answers 78 when the directory it is told %s, though a linter is found above it', async (_how, directory) => {
      mockFind.mockImplementation(() => ({ kind: 'found', href: PARSER }))
      expect(await ran(['serve', '--settings', 'forge.json', '--linter', directory])).toMatchObject({
        code: 78,
        errors: 'forge serve cannot start:\n  - --linter must name a directory that exists.\n',
        instances: [],
      })
    })

    it('answers 78 when the linter of the directory it is told is too old', async () => {
      mockFind.mockImplementation(() => OUTDATED)
      expect(await ran(['serve', '--settings', 'forge.json', '--linter', '.'])).toMatchObject({
        code: 78,
        errors:
          'forge serve cannot start:\n  - --linter names an install whose @hyperfrontend/linter is too old to render READMEs: install a newer version.\n',
      })
    })

    it('answers 78 when the directory it is told holds no linter', async () => {
      expect(await ran(['serve', '--settings', 'forge.json', '--linter', '.'])).toMatchObject({
        code: 78,
        errors: 'forge serve cannot start:\n  - --linter must name a directory whose install holds @hyperfrontend/linter.\n',
        instances: [],
      })
    })

    it('keeps what it writes its own user’s alone', async () => {
      expect((await ran(['serve', '--settings', 'forge.json'])).masks).toEqual([0o077])
    })
  })

  describe('token', () => {
    const ARGV = ['token', '--settings', 'forge.json', '--scopes', 'git:read,admin', '--days', '3', '--name', 'recovery']

    it('asks for a token of the instance the environment and the settings name', async () => {
      mockToken.mockResolvedValueOnce('forge_one')
      const dataDir = join(temp.path, 'data')
      await ran(ARGV, { FORGE_DATA_DIR: dataDir })
      expect(mockToken).toHaveBeenLastCalledWith({
        dataDir,
        settings: TENANTED,
        owner: TENANTED.owners[0],
        scopes: ['git:read', 'admin'],
        days: 3,
        name: 'recovery',
      })
    })

    it('prints the token alone, and says beside it whose it is', async () => {
      mockToken.mockResolvedValueOnce('forge_two')
      expect(await ran(ARGV, { FORGE_DATA_DIR: temp.path })).toMatchObject({
        code: 0,
        out: 'forge_two\n',
        errors: 'Issued to the owner owner-1 at https://one.test.\n',
      })
    })

    it('answers 64 to a count of days that is no count, and asks for nothing', async () => {
      const asked = mockToken.mock.calls.length
      const { code } = await ran([...ARGV.slice(0, 5), '--days', '1e1', '--name', 'recovery'], { FORGE_DATA_DIR: temp.path })
      expect({ code, asked: mockToken.mock.calls.length - asked }).toEqual({ code: 64, asked: 0 })
    })

    it('answers 1 to a refusal, with its one sentence', async () => {
      mockToken.mockRejectedValueOnce(new Error('the settings name no owner'))
      expect(await ran(ARGV, { FORGE_DATA_DIR: temp.path })).toMatchObject({
        code: 1,
        out: '',
        errors: 'forge token: the settings name no owner\n',
      })
    })

    it.each([[{}], [{ FORGE_DATA_DIR: 'data' }]])('answers 78 without a data directory it can use: %j', async (env) => {
      expect(await ran(ARGV, env as Record<string, string>)).toMatchObject({
        code: 78,
        errors: 'forge token cannot run:\n  - FORGE_DATA_DIR must be set to the data directory of the instance, an absolute path.\n',
      })
    })
  })

  describe('restore', () => {
    const ARGV = ['restore', '--settings', 'forge.json', '--from', 'backups', '--to', 'restored']
    const SUMMARY = { set: '20251209000000000', repositories: [], database: 'restored' }

    it('restores the newest set into the directory, for the tenant of the settings', async () => {
      mockRestore.mockResolvedValueOnce(SUMMARY)
      await ran(ARGV)
      expect(mockRestore).toHaveBeenLastCalledWith({
        store: expect.objectContaining({ get: expect.any(Function) }),
        set: 'latest',
        target: join(temp.path, 'restored'),
        tenant: 'orchard',
        git: ['git'],
        tokens: 'keep',
      })
    })

    it('restores the set it is told, with the Git the environment names', async () => {
      mockRestore.mockResolvedValueOnce(SUMMARY)
      await ran([...ARGV, '--set', SUMMARY.set], { FORGE_GIT: '/opt/git/bin/git' })
      expect(mockRestore).toHaveBeenLastCalledWith(expect.objectContaining({ set: SUMMARY.set, git: ['/opt/git/bin/git'] }))
    })

    it('hands on what it is told becomes of the tokens', async () => {
      mockRestore.mockResolvedValueOnce(SUMMARY)
      await ran([...ARGV, '--tokens', 'drop'])
      expect(mockRestore).toHaveBeenLastCalledWith(expect.objectContaining({ tokens: 'drop' }))
    })

    it('prints the summary as JSON', async () => {
      mockRestore.mockResolvedValueOnce(SUMMARY)
      expect(await ran(ARGV)).toMatchObject({ code: 0, out: `${stringify(SUMMARY, null, 2)}\n` })
    })
  })

  it('runs an instance as the whole of this process when it is handed no other', async () => {
    mockRun.mockResolvedValueOnce(0)
    const mask = jest.spyOn(process, 'umask').mockReturnValue(0)
    const write = jest.spyOn(process.stdout, 'write').mockReturnValue(true)
    const directory = jest.spyOn(process, 'cwd').mockReturnValue(temp.path)
    temp.write('forge.json', stringify(TENANTED))
    await forgeCommand({ argv: ['serve', '--settings', 'forge.json'], module: commandModule() })
    directory.mockRestore()
    mask.mockRestore()
    write.mockRestore()
    expect(mockRun).toHaveBeenCalledWith({ settings: TENANTED })
  })
})
