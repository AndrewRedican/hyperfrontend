import { webcrypto } from 'node:crypto'

// why: reading the getter is free of effects, but a bundler cannot know that of a member read, so the read is a call it may drop when unused
/**
 * The runtime's Web Crypto `SubtleCrypto` interface, for the primitives this package does not
 * wrap. A runtime that lacks Web Crypto fails at the first call, with an error naming the
 * remedy, rather than when the entry point is imported.
 */
export const subtle = /*#__PURE__*/ (() => webcrypto.subtle as SubtleCrypto)()
