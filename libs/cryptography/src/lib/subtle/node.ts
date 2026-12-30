import { webcrypto } from 'node:crypto'

// why: reading the getter is free of effects, but a bundler cannot know that of a member read, so the read is a call it may drop when unused
/**
 * The Web Crypto `SubtleCrypto` interface of `node:crypto`.
 */
export const subtle = /*#__PURE__*/ (() => webcrypto.subtle as SubtleCrypto)()
