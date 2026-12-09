import { describe, expect, it } from '@hyperfrontend/testing'
import { childConfiguration, childEnvironment } from './env'

const LAYOUT = { gitHome: '/data/git-home', gitConfig: '/data/git-home/gitconfig', hooks: '/data/git-home/hooks' }
const INHERITED = {
  PATH: '/usr/bin',
  HOME: '/home/someone',
  SystemRoot: 'C:\\Windows',
  TEMP: 'C:\\Temp',
  TMP: 'C:\\Tmp',
  PATHEXT: '.EXE',
  GIT_DIR: '/elsewhere',
}

/**
 * Reads the configuration pairs an environment carries.
 *
 * @param environment - A child's environment.
 * @returns Each pair as `key=value`, in order.
 */
function pairsOf(environment: Readonly<Record<string, string>>): string[] {
  return Array.from(
    { length: Number(environment['GIT_CONFIG_COUNT']) },
    (_, index) => `${environment[`GIT_CONFIG_KEY_${index}`]}=${environment[`GIT_CONFIG_VALUE_${index}`]}`
  )
}

describe('childEnvironment', () => {
  it('inherits nothing but the search path off Windows', () => {
    const environment = childEnvironment({
      platform: 'linux',
      layout: LAYOUT,
      inherited: INHERITED,
      protocol: null,
      outbound: null,
      pairs: [],
    })
    expect({
      ...environment,
      ...Object.fromEntries(
        Object.keys(environment)
          .filter((name) => name.startsWith('GIT_CONFIG_'))
          .map((name) => [name, 'pair'])
      ),
    }).toEqual({
      PATH: '/usr/bin',
      HOME: '/data/git-home',
      XDG_CONFIG_HOME: '/data/git-home',
      GIT_CONFIG_NOSYSTEM: 'pair',
      GIT_CONFIG_GLOBAL: 'pair',
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_COUNT: 'pair',
      ...Object.fromEntries(
        childConfiguration(LAYOUT.hooks).flatMap((_, index) => [
          [`GIT_CONFIG_KEY_${index}`, 'pair'],
          [`GIT_CONFIG_VALUE_${index}`, 'pair'],
        ])
      ),
    })
  })

  it('gives every child the bounds, the checks and no hooks', () => {
    expect(
      pairsOf(childEnvironment({ platform: 'linux', layout: LAYOUT, inherited: {}, protocol: null, outbound: null, pairs: [] }))
    ).toEqual([
      'core.hooksPath=/data/git-home/hooks',
      'core.packedGitLimit=128m',
      'core.packedGitWindowSize=16m',
      'core.deltaBaseCacheLimit=32m',
      'core.bigFileThreshold=16m',
      'pack.threads=1',
      'transfer.unpackLimit=1',
      'uploadpack.keepAlive=1',
      'receive.keepAlive=1',
      'receive.fsckObjects=true',
      'transfer.fsckObjects=true',
      'gc.auto=0',
      'maintenance.auto=false',
    ])
  })

  it('writes an empty search path when the service has none', () => {
    expect(childEnvironment({ platform: 'linux', layout: LAYOUT, inherited: {}, protocol: null, outbound: null, pairs: [] })['PATH']).toBe(
      ''
    )
  })

  it('takes the checked protocol of a transport call', () => {
    expect(
      childEnvironment({ platform: 'linux', layout: LAYOUT, inherited: {}, protocol: 'version=2', outbound: null, pairs: [] })[
        'GIT_PROTOCOL'
      ]
    ).toBe('version=2')
  })

  it('gives a call that contacts a remote its proxy, its authorities and its own pairs, in that order', () => {
    const environment = childEnvironment({
      platform: 'linux',
      layout: LAYOUT,
      inherited: {},
      protocol: null,
      outbound: { proxy: 'http://proxy.internal:3128', caFile: '/etc/ca.pem' },
      pairs: [['http.followRedirects', 'false']],
    })
    expect(pairsOf(environment).slice(-3)).toEqual([
      'http.proxy=http://proxy.internal:3128',
      'http.sslCAInfo=/etc/ca.pem',
      'http.followRedirects=false',
    ])
  })

  it('gives a remote call no route the instance did not state', () => {
    expect(
      pairsOf(
        childEnvironment({
          platform: 'linux',
          layout: LAYOUT,
          inherited: {},
          protocol: null,
          outbound: { proxy: null, caFile: null },
          pairs: [],
        })
      )
    ).toHaveLength(13)
  })

  it("takes the system's four variables on Windows and makes the home Forge's", () => {
    const environment = childEnvironment({
      platform: 'win32',
      layout: LAYOUT,
      inherited: INHERITED,
      protocol: null,
      outbound: null,
      pairs: [],
    })
    expect({
      SystemRoot: environment['SystemRoot'],
      TEMP: environment['TEMP'],
      TMP: environment['TMP'],
      PATHEXT: environment['PATHEXT'],
      USERPROFILE: environment['USERPROFILE'],
      GIT_DIR: environment['GIT_DIR'],
    }).toEqual({
      SystemRoot: 'C:\\Windows',
      TEMP: 'C:\\Temp',
      TMP: 'C:\\Tmp',
      PATHEXT: '.EXE',
      USERPROFILE: '/data/git-home',
      GIT_DIR: undefined,
    })
  })

  it('leaves out a system variable the service lacks on Windows', () => {
    expect(
      childEnvironment({ platform: 'win32', layout: LAYOUT, inherited: {}, protocol: null, outbound: null, pairs: [] })
    ).not.toHaveProperty('SystemRoot')
  })
})
