import type { ResourceNode, VariableValue } from 'railway/iac'
import { createRailwayContext, project } from 'railway/iac'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import railway from '../../../.railway/railway'
import { environmentShape } from './environment'

// note: What a reference to another service's variable reads as here: long enough for any key the gateway asks for.
const STAND_IN = 'a-value-railway-fills-in-when-it-deploys'

/**
 * Evaluates the Railway configuration the main pipeline applies before it deploys, and reads the variables it declares for one service.
 *
 * @param name - The service's name in the configuration.
 * @returns Its variables as the configuration declares them.
 */
async function declaredVariables(name: string): Promise<Record<string, VariableValue>> {
  const definition = await railway(createRailwayContext({ environment: 'production' }), project)
  const resources: ResourceNode[] = (definition.resources ?? []).flat()
  const found = resources.find((resource) => resource.type === 'service' && resource.name === name)
  return found?.type === 'service' ? (found.variables ?? {}) : {}
}

/**
 * Reads the variables as the deployment hands them to the process before anything is set by hand, with the port Railway sets.
 *
 * @param variables - The variables as the configuration declares them.
 * @returns The environment, with the text written in the configuration and a stand-in for a reference; a kept variable is not set.
 */
function deployedEnvironment(variables: Record<string, VariableValue>): Record<string, string> {
  const environment: Record<string, string> = { PORT: '8080' }
  for (const [key, value] of Object.entries(variables)) {
    if (value.type !== 'preserve')
      environment[key] =
        value.type === 'literal' && typeof value.value === 'string' && !value.value.includes('${{') ? value.value : STAND_IN
  }
  return environment
}

describe('the Railway configuration of gateway', () => {
  it('declares an environment the gateway boots with before any key is set', async () => {
    expect(defineEnvironment(environmentShape()).check(deployedEnvironment(await declaredVariables('gateway')))).toEqual([])
  })

  it('keeps by hand the key of each service behind it, so setting one is never planned for removal', async () => {
    const variables = await declaredVariables('gateway')
    expect(Object.keys(variables).filter((key) => variables[key]?.type === 'preserve')).toEqual([
      'GATEWAY_KEY_RUN_STATE',
      'GATEWAY_KEY_STATISTICS',
    ])
  })

  it('names the two services by different hosts', async () => {
    const environment = deployedEnvironment(await declaredVariables('gateway'))
    expect(environment['GATEWAY_HOST_RUN_STATE']).not.toBe(environment['GATEWAY_HOST_STATISTICS'])
  })
})
