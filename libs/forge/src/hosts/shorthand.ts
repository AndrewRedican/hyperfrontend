import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

// note: npm's own prefixes, each with the origin it stands for; `gist` is a prefix of npm's and no host's scheme.
const PREFIX_ORIGINS: ReadonlyMap<string, string> = /*#__PURE__*/ createMap([
  ['github', 'https://github.com'],
  ['gitlab', 'https://gitlab.com'],
  ['bitbucket', 'https://bitbucket.org'],
  ['gist', 'https://gist.github.com'],
])

// note: A prefix is letters and nothing else, which is what tells it from a scheme with slashes or a user at a host.
const LETTERS = /^[a-zA-Z]+$/

/**
 * Answers the URL that npm's shorthand for a manifest's `repository` stands for: `github:owner/name`, `gitlab:`, `bitbucket:`
 * and `gist:` by their prefix, and a bare `owner/name` as GitHub's.
 *
 * @param value - The text of a manifest's `repository`.
 * @returns The URL, or `null` when the text is not shorthand: a URL, a remote, or a prefix npm does not have.
 *
 * @example Telling shorthand from a URL
 * ```typescript
 * import { fromPackageShorthand } from '@hyperfrontend/forge/hosts'
 *
 * fromPackageShorthand('gitlab:group/app') // => 'https://gitlab.com/group/app'
 * fromPackageShorthand('acme/app') // => 'https://github.com/acme/app'
 * fromPackageShorthand('https://github.com/acme/app') // => null
 * ```
 */
export function fromPackageShorthand(value: string): string | null {
  const trimmed = value.trim()
  const colon = trimmed.indexOf(':')
  if (colon > 0 && colon < trimmed.length - 1 && LETTERS.test(trimmed.slice(0, colon))) {
    const origin = PREFIX_ORIGINS.get(trimmed.slice(0, colon).toLowerCase())
    return origin === undefined ? null : `${origin}/${trimmed.slice(colon + 1)}`
  }
  const slash = trimmed.indexOf('/')
  const bare = slash > 0 && slash < trimmed.length - 1 && !trimmed.includes('/', slash + 1)
  return bare && !trimmed.includes('://') && !trimmed.startsWith('git@') ? `https://github.com/${trimmed}` : null
}
