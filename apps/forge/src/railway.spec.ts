import type { ResourceNode, VariableValue } from 'railway/iac'
import { createRailwayContext, project } from 'railway/iac'
import { describe, expect, it } from '@hyperfrontend/testing'
import railway from '../../../.railway/railway'
import { service } from './service'

// note: What a reference to another service's variable reads as here: long enough for any key the instance asks for.
const STAND_IN = 'a-value-railway-fills-in-when-it-deploys'

// note: The values the owner sets by hand once the service exists, each shaped as the owner sets it: the generated domain, `k1:` and 32 random bytes in base64url, and the Google client's secret.
const SET_BY_HAND: Readonly<Record<string, string>> = {
  FORGE_ORIGIN: 'https://forge-production.up.railway.app',
  FORGE_SESSION_KEYS: 'k1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8',
  FORGE_GOOGLE_CLIENT_SECRET: 'a-secret-google-issues-the-client',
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
  const found = resources.find((resource) => resource.type === 'service' && resource.name === name)
  return found?.type === 'service' ? (found.variables ?? {}) : {}
}

/**
 * Reads the variables as the deployment hands them to the process, with the port Railway sets.
 *
 * @param variables - The variables as the configuration declares them.
 * @param kept - The value each kept variable holds, by name; a kept variable not named here is not set.
 * @returns The environment, with the text written in the configuration, a stand-in for a reference, and each kept variable's value.
 */
function deployedEnvironment(variables: Record<string, VariableValue>, kept: Readonly<Record<string, string>>): Record<string, string> {
  const environment: Record<string, string> = { PORT: '8080' }
  for (const [key, value] of Object.entries(variables)) {
    if (value.type === 'preserve') {
      if (key in kept) environment[key] = kept[key] as string
    } else
      environment[key] =
        value.type === 'literal' && typeof value.value === 'string' && !value.value.includes('${{') ? value.value : STAND_IN
  }
  return environment
}

describe('the Railway configuration of forge', () => {
  it('declares an environment the instance boots with once the owner has set the values kept by hand', async () => {
    expect(service.environment.check(deployedEnvironment(await declaredVariables('forge'), SET_BY_HAND))).toEqual([])
  })

  it('keeps by hand exactly the values the instance requires and the file cannot hold, so the first start names them and nothing else', async () => {
    expect(
      service.environment.check(deployedEnvironment(await declaredVariables('forge'), {})).map(({ name, problem }) => ({ name, problem }))
    ).toEqual([
      { name: 'FORGE_ORIGIN', problem: 'missing' },
      { name: 'FORGE_SESSION_KEYS', problem: 'missing' },
      { name: 'FORGE_GOOGLE_CLIENT_SECRET', problem: 'missing' },
    ])
  })
})
