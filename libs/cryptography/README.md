# @hyperfrontend/cryptography

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-cryptography" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-cryptography" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/cryptography">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/cryptography/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/cryptography/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/cryptography/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/cryptography/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/cryptography">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/cryptography/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/cryptography/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/cryptography/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/cryptography/tree-shaking.svg" alt="Tree Shakeable">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/cryptography/isomorphic.svg" alt="Isomorphic">
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/cryptography/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/cryptography-envelope/hero.gif" alt="The secret sk_live_9f2c41 sealed into an envelope: random salt and IV blocks grow beside it, its characters scramble into ciphertext, a tag and a padlock close it; the same secret sealed a second time comes out different everywhere; the right key opens the first envelope back to the secret and a wrong key leaves the second one shut with a cross on its lock">
  </a>
</p>

Password-based encryption, key agreement and hashing with the same API in the browser and in Node.js.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/cryptography/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fcryptography)

## What is @hyperfrontend/cryptography?

@hyperfrontend/cryptography puts the platform's own cryptography, the Web Crypto API in browsers and `node:crypto` in Node.js, behind a few calls that choose the algorithms and parameters for you. Encrypting a string under a password takes one call, and the same code runs in either runtime with only the import changed.

It is not a general-purpose toolkit: there is no RSA, no signing and no choice of cipher. For those, use the platform API directly.

### Key Features

- **[Password encryption in one call](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-encrypt)** - AES-GCM under a PBKDF2-SHA256 key, with a fresh salt and IV packed into every ciphertext
- **Same API in the browser and in Node.js** - Identical names and signatures, and a value encrypted in one runtime decrypts in the other
- **[Session key agreement](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-createKeyAgreement)** - Ephemeral P-256 ECDH and HKDF expansion into keys that seal a stream of messages
- **[In-memory vault](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-createVault)** - Labelled values held encrypted behind a generated password, optionally closing after the first read
- **[Time-window values](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-getTimeBasedPasswords)** - The same rotating value on two machines from the UTC clock alone; not a secret by itself
- **[Hashing](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-createHash)** - SHA-256, SHA-384 or SHA-512 as a hex string
- **No third-party cryptography** - Every primitive is the runtime's own; the published package declares no dependencies

### Architecture Highlights

Every key the library derives or generates is a non-extractable `CryptoKey`: code can use it to encrypt or decrypt, but can never read its bytes.

## Why Use @hyperfrontend/cryptography?

The alternative is the Web Crypto API itself, or `node:crypto` on a server. Both are sound, but they leave the decisions to you: a key derivation and its work factor, a fresh salt and IV for every message, a byte layout that carries them beside the ciphertext, and a second implementation for the other runtime. This package makes those decisions once, the same way in both runtimes, so encryption code can live in shared modules.

### Values two systems agree on without a round-trip

Two systems that need the same short-lived value, such as a rotating cache key, can each derive it from the UTC time window, with no database or network between them. [`getTimeBasedPasswords`](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-getTimeBasedPasswords) also returns the previous and next window's value, so a receiver tolerates a peer whose clock is one window out. The value comes from the clock alone: anyone who knows the window can compute it. Combine it with a secret before relying on it as a credential.

### Secrets kept out of debugger views and logs

Sensitive values in plain variables, such as API keys or card numbers, show up in debugger views and accidental logs. [`createVault`](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-createVault) keeps them encrypted in memory behind a password it hands out once, and single-use mode closes the vault after the first read. The password lives in the same process, so this guards against accidental exposure, not against code running in that process.

## Installation

```bash
npm install @hyperfrontend/cryptography
```

## Quick Start

```typescript
import { encrypt, decrypt, createVault, getTimeBasedPasswords } from '@hyperfrontend/cryptography/browser'
// in Node.js, import the same names from '@hyperfrontend/cryptography/node'

// Password encryption: the salt and IV travel inside the ciphertext
const encrypted = await encrypt('Sensitive data', 'secure-password')
const decrypted = await decrypt(encrypted, 'secure-password') // 'Sensitive data'

// Encrypted in-memory storage; getPassword() hands the password out once, then returns null
const vault = createVault()
await vault.write('api-key', 'sk-1234567890')
const vaultPassword = vault.getPassword()
if (vaultPassword !== null) {
  const value = await vault.read('api-key', vaultPassword) // 'sk-1234567890'
}

// Time-window values: the window is counted in minutes, so this is a 5-minute window
const windows = getTimeBasedPasswords(new Date(), 5)
const current = await windows.current()
const previous = await windows.previous() // accept a peer one window behind
```

## API Overview

Import from [`/browser`](https://www.hyperfrontend.dev/docs/libraries/cryptography/browser/) in a page or a worker, and from [`/node`](https://www.hyperfrontend.dev/docs/libraries/cryptography/node/) in Node.js. Browsers expose Web Crypto only in a secure context (HTTPS or localhost), so outside one the browser binding fails. [`/common`](https://www.hyperfrontend.dev/docs/libraries/cryptography/common/) holds the helpers that need no platform crypto, for code that runs in both.

The API has two layers, and choosing between them is most of the work.

The password layer manages everything but the password. [`encrypt`](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-encrypt) packs a fresh salt and IV into each result, and [`decrypt`](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-decrypt) needs only that result and the password. [`createVault`](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-createVault) builds on the same calls. The guide to [encrypting a string with a password](https://www.hyperfrontend.dev/docs/guides/encrypt-a-string-with-a-password/) covers storing the result and handling a wrong password.

The session layer hands you the key and the nonce instead, which is what a stream of messages needs. Two parties agree a secret, expand it into one-way keys, then seal each message under its own nonce:

```typescript
import { createKeyAgreement, expandKey, getRandomValues, open, seal } from '@hyperfrontend/cryptography/browser'

const text = new TextEncoder()
const alice = await createKeyAgreement()
const bob = await createKeyAgreement() // in practice, the peer's side
const salt = getRandomValues(16) // chosen per session, sent in the clear
const info = text.encode('chat/alice-to-bob')

// Each side sends its publicKey and computes the same secret from the other's
const aliceSecret = await alice.deriveSecret(bob.publicKey)
const bobSecret = await bob.deriveSecret(alice.publicKey)
const sendKey = await expandKey(aliceSecret, salt, info, ['encrypt'])
const receiveKey = await expandKey(bobSecret, salt, info, ['decrypt'])

// A message counter as the nonce never repeats under the key
const nonce = new Uint8Array(12) // message 0
const header = text.encode('message 0') // authenticated, not encrypted
const sealed = await seal(sendKey, nonce, header, text.encode('hello'))
const opened = await open(receiveKey, nonce, header, sealed) // 'hello'
```

That control costs one rule: a nonce must never repeat under the same key. A per-message counter under a per-session key satisfies it. When the two sides share a password instead of a handshake, [`stretchPassword`](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-stretchPassword) replaces the agreement. [@hyperfrontend/network-protocol](https://www.hyperfrontend.dev/docs/libraries/network-protocol/) builds its envelope on this layer.

Hashing, random bytes and the time-window values sit beside both layers. Every signature, option and error is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/cryptography/#api-reference).

## Compatibility

Runs on the Node.js versions the [Node.js support policy](https://www.hyperfrontend.dev/docs/node-support/) covers, and in any browser or web worker that provides the Web Crypto API in a secure context.

<!-- hf:media start id="runtimes" scene="runtimes-cryptography" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 22 or later, evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 22   |    ✅     |
| Modern Browsers |    ✅     |
| Web Workers     |    ✅     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

### Output Formats

| Format | File                                                      | Tree-Shakeable |
| ------ | --------------------------------------------------------- | :------------: |
| ESM    | `browser/index.mjs`, `node/index.mjs`, `common/index.mjs` |       ✅       |
| CJS    | `browser/index.cjs`, `node/index.cjs`, `common/index.cjs` |       ❌       |
| IIFE   | `bundle/index.iife.min.js` (the browser binding)          |       ❌       |
| UMD    | `bundle/index.umd.min.js` (the browser binding)           |       ❌       |

### CDN Usage

```html
<!-- unpkg -->
<script src="https://unpkg.com/@hyperfrontend/cryptography"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/cryptography"></script>

<script>
  const { createHash, encrypt, decrypt } = HyperfrontendCryptography
</script>
```

**Global variable:** [`HyperfrontendCryptography`](https://www.hyperfrontend.dev/docs/libraries/cryptography/browser/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/cryptography.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

- Used by [@hyperfrontend/network-protocol](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/network-protocol) for secure message encryption
- Looking for cross-window messaging with built-in encryption? See [@hyperfrontend/nexus](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/nexus)

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
