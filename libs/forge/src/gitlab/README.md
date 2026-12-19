# gitlab

The merge requests of a project on GitLab, self-managed or not. It implements [`ChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequests) over GitLab's REST API, on the global `fetch`: which merge request a branch or a commit belongs to, opening one, and keeping a note on it. It imports no Node.js built-in and calls no command-line tool.

## Usage

```typescript
import { gitlabChangeRequests, gitlabEnvironment } from '@hyperfrontend/forge/gitlab'
import { repositoryAt } from '@hyperfrontend/forge/hosts'

const repository = repositoryAt('git@gitlab.com:acme/team/app.git')
const { value: changes, reason } = gitlabChangeRequests(gitlabEnvironment(repository, process.env))

if (changes === null) {
  console.log(reason)
} else {
  const request = {
    headBranch: 'feature/login',
    baseBranch: 'main',
    title: 'Add a login page',
    body: 'Closes the last gap of the sign-in flow.',
  }
  const { id, url } = (await changes.find(request.headBranch, request.baseBranch)) ?? (await changes.open(request))

  console.log(url) // => https://gitlab.com/acme/team/app/-/merge_requests/42
  await changes.setNote(id, 'preview', 'The preview is ready.')
}
```

[`gitlabChangeRequests`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabChangeRequests) answers the capability, or `null` with one sentence that says why: no repository, one on another host, no token, or an API over plain HTTP. It asks the host nothing to find out. A call that fails rejects with a [`ForgeError`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError), whose [`kind`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError-prop-kind) says whether GitLab refused, did not answer, or asked to wait.

## The token and the API

[`gitlabEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/gitlab/#api-gitlabEnvironment) reads the token from GITLAB_TOKEN, and the API's root from CI_API_V4_URL. Both are for the server CI_SERVER_URL names, or gitlab.com without it. For a project anywhere else it answers no token. The token a CI job is given by itself is not read: GitLab lets it neither open a merge request nor write a note.

A [`HostEnvironment`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment) written by hand does the same with a token from elsewhere. Without an [`apiRoot`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-HostEnvironment-prop-apiRoot) the API is `/api/v4` below the project's web origin; an instance mounted below a path needs one. Its repository path must leave the mount out, as an SSH remote does: an HTTPS remote that still holds it answers no capability, with that as the reason. The token needs the scope named api, which covers reading and writing.

## What each member asks GitLab

An id is the number a merge request has in its project.

| Member       | Request                                                  | Read as                                                                                                                                              |
| ------------ | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open         | `POST merge_requests`                                    | A second one for the same source and target branch is refused, with GitLab's own sentence                                                            |
| Find         | `GET merge_requests?state=opened&source_branch=<branch>` | Only one whose source project is its target project. One branch may have an open one per base: name the base too, or the one opened last is answered |
| Get          | `GET merge_requests/<number>`                            | One that is locked is being merged, and still open                                                                                                   |
| For a commit | `GET repository/commits/<id>/merge_requests`             | The merged one of this project whose merge commit or squashed commit it is, or whose last commit it is where the merge only moved the branch forward |
| Keep a note  | `merge_requests/<number>/notes`                          | A note of a person or a tool; what GitLab writes itself is passed over                                                                               |

## Bounds

- **The token goes to one origin.** A redirect is followed on the same origin only, which is what a renamed repository answers, and the address a host gives for a next page is never requested.
- **An incomplete answer is an error.** A list is read to its end, and one of more than 10,000 records rejects. So does an answer of more than 32 MiB, or a request that takes longer than 30 seconds.
- **A failure quotes the host**, in one line, with the token cut out.
- **A note is found by its first line**, the HTML comment `<!-- forge-note:preview -->` for the key preview. A tool that keeps its own notes passes its own prefix as [`notePrefix`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ChangeRequestOptions-prop-notePrefix), so its notes and another tool's never meet. A key is lower-case words joined by hyphens. It counts only in a note of the token's own user, so a note kept with another user's token is not replaced. A token that may not read its own user, for want of the scope named read_user or the one named api, is refused, and nothing is written.
- **Two notes are possible for a moment.** Two calls at the same moment may post two notes; the next call for the key keeps one.
- **GitLab runs quick actions.** A line of a description or a note that starts with one, such as `/merge`, is carried out as the token's user. Put text somebody else wrote in a fenced block.
