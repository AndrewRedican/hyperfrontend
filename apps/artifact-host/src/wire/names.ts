// note: A tenant's or a name's shape: one path segment of the router, lower-case, at most 63 characters.
const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/

// note: One part of npm's rule for a new package name: the scope after its `@`, or the name.
const PACKAGE_PART = /^[a-z0-9][a-z0-9._~-]*$/

// note: A release's digest: the SHA-256 of its manifest's bytes, as the store's digest rule writes it.
const DIGEST = /^[0-9a-f]{64}$/

// note: A number of a version core: digits with no leading zero, at most 15 of them, so it stays below 2^53.
const NUMBER = /^(?:0|[1-9][0-9]{0,14})$/

// note: A prerelease identifier: letters, digits and hyphens.
const IDENTIFIER = /^[0-9A-Za-z-]+$/

// note: An identifier made only of digits is a number, held to the rule of a number.
const DIGITS = /^[0-9]+$/

// note: The longest version the host takes: its store id `<name>/<version>` then stays inside the store's 256.
const LONGEST_VERSION = 128

// note: npm's longest package name.
const LONGEST_PACKAGE = 214

/** Why a version is not one the host takes. */
export type VersionProblem = 'version-build' | 'version-too-long' | 'version-invalid'

/**
 * Tells whether a text is a tenant's or a name's shape.
 *
 * @param value - The text, as a path segment or the settings give it.
 * @returns `true` for 1 to 63 lower-case letters, digits and hyphens that begin with a letter or a digit.
 *
 * @example A name and two that are not
 * ```typescript
 * isName('demo-clock-shell') // => true
 * isName('-clock') // => false
 * isName('@hyperfrontend/demo-clock-shell') // => false
 * ```
 */
export function isName(value: string): boolean {
  return NAME.test(value)
}

/**
 * Tells whether a text is a package name npm takes for a new package.
 *
 * @param value - The text the settings give.
 * @returns `true` for a lower-case name, scoped or not, of at most 214 characters.
 *
 * @example A scoped package
 * ```typescript
 * isPackageName('@hyperfrontend/demo-clock-shell') // => true
 * isPackageName('Demo') // => false
 * ```
 */
export function isPackageName(value: string): boolean {
  const parts = value.startsWith('@') ? value.slice(1).split('/') : [value]
  return (
    value.length <= LONGEST_PACKAGE && parts.length === (value.startsWith('@') ? 2 : 1) && parts.every((part) => PACKAGE_PART.test(part))
  )
}

/**
 * Tells whether a text is a release's digest.
 *
 * @param value - The text, as a path segment gives it.
 * @returns `true` for 64 lower-case hexadecimal characters.
 *
 * @example A digest
 * ```typescript
 * isDigest('74aa9ac95a2c2a146289dab02caf027afe9a9e3f4dea89ce87411b51d70cabce') // => true
 * isDigest('74AA') // => false
 * ```
 */
export function isDigest(value: string): boolean {
  return DIGEST.test(value)
}

/**
 * Finds why a text is not a version the host takes: the manifest's version rule, no build metadata, at most 128 characters, and every number
 * of it, the three of the core and each prerelease identifier made only of digits, at most 15 digits.
 *
 * @param value - The text, as a path or a manifest gives it.
 * @returns Null for a version the host takes, else the code of what is wrong.
 *
 * @example A version, one with build metadata and one past 2^53
 * ```typescript
 * versionProblem('0.3.0') // => null
 * versionProblem('1.0.0+a') // => 'version-build'
 * versionProblem('9007199254740992.0.0') // => 'version-invalid'
 * ```
 */
export function versionProblem(value: string): VersionProblem | null {
  if (value.includes('+')) {
    return 'version-build'
  }
  if (value.length > LONGEST_VERSION) {
    return 'version-too-long'
  }
  const dash = value.indexOf('-')
  const core = (dash === -1 ? value : value.slice(0, dash)).split('.')
  const prerelease = dash === -1 ? [] : value.slice(dash + 1).split('.')
  const holds =
    core.length === 3 &&
    core.every((number) => NUMBER.test(number)) &&
    prerelease.every((identifier) => IDENTIFIER.test(identifier) && (!DIGITS.test(identifier) || NUMBER.test(identifier)))
  return holds ? null : 'version-invalid'
}

/**
 * Tells whether a text is a version the host takes.
 *
 * @param value - The text, as a path, a query or the settings give it.
 * @returns `true` where {@link versionProblem} finds nothing.
 *
 * @example A prerelease and a version with a leading zero
 * ```typescript
 * isVersion('2.0.0-rc.1') // => true
 * isVersion('01.0.0') // => false
 * ```
 */
export function isVersion(value: string): boolean {
  return versionProblem(value) === null
}
