# hosts

The hosts the package knows: which provider a hostname belongs to, the repository a remote or a page names, and every address of that repository's pages.

Six are known: GitHub, GitLab, Bitbucket, Azure DevOps, Forgejo (Codeberg is an instance) and Forge. Like the address model it is built on, the entry is pure: no connection, no clock, no Node.js built-in.

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/forge/hosts/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/forge-anvil/hero.gif" alt="An anvil drawn in the package's mark stands on a floor over the repositoryAt chip, a hammer raised beside it; three hollow pieces cut in unlike shapes, a jagged shard over github.com, a stepped block over gitlab.com and a round pebble over codeberg.org, are each thrown in from the left and up onto the anvil, where the hammer swings down, sparks fly and the host's name goes out; what lies on the anvil each time is the same solid bar, glowing white, then amber and violet as it cools to blue, and the three identical bars come to rest in an even row over the RepositoryAddress chip">
  </a>
</p>

## Usage

### From a remote to an address

```typescript
import { addressesOf, repositoryAt } from '@hyperfrontend/forge/hosts'

const repository = repositoryAt('git@gitlab.com:group/team/app.git')

if (repository !== null) {
  const addresses = addressesOf(repository)

  addresses.commit('4f2a9c1') // => 'https://gitlab.com/group/team/app/-/commit/4f2a9c1'
  addresses.changeRequest('42') // => 'https://gitlab.com/group/team/app/-/merge_requests/42'
  addresses.file({
    revision: { kind: 'tag', name: 'v1.2.0' },
    path: 'src/index.ts',
    lines: { from: 3, to: 9 },
  })
  // => 'https://gitlab.com/group/team/app/-/blob/v1.2.0/src/index.ts#L3-9'
}
```

[`repositoryAt`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-repositoryAt) answers `null` for a host nobody claims and for a path the claimed scheme refuses. [`repositoryOfPage`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-repositoryOfPage) reads the repository from the address of any of its pages, and [`fromPackageShorthand`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-fromPackageShorthand) turns a manifest's shorthand (`gitlab:group/app`, or a bare `owner/name`) into the URL it stands for.

### Declare a host its name does not reveal

A hostname is resolved by [`hostOf`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/#api-hostOf) in a fixed order: a declared host, then a hostname a scheme claims exactly, then the naming habit of a self-managed instance (a hostname with the word gitlab in it is taken for GitLab). A host whose name says nothing is declared, with its web origin where that is not `https` on the default port. A Forge instance has no hostname of its own, so it is always declared.

```typescript
import { repositoryAt } from '@hyperfrontend/forge/hosts'

const declared = { 'code.example.com': { kind: 'forgejo', origin: 'http://code.example.com:3000' } } as const

repositoryAt('git@code.example.com:team/app.git', declared)?.base
// => 'http://code.example.com:3000/team/app'
```

## What each host writes

An address a host has no page for, or whose shape nobody has confirmed, is a `null` answer.

| Address              | GitHub | GitLab | Forgejo                | Bitbucket |      Azure DevOps      | Forge |
| -------------------- | :----: | :----: | ---------------------- | :-------: | :--------------------: | :---: |
| Clone                |   ✅   |   ✅   | ✅                     |    ✅     |           ✅           |  ✅   |
| Commit               |   ✅   |   ✅   | ✅                     |    ✅     |          null          |  ✅   |
| Compare              |   ✅   |   ✅   | Not the default branch |    ✅     | Not the default branch |  ✅   |
| File                 |   ✅   |   ✅   | Not the default branch |    ✅     |          null          |  ✅   |
| Directory, raw file  |   ✅   |   ✅   | Not the default branch |   null    |          null          |  ✅   |
| Issue, new issue     |   ✅   |   ✅   | ✅                     |   null    |          null          | null  |
| Change request       |   ✅   |   ✅   | ✅                     |   null    |          null          | null  |
| Read an address back |   ✅   |   ✅   | null                   |   null    |          null          |  ✅   |

- **Issues and change requests** share one count on GitHub and Forgejo, have a count each on GitLab, Bitbucket and Azure DevOps, and do not exist on Forge. The repository's host says which, so a caller knows whether a reference is an issue's or a change request's.
- **A remote keeps its whole path** on GitHub, GitLab and Bitbucket, where groups nest or a manifest may name a directory. Forgejo and Forge read the first two segments. Azure DevOps reads its three remote forms and always answers a repository on its one shared origin.
- **A new issue's form** takes what the host's form can take: GitLab's and Forgejo's drop labels and a form's own fields.
- **Reading an address back** takes the revision for one segment, so a file on a branch whose name holds a slash reads back with a wrong path.
