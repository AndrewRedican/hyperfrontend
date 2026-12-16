import { settingsProblems } from '@hyperfrontend/forge/service'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'

describe('the settings the service is built with', () => {
  it('are settings Forge takes', () => {
    expect(settingsProblems(config.immutable)).toEqual([])
  })

  it('leave the tenant to the library, so the instance is known to the central shield as `forge`', () => {
    expect(config.immutable.tenant).toBeUndefined()
  })

  it('leave the token prefix to the library', () => {
    expect(config.immutable.tokenPrefix).toBeUndefined()
  })

  it('send each credential to an origin the instance may contact', () => {
    expect(config.immutable.outbound).toEqual(expect.arrayContaining(config.immutable.credentials.map(({ origin }) => origin)))
  })
})
