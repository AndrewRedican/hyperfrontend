import type { ResourceNode, VariableValue } from 'railway/iac'
import { createRailwayContext, project } from 'railway/iac'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import railway from '../../../.railway/railway'
import config from '../service.config'
import { environmentShape } from './environment'

// note: What a value Railway fills in at deploy time reads as here, a reference to another service's variable or one kept from the dashboard: long enough for any secret the service asks for.
const STAND_IN = 'a-value-railway-fills-in-when-it-deploys'

/**
 * Reads one variable as the deployment hands it to the process, with a stand-in for a value only Railway knows.
 *
 * @param value - The variable as the Railway configuration declares it.
 * @returns The text written in the configuration, or the stand-in for a reference or a kept value.
 */
function deployed(value: VariableValue): string {
  return value.type === 'literal' && typeof value.value === 'string' && !value.value.includes('${{') ? value.value : STAND_IN
}

/**
 * Evaluates the Railway configuration the main pipeline applies before it deploys, and reads the variables it declares for one service.
 *
 * @param name - The service's name in the configuration.
 * @returns Its variables as the configuration declares them.
 */
async function declaredVariables(name: string): Promise<Record<string, VariableValue>> {
  const definition = await railway(createRailwayContext({ environment: 'production' }), project)
  const resources: ResourceNode[] = (definition.resources ?? []).flat()
  const service = resources.find((resource) => resource.type === 'service' && resource.name === name)
  return service?.type === 'service' ? (service.variables ?? {}) : {}
}

/**
 * Reads the environment the configuration declares for one service, as the process would see it.
 *
 * @param name - The service's name in the configuration.
 * @returns Its variables, with the port Railway sets.
 */
async function railwayEnvironment(name: string): Promise<Record<string, string>> {
  return { PORT: '8080', ...fromEntries(entries(await declaredVariables(name)).map(([key, value]) => [key, deployed(value)])) }
}

describe('the Railway configuration of the artifact host', () => {
  it('declares an environment the service boots with', async () => {
    expect(defineEnvironment(environmentShape(config.immutable)).check(await railwayEnvironment('artifact-host'))).toEqual([])
  })

  it('declares both budgets of answer bytes, each with its reason, and leaves neither to a default', async () => {
    expect(await railwayEnvironment('artifact-host')).toMatchObject({
      ARTIFACT_HOST_BYTES_PER_HOUR: expect.stringMatching(/^[1-9][0-9]*$/),
      ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY: expect.stringMatching(/^[1-9][0-9]*$/),
    })
  })

  it('reads the client two hops back, as the platform edge in front of its own name hands it on', async () => {
    expect((await railwayEnvironment('artifact-host'))['ARTIFACT_HOST_TRUSTED_PROXY_HOPS']).toBe('2')
  })
})
