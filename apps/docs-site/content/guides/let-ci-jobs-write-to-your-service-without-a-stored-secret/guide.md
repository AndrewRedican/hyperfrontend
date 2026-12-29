# How to let CI jobs write to your service without a stored secret

You will let chosen jobs of your CI pipeline write to a service of your own, such as one that keeps reports, records releases or holds the state of your runs, with no key stored in the CI host at all. Each job proves which repository, branch and workflow it runs from with a short-lived token its host signs, and your service lets in only the jobs you name.

A stored key can be read by any workflow that can see it, and it works until someone remembers to rotate it. A workload token lives for minutes, is made for one audience, and says what ran, so a pull request's workflow cannot pass for your release job.

The service side comes with [`@hyperfrontend/server`](/docs/libraries/server), in its [`/identity`](/docs/libraries/server/identity) entry. The job side uses [`@hyperfrontend/forge`](/docs/libraries/forge), whose [`ciHostOf`](/docs/libraries/forge/any-host#api-ciHostOf) asks GitHub Actions, GitLab CI or Forgejo Actions for the token. The links marked "example" lead to the services and the pipeline of this project, whose jobs write their results this way.

## 1. Name the jobs that may write

A CI host signs tokens for every repository it runs, so a grant must pin your repository by the id the host gives it, and not only by name, which can be taken by someone else after a rename. It must also pin the branch and the workflow file, because a branch alone does not say which workflow ran on it.

On GitHub, read the repository's id with:

```bash
gh api repos/acme/shop --jq .id
```

The three claims to pin are `repository_id`, `ref` and `job_workflow_ref`, which names the file that defines the job: the [token claims](https://docs.github.com/en/actions/reference/security/oidc#oidc-token-claims) lists the rest. On GitLab, pin `project_id`, `ref`, `ref_type` to `branch`, `ref_protected` to `true` and `ci_config_ref_uri`, as its [token payload](https://docs.gitlab.com/ci/secrets/id_token_authentication/#token-payload) describes them.

## 2. Verify the tokens in the service

Describe each job as a grant for [`pinnedClaimMapper`](/docs/libraries/server/identity#api-pinnedClaimMapper), give it a subject and a role, and hand the issuer to [`createTokenVerifier`](/docs/libraries/server/identity#api-createTokenVerifier). [`bearerToken`](/docs/libraries/server/identity#api-bearerToken) reads the token from `Authorization`, and [`requireRole`](/docs/libraries/server/identity#api-requireRole) keeps the route to the jobs you granted:

```ts
// service.ts
import { chain, defineService, guard, health, jsonResponse, route, router, startService } from '@hyperfrontend/server'
import { asPort, defineEnvironment, optional } from '@hyperfrontend/server/environment'
import { bearerToken, createTokenVerifier, pinnedClaimMapper, requireIdentity, requireRole } from '@hyperfrontend/server/identity'

const releaseJob = {
  claims: [
    { claim: 'repository_id', value: '123456789' },
    { claim: 'ref', value: 'refs/heads/main' },
    { claim: 'job_workflow_ref', value: 'acme/shop/.github/workflows/release.yml@refs/heads/main' },
  ],
  subject: 'github:123456789:release',
  tenant: 'reports',
  roles: ['reports:write'],
  scopes: [],
}

const jobs = createTokenVerifier({
  issuers: [
    {
      issuer: 'https://token.actions.githubusercontent.com',
      audience: 'https://reports.example.com',
      jwksUri: 'https://token.actions.githubusercontent.com/.well-known/jwks',
      mapClaims: pinnedClaimMapper({ maxLifetimeMs: 600_000, grants: [releaseJob] }),
    },
  ],
})
const callers = requireIdentity([bearerToken(jobs)], { challenge: null })
const reports = new Map<string, unknown>()

const putReport = route(
  'PUT',
  '/v1/reports/:name',
  guard(chain(callers.step, requireRole('reports:write')), async (request, { principal }) => {
    reports.set(request.params.name, await request.body.json(1_048_576))
    return jsonResponse(200, { stored: request.params.name, by: principal.subject })
  })
)

export const service = defineService({
  environment: defineEnvironment({ http: { PORT: optional(asPort(), 8080) } }),
  start: (values, context) =>
    startService({ port: values.http.PORT, steps: [health(), router({ putReport })] }, { report: context.report }),
})
```

```ts
// main.ts
import { runService } from '@hyperfrontend/server'
import { service } from './service.js'

void runService(service)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/identity/claims.ts#L27-L68)

- **The audience** is a name of your service that no other service uses, such as its address. A token made for another audience is refused, so a job's token for one service cannot be replayed at another.
- **A pin compares whole texts.** There is no wildcard: grant a second branch or workflow with a second grant. The first grant whose pins all hold decides who the caller is.
- **[`maxLifetimeMs`](/docs/libraries/server/identity#api-PinnedClaimMapperOptions-prop-maxLifetimeMs) is in milliseconds.** GitHub's tokens fit within the ten minutes shown; a GitLab token lives as long as the job's timeout, so a job with an hour's timeout needs `3_600_000`.
- **For GitLab or Forgejo**, add an issuer for the host with its own key set address and grants. One verifier takes several issuers.

To keep the grants out of the code, put them in your settings and build the grants from them. [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/service.config.ts#L42-L65)

## 3. Let the job ask for a token

A job may ask for a token only when its workflow grants it. On GitHub Actions, give the job the [`id-token: write`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions) permission, and nothing more than it needs beside it: [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/.github/workflows/ci-main.yml#L90-L94)

```yaml
jobs:
  release:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: node upload-report.js
```

On GitLab CI, declare the token in the job, with the service's audience and a variable name of your choice:

```yaml
release:
  id_tokens:
    REPORTS_ID_TOKEN:
      aud: https://reports.example.com
  script:
    - node upload-report.js
```

## 4. Send the token with each write

In the job's script, read the host with [`ciHostOf`](/docs/libraries/forge/any-host#api-ciHostOf), ask [`workloadToken`](/docs/libraries/forge#api-CiHost-prop-workloadToken) for a token for your service's audience, and send it as a bearer token. [`idTokenVariables`](/docs/libraries/forge#api-CiHostOptions-prop-idTokenVariables) tells it which variable holds the token a GitLab job declared, and the other hosts ignore it:

```ts
// upload-report.ts, run by the CI job
import { appendFileSync, readFileSync } from 'node:fs'
import { ciHostOf } from '@hyperfrontend/forge/any-host'

const SERVICE = 'https://reports.example.com'

const files = {
  readText: (path: string) => readFileSync(path, 'utf8'),
  append: (path: string, text: string) => appendFileSync(path, text),
}
// GitLab hands a job the token its definition declares, in a variable of the job's choosing
const idTokenVariables = { [SERVICE]: 'REPORTS_ID_TOKEN' }
const { value: ci, reason } = ciHostOf(process.env, { files, idTokenVariables })
if (ci === null) throw new Error(reason)
if (ci.workloadToken === null) throw new Error('this job may not ask for a token')

const token = await ci.workloadToken(SERVICE)
const response = await fetch(`${SERVICE}/v1/reports/coverage`, {
  method: 'PUT',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: readFileSync('coverage.json'),
})
if (!response.ok) throw new Error(`${SERVICE} answered ${response.status}`)
console.log(await response.text())
```

`workloadToken` is `null` in a job whose workflow did not grant the permission. A job that writes many times can keep the token and ask for a new one shortly before it expires. [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/forge/src/runs/client/credential.ts#L50-L74)

## Check it worked

Run the workflow on the branch you granted. The job prints the subject the service read from its token:

```text
{"stored":"coverage","by":"github:123456789:release"}
```

The service's line for the write names how the caller proved itself:

```text
request method=PUT route=putReport status=200 outcome=sent ms=15 auth=bearer
```

Now run the same script from a workflow you did not grant, or from another branch. The service answers 401, and its line gives the reason:

```text
request method=PUT route=putReport status=401 outcome=sent ms=1 failure=token-unmapped
```

`token-unmapped` means the token is genuine and no grant matches it: compare the token's claims with your pins, and its lifetime with `maxLifetimeMs`. A request with no token at all is refused with `failure=unauthenticated`.
