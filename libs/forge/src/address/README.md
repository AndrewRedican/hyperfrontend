# address

Names a repository on any host and the addresses of its pages, without knowing which host it is.

It holds the model the rest of the package writes addresses with: a point in history, a repository's address, the addresses of its pages, and the contract a host's address scheme meets. It names no host: the schemes of the hosts the package knows are in [`/hosts`](https://www.hyperfrontend.dev/docs/libraries/forge/hosts/).

It is pure. Nothing here opens a connection, reads a clock or imports a Node.js built-in.

## Usage

### Take a remote apart

[`parseRemote`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-parseRemote) reads the spellings Git and a manifest use: `https://`, `http://`, `git+https://`, `git://`, and the two SSH spellings for the user `git`. [`originOf`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-originOf) answers the web origin it stands for, and [`baseOf`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-baseOf) the home address, for a host no scheme claims.

```typescript
import { baseOf, originOf, parseRemote } from '@hyperfrontend/forge/address'

const remote = parseRemote('ssh://git@git.example.com:2222/team/app.git')
// => { protocol: 'ssh', hostname: 'git.example.com', port: 2222, path: 'team/app' }

if (remote !== null) {
  originOf(remote) // => 'https://git.example.com'
  baseOf(remote) // => 'https://git.example.com/team/app'
}
```

A port is read for what it is. The port of an HTTP remote is part of the web origin. The port of an SSH remote is SSH's, so the web origin is `https` on the default port. The short SSH spelling has no port: in `git@host:2222/team/app`, the digits are the first segment of the path.

### Write addresses for a host of your own

[`customAddresses`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-customAddresses) builds the addresses of a repository from the formatters a caller has. A member without a formatter answers `null`.

```typescript
import { customAddresses } from '@hyperfrontend/forge/address'

const base = 'https://code.example.com/team/app'
const addresses = customAddresses({ base }, { commit: (id) => `${base}/changes/${id}` })

addresses.commit('4f2a9c1') // => 'https://code.example.com/team/app/changes/4f2a9c1'
addresses.issue('12') // => null
```

### Write a scheme for a host

A scheme is an object that meets [`AddressScheme`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-AddressScheme): which hostnames it claims, how it reads a repository from a remote and from a page, and the [`WebAddresses`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-WebAddresses) it writes for one repository. Every member that writes an address answers `string | null`, and `null` means the host has no such page or nobody has confirmed its shape.

## What the model fixes

- A point in history is a [`Revision`](https://www.hyperfrontend.dev/docs/libraries/forge/address/#api-Revision) and carries its kind (the default branch, a branch, a tag or a commit), because some hosts write each into an address differently.
- A repository is an origin and a path of any depth. No member is an owner and a name.
- A name, an id and a path are text, not address text: a scheme percent-encodes what an address cannot hold, and a slash stays a slash.
- Every value answered is frozen.
