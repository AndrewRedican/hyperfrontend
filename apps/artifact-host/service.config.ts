import type { ArtifactHostSettings } from './src/settings'

/**
 * The configuration the service-artifact-host service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * `issuers` is who may publish: the CI host whose workload tokens the service verifies, under the service's own name for it, with the repository its workloads act for. A repository is found by the issuer's immutable id of it, and its one grant pins the ref, the pipeline definition and the deployment environment exactly, so only a job of the main run that declares the environment `artifact-host` can publish.
 * `keys` is for a caller with a secret; the deployed service holds none. `tenants` holds every name a release may be published under, its package, who publishes and reads it and what of it is withdrawn.
 * `publishLimits` is how many publishes one credential, and one name, may make: a reviewed change, never a variable of a deployment.
 */
const immutable: ArtifactHostSettings = {
  issuers: [
    {
      host: 'github',
      issuer: 'https://token.actions.githubusercontent.com',
      audience: 'hyperfrontend-artifact-host',
      jwksUri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
      repositoryClaim: 'repository_id',
      maxTokenLifetimeMs: null,
      repositories: [
        {
          repositoryId: '1137650466',
          tenant: 'hyperfrontend',
          grants: [
            {
              name: 'shells',
              role: 'releases:publish',
              claims: {
                ref: 'refs/heads/main',
                job_workflow_ref: 'AndrewRedican/hyperfrontend/.github/workflows/ci-main.yml@refs/heads/main',
                environment: 'artifact-host',
              },
            },
          ],
        },
      ],
    },
  ],
  keys: [],
  tenants: [
    {
      tenant: 'hyperfrontend',
      quotaBytes: 1073741824,
      names: [
        {
          name: 'demo-clock-shell',
          package: '@hyperfrontend/demo-clock-shell',
          visibility: 'public',
          publishers: ['github:1137650466:shells'],
          readers: [],
          withdrawn: [],
        },
        {
          name: 'demo-heartbeat-shell',
          package: '@hyperfrontend/demo-heartbeat-shell',
          visibility: 'public',
          publishers: ['github:1137650466:shells'],
          readers: [],
          withdrawn: [],
        },
        {
          name: 'demo-koi-pond-shell',
          package: '@hyperfrontend/demo-koi-pond-shell',
          visibility: 'public',
          publishers: ['github:1137650466:shells'],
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
