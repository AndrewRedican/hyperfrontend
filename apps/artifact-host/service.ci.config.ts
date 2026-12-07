import type { ArtifactHostSettings } from './src/settings'

/**
 * The configuration of the build the docs site runs locally in CI to round-trip its vendored shells: no issuer, one key whose secret is fresh
 * for every run, and the deployed tenant with each name published by that key. Its publish route has no challenge, since it reads no token.
 */
const immutable: ArtifactHostSettings = {
  issuers: [],
  keys: [{ name: 'local', variable: 'ARTIFACT_HOST_KEY_LOCAL', tenant: 'hyperfrontend', role: 'releases:publish' }],
  tenants: [
    {
      tenant: 'hyperfrontend',
      quotaBytes: 1073741824,
      names: [
        {
          name: 'demo-clock-shell',
          package: '@hyperfrontend/demo-clock-shell',
          visibility: 'public',
          publishers: ['key:local'],
          readers: [],
          withdrawn: [],
        },
        {
          name: 'demo-heartbeat-shell',
          package: '@hyperfrontend/demo-heartbeat-shell',
          visibility: 'public',
          publishers: ['key:local'],
          readers: [],
          withdrawn: [],
        },
        {
          name: 'demo-koi-pond-shell',
          package: '@hyperfrontend/demo-koi-pond-shell',
          visibility: 'public',
          publishers: ['key:local'],
          readers: [],
          withdrawn: [],
        },
      ],
    },
  ],
  publishLimits: {
    perCredential: { limit: 10, perMs: 60000 },
    perName: { limit: 60, perMs: 3600000 },
  },
}

export default { immutable }
