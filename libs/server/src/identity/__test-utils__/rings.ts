import type { KeyRing } from '../types'
import { createHash } from 'node:crypto'
import { asKeyRing } from '../key-ring'

/**
 * Writes the text of a key ring from labels: each label is a key id, and its secret is the SHA-256 of the label, so the same labels give the same ring in every run and no key is written anywhere.
 *
 * @param labels - The key ids, current first: one to four of `[a-z0-9][a-z0-9-]{0,15}`.
 * @returns The text `asKeyRing().read` accepts.
 *
 * @example Writing a ring of two keys
 * ```typescript
 * ringText('k2', 'k1') // 'k2:<43 characters>,k1:<43 characters>'
 * ```
 */
export function ringText(...labels: readonly string[]): string {
  return labels.map((label) => `${label}:${createHash('sha256').update(label).digest('base64url')}`).join(',')
}

/**
 * Builds a key ring from labels, through the reader a service uses.
 *
 * @param labels - The key ids, current first.
 * @returns What `asKeyRing().read` makes of the text of those labels.
 *
 * @example Building the ring of a spec
 * ```typescript
 * const keys = ringOf('k1')
 * keys.ids // ['k1']
 * ```
 */
export function ringOf(...labels: readonly string[]): KeyRing {
  return asKeyRing().read(ringText(...labels)) as KeyRing
}
