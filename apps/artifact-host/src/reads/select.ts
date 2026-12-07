import type { Range, SemVer } from '@hyperfrontend/versioning/semver/models'
import { maxSatisfying } from '@hyperfrontend/versioning/semver/compare'
import { parseRange, parseVersion } from '@hyperfrontend/versioning/semver/parse'

// note: The longest range read: node-semver's longest version, which covers any range a person writes.
const LONGEST_RANGE = 256

// note: Rule 2, the only characters a range may hold: no `+`, since build metadata means nothing in a range.
const ALLOWED = /^[0-9A-Za-z.*^~<>=| -]+$/

// note: Rule 4, a hyphen without a space on each side, which is a prerelease or a hyphen range npm does not read.
const BARE_HYPHEN = /(?:^|[^ ])-|-(?:[^ ]|$)/

// note: Rule 5, a number after a wildcard, which npm refuses and the parser reads as a version of its own.
const NUMBER_AFTER_WILDCARD = /[xX*]\.[0-9]/

// note: Rule 6, a run of more than 15 digits, past which npm's derived bounds overflow.
const LONG_NUMBER = /[0-9]{16}/

// note: Rule 7, an identifier made only of digits that has a leading zero, which npm refuses and the parser reads.
const LEADING_ZERO = /(?<![0-9A-Za-z])0[0-9]+(?![0-9A-Za-z])/

// note: Rule 9's exemption, an upper bound the parser writes as the lowest prerelease of the version a range ends before, above 0.0.0.
const GENERATED_BOUND = /^<(?!0\.0\.0-)[0-9]+\.[0-9]+\.[0-9]+-0$/

/**
 * Tells whether the text of a range passes the rules read before the parser, so that no alternative the parser drops hides anything from them.
 *
 * @param text - The one value of the `range` parameter.
 * @returns `true` for 1 to 256 allowed characters, no `V`, every hyphen spaced, no number after a wildcard, no run of more than 15 digits and no
 * numeric identifier with a leading zero.
 */
function passesText(text: string): boolean {
  return (
    text.length <= LONGEST_RANGE &&
    ALLOWED.test(text) &&
    !text.includes('V') &&
    !BARE_HYPHEN.test(text) &&
    !NUMBER_AFTER_WILDCARD.test(text) &&
    !LONG_NUMBER.test(text) &&
    !LEADING_ZERO.test(text)
  )
}

/**
 * Tells whether a parsed range names a prerelease in a comparator, other than an upper bound `<X.Y.Z-0` the parser wrote for a caret, tilde,
 * x-range or hyphen range, as npm writes it. The bound `<0.0.0-0` is not exempt: it is what `<*` and `>x` read as, and it admits nothing.
 *
 * @param range - The range as the parser read it.
 * @returns `true` where such a comparator's version carries a prerelease.
 */
function namesPrerelease(range: Range): boolean {
  return range.sets.some((set) =>
    set.comparators.some(({ operator, version }) => {
      const written = `${operator}${version.major}.${version.minor}.${version.patch}-${version.prerelease.join('.')}`
      return version.prerelease.length > 0 && !GENERATED_BOUND.test(written)
    })
  )
}

/**
 * Reads the `range` parameter of a selection by the nine rules of the host: given once, 1 to 256 characters of digits, letters, `.`, `*`, `^`,
 * `~`, `<`, `>`, `=`, `|`, `-` and the space; no `V`; every `-` the hyphen of a hyphen range, with a space on each side; no number after a
 * wildcard; no run of more than 15 digits; no numeric identifier with a leading zero; read by the parser; and no comparator naming a
 * prerelease but the upper bounds `<X.Y.Z-0` the parser writes above 0.0.0. On every range these rules accept, versioning's selection is node-semver's.
 *
 * @param values - Every value of the `range` parameter, as the query gives them.
 * @returns The parsed range, or null for one the host does not read.
 *
 * @example A caret range, a prerelease and a wildcard ahead of a number
 * ```typescript
 * readRange(['^0.3.0']) // => a range admitting 0.3.x
 * readRange(['1.2.3-alpha']) // => null
 * readRange(['1.x.3']) // => null
 * ```
 */
export function readRange(values: readonly string[]): Range | null {
  const [text] = values
  if (values.length !== 1 || text === undefined || text === '' || !passesText(text)) {
    return null
  }
  const parsed = parseRange(text)
  return parsed.range === undefined || namesPrerelease(parsed.range) ? null : parsed.range
}

/**
 * Selects the highest version a range admits, by npm's rule: a prerelease is admitted only by a set that names a prerelease of the same
 * `major.minor.patch`, and no option widens that.
 *
 * @param range - A range {@link readRange} accepted.
 * @param versions - The versions to choose from, each a version the host takes.
 * @returns The highest admitted version, as it was given, or null when none is.
 *
 * @example Selecting among three releases
 * ```typescript
 * selectHighest(readRange(['0.x']) as Range, ['0.2.0', '0.3.0', '1.0.0']) // => '0.3.0'
 * selectHighest(readRange(['>=2']) as Range, ['0.2.0', '0.3.0', '1.0.0']) // => null
 * ```
 */
export function selectHighest(range: Range, versions: readonly string[]): string | null {
  const parsed = versions.map((version) => parseVersion(version).version as SemVer)
  const highest = maxSatisfying(parsed, range)
  return highest === null ? null : (versions[parsed.indexOf(highest)] as string)
}
