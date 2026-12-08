import { describe, expect, it } from '@hyperfrontend/testing'
import { childEnvironment, PUBLISH_EXECUTOR, withheldVariables } from './credentials'

/** The host's credential variables of the cases, and the two a publish keeps. */
const CREDENTIALS = ['GITHUB_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'ACTIONS_RUNTIME_TOKEN']
const PROVENANCE = ['ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN']

describe('withheldVariables', () => {
  it.each([
    ['a test task of a main run', '@hyperfrontend/workspace:test', true],
    ['a publish of a pull request', PUBLISH_EXECUTOR, false],
    ['a task with no executor', null, true],
  ])('withholds every credential variable from %s', (_case, executor, main) => {
    expect(withheldVariables({ credentialVariables: CREDENTIALS, provenanceVariables: PROVENANCE, executor, main })).toEqual(CREDENTIALS)
  })

  it('lets a publish of a main run keep the variables a workload token is asked with, and nothing else', () => {
    expect(
      withheldVariables({ credentialVariables: CREDENTIALS, provenanceVariables: PROVENANCE, executor: PUBLISH_EXECUTOR, main: true })
    ).toEqual(['GITHUB_TOKEN', 'ACTIONS_RUNTIME_TOKEN'])
  })
})

describe('childEnvironment', () => {
  it('sets the entries on top and leaves the withheld names out of both', () => {
    expect(childEnvironment({ PATH: '/bin', GITHUB_TOKEN: 'secret' }, { CI: '1', OTHER: 'x' }, ['GITHUB_TOKEN', 'OTHER'])).toEqual({
      PATH: '/bin',
      CI: '1',
      GITHUB_TOKEN: undefined,
      OTHER: undefined,
    })
  })
})
