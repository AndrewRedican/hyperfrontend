import { describe, expect, it } from '@hyperfrontend/testing'
import { sizeArguments } from './arguments'

/** The origins of the cases. */
const ORIGINS = { statistics: 'https://stats.test', registry: 'https://registry.test' }

describe('sizeArguments', () => {
  it('measures the version the manifest holds when none is named', () => {
    expect(sizeArguments(['lib-a'], ORIGINS)).toEqual({
      project: 'lib-a',
      local: false,
      afterPublish: false,
      version: null,
      statistics: 'https://stats.test',
      registry: 'https://registry.test',
    })
  })

  it('reads a named version', () => {
    expect(sizeArguments(['lib-a', '--version=1.2.0'], ORIGINS).version).toBe('1.2.0')
  })

  it('reads a named prerelease', () => {
    expect(sizeArguments(['lib-a', '--version', '2.0.0-rc.1'], ORIGINS).version).toBe('2.0.0-rc.1')
  })

  it('reads the packed build, the publish before it and other origins', () => {
    expect(
      sizeArguments(['lib-a', '--local', '--after-publish', '--statistics=https://other.test', '--registry=https://npm.test'], ORIGINS)
    ).toEqual(expect.objectContaining({ local: true, afterPublish: true, statistics: 'https://other.test', registry: 'https://npm.test' }))
  })

  it('refuses a command line that names no project', () => {
    expect(() => sizeArguments(['--version=1.0.0'], ORIGINS)).toThrow('name the project to measure')
  })

  it.each([['latest'], ['1.2'], ['v1.2.0'], ['1.2.0+build.5'], ['1.2.0/../../x'], ['1.2.0-'], ['1.2.0-rc/1']])(
    'refuses %s as a version',
    (version) => {
      expect(() => sizeArguments(['lib-a', `--version=${version}`], ORIGINS)).toThrow(`${version} is not a version npm publishes`)
    }
  )

  it('refuses a version beside the packed build', () => {
    expect(() => sizeArguments(['lib-a', '--local', '--version=1.0.0'], ORIGINS)).toThrow('--local measures the build')
  })

  it('refuses a flag it does not know', () => {
    expect(() => sizeArguments(['lib-a', '--versions=1.0.0'], ORIGINS)).toThrow("Unknown option '--versions'")
  })
})
