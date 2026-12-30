# registry

Asks the npm registry which versions of a package are published and what each holds, behind a [`Registry`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/models/#api-Registry) interface a release flow can be given.

## Absent is an answer, unavailable is not

Every lookup distinguishes a package or version that does not exist from a registry that did not answer. A missing package is a normal result: `null`, `false` or an empty list. A network failure, refused credentials, rate limiting, a server error or a timeout throws a [`RegistryUnavailableError`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/models/#api-RegistryUnavailableError) carrying the package, the operation and the reason, because no release decision may rest on an answer the registry never gave. A release flow therefore stops rather than treat an unreachable registry as an unpublished package and release a version that already exists.

## How the npm client asks

[`createNpmRegistry`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/npm/#api-createNpmRegistry) runs `npm view`, so it asks whichever registry npm is configured for, with npm's own credentials from `.npmrc`; its [`url`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/models/#api-RegistryConfig-prop-url) and [`authToken`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/models/#api-RegistryConfig-prop-authToken) options are not passed to npm. Answers, "not found" included, are cached in memory for [`cacheTtl`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/models/#api-RegistryConfig-prop-cacheTtl) milliseconds; failures are not cached.

```typescript
import { createNpmRegistry } from '@hyperfrontend/versioning/registry'

const registry = createNpmRegistry({ timeout: 30_000, cacheTtl: 300_000 })

const latest = await registry.getLatestVersion('@acme/app') // null if never published
const taken = await registry.isVersionPublished('@acme/app', '1.4.0')
const info = await registry.getVersionInfo('@acme/app', '1.3.0')
info?.gitHead // the commit the version was published from, when npm recorded one
```

A name that holds only npm's `0.0.0-stage` placeholder counts as never published.
