# How to make a tool work with any Git host

Your release script, changelog generator or bot will read the repository's own Git remote and work out the rest: the right link to a commit or a file, and a pull request opened in the right place. The same code then serves GitHub, GitLab and Forgejo, and moving a repository means changing its remote.

The steps build one script with [`@hyperfrontend/forge`](/docs/libraries/forge). Take the parts your tool needs.

## 1. Read the repository from the remote

```bash
npm install @hyperfrontend/forge
```

The script uses Node.js's `process` and `node:child_process`. From TypeScript 6 the compiler loads no `@types` package unless the project names it, so name Node's types in `tsconfig.json`:

```json
{ "compilerOptions": { "types": ["node"] } }
```

Hand the remote to [`repositoryAt`](/docs/libraries/forge/hosts#api-repositoryAt). It reads the HTTPS and the SSH form, and answers `null` for a host it does not know:

```ts
// host.ts
import { execSync } from 'node:child_process'
import { repositoryAt } from '@hyperfrontend/forge/hosts'

const remote = execSync('git remote get-url origin', { encoding: 'utf8' }).trim()

export const repository = repositoryAt(remote, {
  'code.acme.example': { kind: 'forgejo' },
})
```

The second argument declares a server of your own whose name does not say what it runs. Leave it out when you have none.

## 2. Write links

[`addressesOf`](/docs/libraries/forge/hosts#api-addressesOf) writes each address in the host's own format:

```ts
// links.ts
import { addressesOf } from '@hyperfrontend/forge/hosts'
import { repository } from './host.js'

const links = repository === null ? null : addressesOf(repository)

/** A commit as Markdown: a link where the host has a page for it, plain text where it has none. */
export function commitLink(id: string): string {
  const address = links?.commit(id) ?? null
  return address === null ? id.slice(0, 7) : `[${id.slice(0, 7)}](${address})`
}
```

Every address can be `null`, because [some hosts have no such page](/docs/libraries/forge/hosts#what-each-host-writes). Falling back to plain text, as here, keeps the tool working on all of them.

## 3. Pick the implementation for pull requests

Each host has an entry that answers the same [`ChangeRequests`](/docs/libraries/forge#api-ChangeRequests) interface. Choose by the repository's host, in one place:

```ts
// changes.ts
import { forgejoChangeRequests, forgejoEnvironment } from '@hyperfrontend/forge/forgejo'
import { githubChangeRequests, githubEnvironment } from '@hyperfrontend/forge/github'
import { gitlabChangeRequests, gitlabEnvironment } from '@hyperfrontend/forge/gitlab'
import { repository } from './host.js'

const { env } = process

export const { value: changes, reason } =
  repository?.host.kind === 'gitlab'
    ? gitlabChangeRequests(gitlabEnvironment(repository, env))
    : repository?.host.kind === 'forgejo'
      ? forgejoChangeRequests(forgejoEnvironment(repository, env))
      : githubChangeRequests(githubEnvironment(repository, env))
```

The token is read from `GITHUB_TOKEN`, `GITLAB_TOKEN` or `FORGEJO_TOKEN`. For a server of your own, name it as well, in `GITHUB_SERVER_URL`, `CI_SERVER_URL` or `FORGEJO_SERVER_URL`, so that a token is never sent to another one; Forgejo always needs it. When something is missing, `changes` is `null` and `reason` is a sentence you can print.

What the token must be allowed:

| Host    | Token                                                                                                                  |
| ------- | ---------------------------------------------------------------------------------------------------------------------- |
| GitHub  | A fine-grained token with "Pull requests: read and write", which covers the comments                                   |
| GitLab  | The scope `api`                                                                                                        |
| Forgejo | The scopes `write:repository`, `write:issue` and `read:user`: a note is recognised by its author, the token's own user |

## 4. Open a pull request, or find the one that is open

```ts
// open.ts
import { changes, reason } from './changes.js'

if (changes === null) {
  console.error(reason)
  process.exit(1)
}

const request = {
  headBranch: 'release/next',
  baseBranch: 'main',
  title: 'Release the next version',
  body: 'Opened by the release script.',
}
const { id, url } = (await changes.find(request.headBranch, request.baseBranch)) ?? (await changes.open(request))

await changes.setNote(id, 'checks', 'Every check passed.')
console.log(url)
```

Looking before opening makes the script safe to run again. The word `checks` is the note's key: the next run with the same key edits that comment and adds no second one.

`hf push` from `@hyperfrontend/workspace` opens and finds pull requests through the same contract: see [how to open a pull request when you push](/docs/guides/open-a-pull-request-when-you-push).

## Check it worked

Compile the files and, in a scratch clone whose remote you can change, print a commit's link on each host in turn:

```js
// print-link.mjs
import { commitLink } from './links.js'

console.log(commitLink('4f2a9c1'))
```

```bash
for host in github.com gitlab.com codeberg.org \
  code.acme.example unknown.example; do
  git remote set-url origin "git@$host:acme/app.git"
  node print-link.mjs
done
```

```text
[4f2a9c1](https://github.com/acme/app/commit/4f2a9c1)
[4f2a9c1](https://gitlab.com/acme/app/-/commit/4f2a9c1)
[4f2a9c1](https://codeberg.org/acme/app/commit/4f2a9c1)
[4f2a9c1](https://code.acme.example/acme/app/commit/4f2a9c1)
4f2a9c1
```

Then run `node open.js` without a token, which changes nothing and says what it needs:

```text
There is no token for https://github.com: GH_TOKEN or GITHUB_TOKEN holds one for github.com, or for the server GITHUB_SERVER_URL names.
```

With the token set, it prints the address of the pull request, and prints the same address when you run it again.
