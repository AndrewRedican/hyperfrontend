import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { SETTINGS } from '../__test-utils__/service'
import { readSettingsFile } from './settings-file'

// note: Windows has neither named pipes in its file system nor device files.
const onPosix = process.platform === 'win32' ? it.skip : it

const SECRET = 'a-secret-pasted-where-it-does-not-belong'

describe('readSettingsFile', () => {
  const temp = useTempDir()

  /**
   * Reads settings written as a file.
   *
   * @param text - The file's text.
   * @returns What was read.
   */
  const reading = (text: string): ReturnType<typeof readSettingsFile> => readSettingsFile(temp.write('forge.json', text))

  it('answers valid settings', () => {
    expect(reading(stringify(SETTINGS))).toEqual({ settings: SETTINGS, problems: null })
  })

  it('reads a file that starts with a byte order mark', () => {
    expect(reading(`\uFEFF${stringify(SETTINGS)}`).problems).toBeNull()
  })

  it('says why a file cannot be read', () => {
    expect(readSettingsFile(join(temp.path, 'absent.json'))).toEqual({
      settings: null,
      problems: ['It cannot be read: ENOENT.'],
    })
  })

  it('refuses a directory', () => {
    expect(readSettingsFile(temp.path).problems).toEqual(['It must be a regular file.'])
  })

  onPosix('refuses a pipe nobody writes to, without waiting for a writer', () => {
    const pipe = join(temp.path, 'pipe')
    execFileSync('mkfifo', [pipe])
    expect(readSettingsFile(pipe).problems).toEqual(['It must be a regular file.'])
  })

  onPosix('refuses a device that never ends', () => {
    expect(readSettingsFile('/dev/zero').problems).toEqual(['It must be a regular file.'])
  })

  it('reads a file of exactly the bound', () => {
    expect(reading(stringify(SETTINGS).padEnd(1048576)).problems).toBeNull()
  })

  it('refuses a file of one byte over the bound', () => {
    expect(reading(stringify(SETTINGS).padEnd(1048577)).problems).toEqual(['It must be at most 1 MiB.'])
  })

  it.each([6000, 500000])('refuses a file of %i nested lists', (levels) => {
    expect(reading(`${'['.repeat(levels)}${']'.repeat(levels)}`).problems).toEqual(['It nests deeper than any setting does.'])
  })

  it('names the place of a mistake in the JSON', () => {
    expect(reading(`{\n  "schema": 1\n  "site": "${SECRET}"\n}`).problems).toEqual(['It is not valid JSON, at line 3 column 3.'])
  })

  it('repeats nothing of a file the JSON parser would quote', () => {
    expect(reading(`{ "site": ${SECRET} }`).problems).toEqual([expect.not.stringContaining('secret')])
  })

  it('names the problems of several members together', () => {
    expect(reading(stringify({ ...SETTINGS, schema: 2, namespaces: ['Acme'], limits: { repos: 10 } })).problems).toEqual([
      '"schema" must be 1.',
      expect.stringContaining('"namespaces[0]" must be'),
      '"limits.repos" is not a setting.',
    ])
  })

  it('tells a secret beside a credential where it belongs', () => {
    const credentials = [{ name: 'peer', variable: 'FORGE_PEER', origin: 'https://peer.test', username: 'git', secret: SECRET }]
    expect(reading(stringify({ ...SETTINGS, outbound: ['https://peer.test'], credentials })).problems).toEqual([
      '"credentials[0].secret" is not a setting.',
      'A secret is never written in the settings: "variable" names the environment variable that holds it.',
    ])
  })

  it('refuses an address that carries a password, by its place alone', () => {
    const links = [{ label: 'Status', href: `https://reader:${SECRET}@status.test` }]
    expect(reading(stringify({ ...SETTINGS, site: { name: 'Spec', links } })).problems).toEqual([
      '"site.links[0].href" must not hold a user name or a password in its address.',
    ])
  })

  it('refuses an address that carries a token as its user name', () => {
    const links = [{ label: 'Status', href: `https://${SECRET}@status.test` }]
    expect(reading(stringify({ ...SETTINGS, site: { name: 'Spec', links } })).problems).toHaveLength(1)
  })

  it('refuses a file that holds no object', () => {
    expect(reading('null').problems).toEqual(['"settings" must be an object.'])
  })

  it('accepts the settings file the README shows', () => {
    const readme = readFileSync(createURL('../README.md', import.meta.url), 'utf8')
    const example = /```json\r?\n([^`]*)```/.exec(readme.slice(readme.indexOf('## The command')))
    expect(reading(example?.[1] as string).problems).toBeNull()
  })
})
