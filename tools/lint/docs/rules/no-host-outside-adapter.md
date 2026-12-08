# no-host-outside-adapter

Code reaches the repository's host only through an adapter.

## Rule Details

The tooling and the sites of this repository talk to the host that keeps the repository (its CI, its pages, its interfaces) through adapters: directories that hold all of one provider's code, behind the contracts of `@hyperfrontend/forge`. Everything else holds the contracts and is handed an adapter where it is put together. This rule keeps it that way: outside an adapter, no text of the code names what is one provider's alone.

It reports, wherever a string, a template, JSX text or an identifier holds them:

- a variable a CI host hands a job, such as `GITHUB_SHA`
- a workflow command a CI host reads from a job's log, such as `::error`
- a host's own directory, such as `.github/`
- an address on a provider's host that is not a repository's home, such as an interface, a raw file or a pull request's page
- a path segment only a provider's pages are written with, such as `/blob/` or `/-/merge_requests/`

The words come from the host vocabulary that `@hyperfrontend/pipeline/host` exports, and the hosts from the address model's `HOSTNAMES`, so the rule spells none of them itself. Comments are not read, nor the sources of imports and exports.

A repository's home, such as `https://github.com/owner/name`, is allowed: a project declares the repository it belongs to once and builds every other address from it with `addressesOf`. A page that only looks like a home, such as a sponsorship page, is allowed for the same reason.

## Options

| Option       | Type       | Description                                                                                                                                                                     |
| ------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `exceptions` | `string[]` | Workspace-relative files the rule does not read, and directories, each ending in a slash, whose files it does not read: the adapters, and the few files that must name the host |

## Examples

### ❌ Incorrect

```ts
const sha = process.env['GITHUB_SHA']
const page = `${repository}/blob/main/${path}`
console.log(`::error::${message}`)
```

### ✅ Correct

```ts
const sha = host?.run.commit
const page = addressesOf(repository).file({ revision: { kind: 'branch', name: 'main' }, path })
say(host?.log.annotation?.('error', message) ?? message)
```

## When Not To Use It

- In an adapter directory, or a file that declares what the host is, such as a deployment's source or a service's trusted issuer; list those in `exceptions`
- In tests, which describe what an adapter reads and writes

## Related Rules

- [lib-ci-workflows](./lib-ci-workflows.md) - Wires every publishable library into the main workflow, from the same description of the host
