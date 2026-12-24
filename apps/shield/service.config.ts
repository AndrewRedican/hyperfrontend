import type { ShieldSettings } from './src/settings'

/**
 * The configuration the service-shield service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * `callers` is everyone who may call the shield, each with its own key: a consumer is a service that reads the list and reports offences, under its own name, which is the name its offences are recorded under; the operator decides by hand.
 * `kin` is the ranges an offence from which only ever gets a window: GitHub's published ranges, where the pipeline's runners and the image proxy of the READMEs live. `edge` is the public services whose edge rules carry the IPv4 exclusions, on the plan's allowance of three rules each.
 */
const immutable: ShieldSettings = {
  tenant: 'hyperfrontend',
  callers: [
    { name: 'statistics', variable: 'SHIELD_KEY_STATISTICS', role: 'consumer' },
    { name: 'run-state', variable: 'SHIELD_KEY_RUN_STATE', role: 'consumer' },
    { name: 'artifact-host', variable: 'SHIELD_KEY_ARTIFACT_HOST', role: 'consumer' },
    { name: 'forge', variable: 'SHIELD_KEY_FORGE', role: 'consumer' },
    { name: 'gateway', variable: 'SHIELD_KEY_GATEWAY', role: 'consumer' },
    { name: 'operator', variable: 'SHIELD_KEY_OPERATOR', role: 'operator' },
  ],
  reasons: [],
  kin: {
    ranges: [],
    github: { api: 'https://api.github.com', groups: ['actions', 'hooks', 'api', 'web', 'git'] },
  },
  edge: {
    api: 'https://backboard.railway.com/graphql/v2',
    environmentId: '3acfdb61-0fdf-4b37-ba66-18059dca55a1',
    targets: [
      { name: 'statistics', serviceId: 'ec78af16-6ffe-4a2c-a845-e91f30b22514' },
      { name: 'run-state', serviceId: 'aab4d995-499b-4552-9ae6-da0eed35b136' },
      { name: 'forge', serviceId: 'deff1c4f-328a-4ada-8720-6712878234a7' },
    ],
    ruleAllowance: 3,
  },
}

export default { immutable }
