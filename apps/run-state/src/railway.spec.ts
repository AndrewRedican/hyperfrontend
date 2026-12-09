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
 * Evaluates the Railway configuration the main pipeline applies before it deploys, and reads the environment it declares for one service.
 *
 * @param name - The service's name in the configuration.
 * @returns Its variables as the process would see them, with the port Railway sets.
 */
async function railwayEnvironment(name: string): Promise<Record<string, string>> {
  const definition = await railway(createRailwayContext({ environment: 'production' }), project)
  const resources: ResourceNode[] = (definition.resources ?? []).flat()
  const service = resources.find((resource) => resource.type === 'service' && resource.name === name)
  const variables = service?.type === 'service' ? (service.variables ?? {}) : {}
  return { PORT: '8080', ...Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, deployed(value)])) }
}

describe('the Railway configuration of run-state', () => {
  it('declares an environment the service boots with', async () => {
    expect(defineEnvironment(environmentShape(config.immutable)).check(await railwayEnvironment('run-state'))).toEqual([])
  })
})
