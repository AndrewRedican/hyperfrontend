# How to mirror a repository with GitHub

You will keep the same repository on your own [`@hyperfrontend/forge`](/docs/libraries/forge) instance and on GitHub, without pushing twice. While one of the two is down, the other still has your code.

A mirror has one direction. Choose by where people push:

| People push to | Set a mirror that | Result                                                   |
| -------------- | ----------------- | -------------------------------------------------------- |
| GitHub         | pulls             | Forge follows GitHub, and serves and backs up a copy     |
| Forge          | pushes            | GitHub follows Forge, and keeps its pull requests and CI |

To move from GitHub to Forge, start with a pull and change it to a push in step 5. To send a repository that began on Forge to GitHub, create an empty one there, without a README, and skip step 4.

## 1. Make a token on GitHub

Create a [fine-grained access token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) for the one repository. Give it "Contents: read" to follow GitHub, or "Contents: read and write" and "Workflows: read and write" to push to it. A public repository can be followed without a token.

## 2. Allow Forge to reach GitHub

Forge contacts only the origins its settings list. Add GitHub to [`outbound`](/docs/libraries/forge/service#api-ForgeSettings), and a credential that names the variable holding the token:

```json
"outbound": ["https://github.com"],
"credentials": [
  {
    "name": "github",
    "variable": "FORGE_GITHUB_TOKEN",
    "origin": "https://github.com",
    "username": "x-access-token"
  }
],
```

Put the token in the environment as `FORGE_GITHUB_TOKEN` and restart the instance.

## 3. Create the repository that holds the copy

Create it empty, under the default branch GitHub uses, with a token of yours that has the scope `admin`:

```bash
export FORGE=https://git.acme.example ADMIN=your-admin-token
curl -X PUT "$FORGE/-/api/v0/repositories/acme/app" \
  -H "authorization: Bearer $ADMIN" -H 'content-type: application/json' \
  -d '{ "visibility": "private", "defaultBranch": "main" }'
```

## 4. Follow GitHub

Set a mirror that pulls. For a public repository followed without a token, send `null` as the credential:

```bash
curl -X PUT "$FORGE/-/api/v0/repositories/acme/app/mirror" \
  -H "authorization: Bearer $ADMIN" -H 'content-type: application/json' \
  -d '{ "direction": "pull", "url": "https://github.com/acme/app.git", "credential": "github" }'
```

Within a minute Forge holds every branch and tag, though not GitHub's pull request refs (`refs/pull/*`), and it looks again each minute; [`FORGE_MIRROR_PULL_EVERY`](/docs/libraries/forge/service#environment) changes that. GitHub is the truth here: a branch deleted there is deleted on Forge, and a push to Forge is refused.

Stop here if people keep pushing to GitHub.

## 5. Make Forge the one you push to

Send the same request with the other direction. It takes effect at once:

```bash
curl -X PUT "$FORGE/-/api/v0/repositories/acme/app/mirror" \
  -H "authorization: Bearer $ADMIN" -H 'content-type: application/json' \
  -d '{ "direction": "push", "url": "https://github.com/acme/app.git", "credential": "github" }'
```

Then point each clone at Forge. Pull requests and CI stay on GitHub and see every push:

```bash
git remote set-url origin https://git.acme.example/acme/app.git
```

From now on, change branches on Forge only. When somebody merges a pull request on GitHub, its branch moves there and not on Forge, and Forge will not overwrite it. Fetch that branch from GitHub and push it to Forge to bring the two together.

## 6. Open the pull request from the command line, if you want to

Pull requests live on GitHub, so open them there with [`hf push`](/docs/guides/open-a-pull-request-when-you-push) through a second remote. Add it once in each clone:

```bash
git remote add github https://github.com/acme/app.git
git fetch github
git remote set-head github --auto
```

Push the branch to Forge first, then the same commit to GitHub with `hf push`. The branch reaches GitHub at the commit Forge holds, so the mirror finds the two equal, and the pull request opens on GitHub:

```bash
git push -u origin feature/login
npx hf push --change-request github feature/login --title="Add a login page"
```

That push signs in to GitHub as you, not as the mirror: your own token needs "Contents: read and write" to push and "Pull requests: read and write" to open.

## Check it worked

Push a commit to the side people push to, wait a minute, and read the mirror's state:

```bash
curl -s -H "authorization: Bearer $ADMIN" "$FORGE/-/api/v0/repositories/acme/app/mirror"
```

`lastError` is `null`, `lastSuccessAt` is recent, and `divergedCount` is 0. On a mirror that pushes, `lastMirrored` lists each branch and tag with the commit last sent; a mirror that pulls leaves it empty. Then compare the two. Both print the same commit:

```bash
git ls-remote https://github.com/acme/app.git main
git ls-remote https://git.acme.example/acme/app.git main
```

If `lastError` holds text, it is what GitHub answered; a token that lacks a permission says so there. If `divergedCount` is above 0, `diverged` names the branches that moved on GitHub by themselves. Forge tries a failed push again for about 40 minutes, and the next push to Forge sends everything that is missing.
