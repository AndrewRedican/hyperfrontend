# How to open a pull request when you push

One command will push your branch and open its pull request, or merge request, with the title and description you give it. Pushing the branch again finds the one already open, so the command is safe to run on every push. The same command works on GitHub, GitLab and Forgejo, because the host is read from the branch's remote.

The command is `hf push` from [`@hyperfrontend/workspace`](/docs/libraries/workspace/git-hooks). It runs `git push` with the arguments you give it, and after a successful push it proposes the branch to the remote's default branch.

The link marked "example" leads to the hooks of this repository, whose pushes open their pull requests this way.

## 1. Install the package

```bash
npm install --save-dev @hyperfrontend/workspace
```

`hf push` runs in a workspace of the package: `hf.json` and `hooks.config.ts` at the repository root. A repository that has neither yet gets both by hand. `hf.json` can start empty:

```bash
echo '{}' > hf.json
```

`hooks.config.ts` declares the settings with [`defineHooks`](/docs/libraries/workspace/git-hooks#api-defineHooks), none to start with:

```ts
// hooks.config.ts
import { defineHooks } from '@hyperfrontend/workspace/git-hooks'

export default defineHooks({})
```

## 2. Give it a token

`hf push` reads a token from the host's own variable, and only for the server that variable belongs to:

| Host    | Token           | For the server                                                  |
| ------- | --------------- | --------------------------------------------------------------- |
| GitHub  | `GH_TOKEN`      | github.com, ahead of `GITHUB_TOKEN`                             |
| GitHub  | `GITHUB_TOKEN`  | github.com, or the one `GITHUB_SERVER_URL` names                |
| GitLab  | `GITLAB_TOKEN`  | gitlab.com, or the one `CI_SERVER_URL` names                    |
| Forgejo | `FORGEJO_TOKEN` | the one `FORGEJO_SERVER_URL` names, which must be set beside it |

Otherwise it asks Git's credential helper for the host's web origin, without a prompt. A machine where `git push` over HTTPS already signs in usually needs nothing more.

For GitHub with the GitHub CLI, let it be Git's helper:

```bash
gh auth login
gh auth setup-git
```

A token kept anywhere else reaches `hf push` through a helper for that host alone, so it is sent to no other server:

```bash
git config credential.https://code.example.com.helper '!f() { echo username=token; echo "password=$MY_TOKEN"; }; f'
```

The token needs the right to open pull requests on the repository: on GitHub, "Pull requests: read and write"; on GitLab, the scope `api`; on Forgejo, the scope `write:repository`. `hf push` never prints it.

## 3. Declare a host of your own, if you have one

`hf push` knows `github.com`, `gitlab.com` and `codeberg.org`, and a server whose name says what it runs, such as `gitlab.example.com`. A server whose name does not say is declared in `hooks.config.ts` with the [`hosts`](/docs/libraries/workspace/git-hooks#api-ChangeRequestSettings-prop-hosts) setting:

```ts
// hooks.config.ts
import { defineHooks } from '@hyperfrontend/workspace/git-hooks'

export default defineHooks({
  changeRequests: {
    hosts: { 'code.example.com': { kind: 'forgejo', origin: 'https://code.example.com:8443' } },
  },
})
```

Give `origin` only where the server is not served over `https` on the default port. The token travels over `https` alone, except to a server on your own machine (`localhost` or `127.0.0.1`), where `http` works too. A credential helper that answers slowly, such as one that reads a vault over the network, takes up to 120 seconds with [`credentialTimeoutMs`](/docs/libraries/workspace/git-hooks#api-ChangeRequestSettings-prop-credentialTimeoutMs).

## 4. Push and open

```bash
npx hf push --change-request -u origin feature/login \
  --title="Add a login page" --body-file=PR.md
```

[`--title` and `--body-file`](/docs/libraries/workspace/git-hooks#change-requests) are optional: the title is otherwise the subject of the branch's only commit, or of its oldest, and the body is made of the commits. `--body-file=-` reads the body from standard input, and `--base=<branch>` proposes the branch to another branch than the remote's default. A mistyped flag or a body file that cannot be read stops the command before anything is pushed.

The remote's default branch is what a clone records. In a repository you created yourself and pushed, record it once:

```bash
git remote set-head origin --auto
```

## 5. Open one on every push, if you want to

Set [`open`](/docs/libraries/workspace/git-hooks#api-ChangeRequestSettings-prop-open) in `hooks.config.ts`, beside any `hosts` of step 3, and drop `--change-request`:

```ts
// hooks.config.ts
import { defineHooks } from '@hyperfrontend/workspace/git-hooks'

export default defineHooks({
  changeRequests: { open: true },
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/hooks.config.ts#L72-L75)

`--no-change-request` then pushes a single branch without opening anything. A push of a tag, of another branch, of the base branch itself, or with `--dry-run` or `--delete` never opens one.

## Check it worked

The last line `hf push` writes names the pull request:

```text
hf push: change request https://github.com/acme/app/pull/42
```

Push the branch again and the line ends in `(already open)`: the pull request was found, and its description was left as it was. A line starting `hf push: pushed;` means the branch was pushed and nothing was opened; the rest of the line says why, such as where a token comes from.
