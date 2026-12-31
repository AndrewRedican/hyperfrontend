import type { ResourceNode, VariableValue } from 'railway/iac'
import { createRailwayContext, project } from 'railway/iac'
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
 * Reads the environment the Railway configuration declares for one service, as the process would see it.
 *
 * @param name - The service's name in the configuration.
 * @returns Its variables, with the port Railway sets.
 */
async function railwayEnvironment(name: string): Promise<Record<string, string>> {
  const variables = await declaredVariables(name)
  return { PORT: '8080', ...Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, deployed(value)])) }
}

describe('the Railway configuration of feedback', () => {
  it('declares an environment the service boots with', async () => {
    expect(defineEnvironment(environmentShape(config.immutable)).check(await railwayEnvironment('feedback'))).toEqual([])
  })

  it("knows the gateway by the gateway's own key for it, referenced so the secret lives in one place", async () => {
    expect((await declaredVariables('feedback'))['FEEDBACK_GATEWAY_KEY']).toEqual({
      type: 'literal',
      value: '${{gateway.GATEWAY_KEY_FEEDBACK}}',
    })
  })

  it('is reached by the gateway at the private name Railway gives the service by default', async () => {
    expect((await railwayEnvironment('gateway'))['GATEWAY_ORIGIN_FEEDBACK']).toBe('http://feedback.railway.internal:8080')
  })
})
