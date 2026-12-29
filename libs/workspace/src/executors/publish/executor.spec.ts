import type { ExecutorContext } from '../../runner/contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { logger } from '../shared/logger'
import { buildPublishArgs, isUnknownToRegistry, newNameHint, publishExecutor } from './executor'

describe('buildPublishArgs', () => {
  it('publishes with no flags when no option is set', () => {
    expect(buildPublishArgs({})).toEqual(['publish'])
  })

  it('passes every option set, provenance last', () => {
    expect(
      buildPublishArgs({
        dryRun: true,
        registry: 'https://registry.example',
        tag: 'next',
        access: 'public',
        otp: '123456',
        provenance: true,
      })
    ).toEqual([
      'publish',
      '--dry-run',
      '--registry',
      'https://registry.example',
      '--tag',
      'next',
      '--access',
      'public',
      '--otp',
      '123456',
      '--provenance',
    ])
  })

  it('attaches provenance to a real publish', () => {
    expect(buildPublishArgs({ tag: 'latest', access: 'public', provenance: true })).toEqual([
      'publish',
      '--tag',
      'latest',
      '--access',
      'public',
      '--provenance',
    ])
  })

  it('publishes without provenance when the option is false', () => {
    expect(buildPublishArgs({ provenance: false })).toEqual(['publish'])
  })
})

describe('isUnknownToRegistry', () => {
  it('reads a 404 from npm as a name the registry lacks', () => {
    expect(
      isUnknownToRegistry({ stderr: 'npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/never-seen' })
    ).toBe(true)
  })

  it.each([
    ['another failure of npm', { stderr: 'npm error code ETIMEDOUT' }],
    ['an error that carries no output', new Error('spawn npm ENOENT')],
    ['a value that is no error', null],
    ['a thrown string', 'E404'],
  ])('does not read %s as a name the registry lacks', (_, error) => {
    expect(isUnknownToRegistry(error)).toBe(false)
  })
})

describe('newNameHint', () => {
  it('names the package, why its publish cannot create it, and what does', () => {
    expect(newNameHint('@acme/widgets')).toEqual([
      'npm has never seen @acme/widgets.',
      'A trusted publisher cannot create a package, and one is attached only to a name that exists.',
      'Create the name from an npm login with `npm stage publish`, attach its publisher with `npm trust`, then publish again.',
    ])
  })
})

describe('publishExecutor', () => {
  it('reports at the information level, where its dry-run preview is written', async () => {
    logger.setLogLevel('error')
    await publishExecutor({ dryRun: true }, { root: '/no-workspace', projects: {} } as unknown as ExecutorContext)
    expect(logger.getLogLevel()).toBe('info')
  })
})
