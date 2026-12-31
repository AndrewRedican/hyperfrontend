import type { ShieldSettings } from './src/settings'

/**
 * The configuration the service-shield service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * `callers` is everyone who may call the shield, each with its own key: a consumer is a service that reads the list and reports offences, under its own name, which is the name its offences are recorded under; the operator decides by hand.
 * `reasons` is the codes the kernel lacks that a consumer reports: the gateway's for a request naming a host it does not forward, which the gateway defines the same way for when it runs without the shield.
 * `kin` is the ranges an offence from which only ever gets a window: GitHub's published ranges, where the pipeline's runners and the image proxy of the READMEs live. `edge` is the public services whose edge rules carry the IPv4 exclusions, on the plan's allowance of three rules each: the gateway, Forge, the artifact host and the demos, each under its name in the Railway configuration.
 */
const immutable: ShieldSettings = {
  tenant: 'hyperfrontend',
  callers: [
    { name: 'statistics', variable: 'SHIELD_KEY_STATISTICS', role: 'consumer' },
    { name: 'run-state', variable: 'SHIELD_KEY_RUN_STATE', role: 'consumer' },
    { name: 'artifact-host', variable: 'SHIELD_KEY_ARTIFACT_HOST', role: 'consumer' },
    { name: 'forge', variable: 'SHIELD_KEY_FORGE', role: 'consumer' },
    { name: 'gateway', variable: 'SHIELD_KEY_GATEWAY', role: 'consumer' },
    { name: 'feedback', variable: 'SHIELD_KEY_FEEDBACK', role: 'consumer' },
    { name: 'operator', variable: 'SHIELD_KEY_OPERATOR', role: 'operator' },
  ],
  reasons: [
    {
      code: 'scan.unknown-host',
      kind: 'exclude',
      title: 'Asked for a host the gateway does not serve',
      description:
        'Every name of ours that reaches the gateway is one it forwards; any other, such as its platform address, is what a scanner tries. An operator checking it by hand could send one, so it never excludes for long.',
      certainty: 'dubious',
      windowMs: 86400000,
      after: null,
    },
  ],
  kin: {
    ranges: [],
    github: { api: 'https://api.github.com', groups: ['actions', 'hooks', 'api', 'web', 'git'] },
  },
  edge: {
    api: 'https://backboard.railway.com/graphql/v2',
    environmentId: '3acfdb61-0fdf-4b37-ba66-18059dca55a1',
    targets: [
      { name: 'gateway', serviceId: '0f253e01-6079-4587-a55b-62d5b94f91e9' },
      { name: 'forge', serviceId: 'deff1c4f-328a-4ada-8720-6712878234a7' },
      { name: 'artifact-host', serviceId: 'f79a3396-43bb-481b-9be6-5a8ad768a6be' },
      { name: 'koi-pond', serviceId: '2fc82799-e5e5-42a7-b19c-221b7269b323' },
      { name: 'koi-vanilla', serviceId: 'f658587b-6246-4551-9252-f7b1e4946af5' },
      { name: 'koi-react', serviceId: 'ce5e3b7d-e928-4eb8-b665-e553af9c32da' },
      { name: 'koi-vue', serviceId: '26292ce6-3d2b-4323-973a-462186827f7f' },
      { name: 'koi-svelte', serviceId: 'bdb505a1-796d-40c6-b68c-58483e98f23a' },
      { name: 'koi-solid', serviceId: '6e6dda97-a25f-46ea-a4ac-d59ed249f45c' },
      { name: 'koi-preact', serviceId: 'b37aee0a-1c2d-4380-a50b-6d9b121d363d' },
      { name: 'koi-lit', serviceId: '83dc87f3-b4a1-4d39-8853-6b00f96ebb21' },
      { name: 'koi-angular', serviceId: '647b98ce-da66-404d-8e23-aab241a46667' },
      { name: 'clock', serviceId: 'bc75a828-f820-4916-9cfd-f5674a81bd61' },
      { name: 'heartbeat', serviceId: '38582339-e402-45b5-8dc9-6f066433d603' },
    ],
    ruleAllowance: 3,
    // why: the platform's answer states 1000 calls an hour for a project token (`ratelimit-policy`), and the shield stays a fifth under it
    callsPerHour: 800,
  },
}

export default { immutable }
