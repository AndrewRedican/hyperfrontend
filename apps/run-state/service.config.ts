import type { RunStateSettings } from './src/settings'

/**
 * The configuration the service-run-state service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * `issuers` is who may write: each CI host whose workload tokens the service verifies, under the service's own name for it, with the repositories its workloads may write. A repository is found by the issuer's immutable id of it, never by a name that can be given to another, and each grant pins one role to a ref and to the pipeline definition a job was read from.
 * `coverageLeg` is the leg whose test tasks' coverage the coverage badges read: Linux, so a figure never moves with the platform a run happened to finish on. `keys` is for a CI host that issues no workload token; none is in use. `publicTenants` is which repositories anyone may read.
 * `writeLimits` is how many writes one credential, and one run, may make: both are part of what makes a contradicting report arrive, so they are fixed here and are no variable of a deployment.
 * A repository's `webhook` is where its host tells the service of the runs it queues before any of them writes: the variable its secret is read from, and the two pipeline workflows whose runs are listed. Until the secret is set the service takes no delivery.
 */
const immutable: RunStateSettings = {
  issuers: [
    {
      host: 'github',
      issuer: 'https://token.actions.githubusercontent.com',
      audience: 'hyperfrontend-run-state',
      jwksUri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
      repositoryClaim: 'repository_id',
      runClaim: 'run_id',
      attemptClaim: 'run_attempt',
      maxTokenLifetimeMs: null,
      repositories: [
        {
          repositoryId: '1137650466',
          tenant: 'hyperfrontend',
          runPagePrefix: 'https://github.com/AndrewRedican/hyperfrontend/actions/runs/',
          phases: [
            'plan',
            'binary-budget',
            'cla',
            'version-check',
            'push-tags',
            'release',
            'native-builds',
            'shells',
            'artifact-host',
            'other-checks',
            'portable',
          ],
          coverageLeg: 'linux',
          webhook: {
            variable: 'RUN_STATE_GITHUB_WEBHOOK_SECRET',
            workflows: ['.github/workflows/ci-pr.yml', '.github/workflows/ci-main.yml'],
          },
          grants: [
            {
              name: 'main',
              role: 'runs:main',
              refClaim: 'ref',
              refPattern: 'refs/heads/main',
              definitionClaim: 'job_workflow_ref',
              definitionPattern: '*/.github/workflows/ci-main.yml@refs/heads/main',
              commitClaim: 'sha',
            },
            {
              name: 'change',
              role: 'runs:change',
              refClaim: 'ref',
              refPattern: 'refs/pull/{change}/merge',
              definitionClaim: 'job_workflow_ref',
              definitionPattern: '*/.github/workflows/ci-pr.yml@*',
              commitClaim: null,
            },
          ],
        },
      ],
    },
  ],
  keys: [],
  publicTenants: ['hyperfrontend'],
  writeLimits: {
    perCredential: { limit: 600, perMs: 60000 },
    perRun: { limit: 6000, perMs: 60000 },
  },
}

export default { immutable }
