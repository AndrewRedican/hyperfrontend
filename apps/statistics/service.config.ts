/**
 * The configuration the service-statistics service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * `packages` is every package whose download history the service collects, by full npm name. A package is listed from the commit that adds its library, ahead of its first release: until npm knows it, the service reports it as pending and asks again on its next collection.
 * `isomorphic` is every tracked package whose library declares isomorphic entry points: the packages the isomorphic badge marks.
 * `repository` is the repository whose stars, licence and contributors the repository's badges show, read through the adapter of its host. `upstream` is where npm and the host's API answer.
 * `issuers` is who may write size reports: each CI host whose workload tokens the service verifies, with the repositories its workloads may write for, found by the issuer's immutable id of the repository, and each grant pinned exactly to one ref and one pipeline definition.
 */
export default {
  immutable: {
    packages: [
      '@hyperfrontend/builder',
      '@hyperfrontend/cryptography',
      '@hyperfrontend/data-utils',
      '@hyperfrontend/features',
      '@hyperfrontend/forge',
      '@hyperfrontend/function-utils',
      '@hyperfrontend/immutable-api-utils',
      '@hyperfrontend/json-utils',
      '@hyperfrontend/linter',
      '@hyperfrontend/list-utils',
      '@hyperfrontend/logging',
      '@hyperfrontend/network-protocol',
      '@hyperfrontend/nexus',
      '@hyperfrontend/project-scope',
      '@hyperfrontend/questions',
      '@hyperfrontend/random-generator-utils',
      '@hyperfrontend/server',
      '@hyperfrontend/state-machine',
      '@hyperfrontend/string-utils',
      '@hyperfrontend/testing',
      '@hyperfrontend/time-utils',
      '@hyperfrontend/ui-utils',
      '@hyperfrontend/versioning',
      '@hyperfrontend/workspace',
    ],
    isomorphic: ['@hyperfrontend/cryptography', '@hyperfrontend/network-protocol', '@hyperfrontend/string-utils'],
    repository: 'https://github.com/AndrewRedican/hyperfrontend',
    upstream: {
      npmRegistry: 'https://registry.npmjs.org',
      npmDownloads: 'https://api.npmjs.org/downloads',
      repositoryApi: 'https://api.github.com',
    },
    issuers: [
      {
        host: 'github',
        issuer: 'https://token.actions.githubusercontent.com',
        audience: 'hyperfrontend-statistics',
        jwksUri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
        repositoryClaim: 'repository_id',
        repositories: [
          {
            repositoryId: '1137650466',
            grants: [
              {
                name: 'main',
                role: 'sizes:write',
                refClaim: 'ref',
                refPattern: 'refs/heads/main',
                definitionClaim: 'job_workflow_ref',
                definitionPattern: 'AndrewRedican/hyperfrontend/.github/workflows/ci-main.yml@refs/heads/main',
              },
            ],
          },
        ],
      },
    ],
  },
}
