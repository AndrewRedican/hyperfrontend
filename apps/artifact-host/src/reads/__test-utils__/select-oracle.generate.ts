/**
 * Generates the cases the selection oracle is recorded from and fuzzed with: the pool of versions, the seeds, the clean and adversarial range
 * grammars and the rows written by hand. It imports nothing, so the recorder beside it stays runnable with only the testing hooks.
 *
 * @module service-artifact-host/reads/__test-utils__/select-oracle.generate
 */

/** A generated case: a range and the versions it is asked of. */
export interface Case {
  /** The range as a query would carry it. */
  readonly range: string
  /** The versions, a subset of the pool. */
  readonly versions: readonly string[]
  /** The subset as a hexadecimal mask over the pool, lowest index in the lowest bit of the last digit. */
  readonly mask: string
}

/** Seed of the clean half of the generated table. */
export const CLEAN_SEED = 1765065600
/** Seed of the adversarial half of the generated table: the range forms where versioning and npm were found to differ. */
export const ADVERSARIAL_SEED = 1765152000

/** Whether the recorded clean rows carry prereleases, which the host reads only once its prerelease rules are lifted. */
export const CLEAN_PRERELEASES_RECORDED = false

/** How many rows each generated half of the table holds. */
export const ROWS = 1500

// note: The numbers a pooled version's major and its minor and patch take.
const MAJORS = ['0', '1', '2', '3', '10', '999999999999999', '900719925474099']
const MINORS = ['0', '1', '2', '3', '999999999999999']

/** Every version a generated row's set is drawn from. */
export const POOL: readonly string[] = [
  ...MAJORS.flatMap((major) => MINORS.flatMap((minor) => MINORS.map((patch) => `${major}.${minor}.${patch}`))),
  '1.2.3-alpha',
  '2.0.0-rc.1',
  '0.0.0-0',
  '1.0.0-1',
]

// note: The numbers, wildcards and operators of a clean range.
const CLEAN_NUMBERS = ['0', '1', '2', '3', '10', '999999999999999']
const WILDCARDS = ['x', 'X', '*']
const CLEAN_OPERATORS = ['', '=', '<', '<=', '>', '>=', '~', '^']
const CLEAN_PRERELEASES = ['-alpha', '-0', '-1', '-rc.1', '-x.7', '-alpha.1', '-beta']

// note: The parts, prefixes, operators, suffixes and separators of an adversarial range: the classes where versioning and npm were found to differ.
const ADVERSARIAL_PARTS = [
  '0',
  '1',
  '2',
  '3',
  '10',
  '01',
  '00',
  '999999999999999',
  '900719925474099',
  '9007199254740991',
  '9007199254740992',
  '1000000000000000',
  '99999999999999999999',
]
const PREFIXES = ['', 'v', '=', '=v', 'V', 'v=']
const ADVERSARIAL_OPERATORS = [...CLEAN_OPERATORS, '~>', '^=', '>==', '<>', '!=']
const SUFFIXES = ['-alpha', '-0', '-01', '-rc.1', '-x.7', '+build']
const HYPHENS = [' - ', ' -', '- ']
const SEPARATORS = [' || ', '||', ' ||', '|| ', ' | ', '|||']

/** A range that writes a prerelease: a number followed by a hyphen with no space. */
export const PRERELEASE_WRITTEN = /[0-9]-[0-9A-Za-z]/

// note: The versions a written row is asked of, unless it names its own.
const WRITTEN_SET = ['0.0.0', '0.2.0', '0.3.0', '1.2.3', '1.3.3', '1.9.9', '2.0.0', '3.3.3', '900719925474099.0.0', '999999999999999.2.0']

/** The written rows: every range a measurement found the two readers part on, and the ranges of the built service's suite, each with its versions. */
export const WRITTEN: readonly (readonly [string, readonly string[]])[] = [
  ['1 <=2.0.0-x.7', ['1.3.3', '2.0.0-x.7']],
  ['V1.2.3', WRITTEN_SET],
  ['1.2.3-01', ['1.2.3-1', '1.2.3']],
  ['', WRITTEN_SET],
  ['~>1.2.3', WRITTEN_SET],
  ['^=1.2.3', WRITTEN_SET],
  ['>==1.2.3', WRITTEN_SET],
  ['1.2.x-alpha', ['1.2.0-alpha', '1.2.3']],
  ['1.x.3', WRITTEN_SET],
  ['1.*.3', WRITTEN_SET],
  ['x.1', WRITTEN_SET],
  ['*.0', WRITTEN_SET],
  ['X.0.2', WRITTEN_SET],
  ['9007199254740991', WRITTEN_SET],
  ['^9007199254740991.3', WRITTEN_SET],
  ['<=0.9007199254740991', WRITTEN_SET],
  ['900719925474099', WRITTEN_SET],
  ['999999999999999.x', WRITTEN_SET],
  ['^999999999999999.0.0', WRITTEN_SET],
  ['* || 1.2.3-01', WRITTEN_SET],
  ['1 || 3.3.3-01', WRITTEN_SET],
  ['~3.3.3-01||||', WRITTEN_SET],
  ['1 ||', WRITTEN_SET],
  ['* || 1.2.3-alpha', ['1.2.2', '1.2.3-alpha']],
  ['<*', WRITTEN_SET],
  ['>x', WRITTEN_SET],
  ['<=3.2 <=0.0.0-1 ~0', ['0.0.0-0', '0.0.0', '1.0.0']],
  ['<=0.0.0-1 >=0', ['0.0.0-0', '0.0.0', '1.0.0']],
  ['^0.3.0', ['0.3.0']],
  ['0.x', ['0.2.0']],
  ['>=1', ['0.2.0']],
  ['^0.3.0-0', ['0.3.0']],
  ['^0.2.0-0', ['0.2.0']],
  ['1.2.3-alpha', ['1.2.3-alpha', '1.2.3']],
  ['>=1.2.3-alpha <1.2.4', ['1.2.3-alpha', '1.2.3-beta', '1.2.4-0']],
]

/**
 * Makes a generator of numbers in [0, 1): xorshift32, so a seed gives the same rows on every platform.
 *
 * @param seed - Any non-zero 32-bit integer.
 * @returns The next number at each call.
 */
function generator(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    state >>>= 0
    return state / 4294967296
  }
}

/** A generator with the picks a row is written with. */
export interface Draw {
  /** A number in [0, 1). */
  readonly next: () => number
  /** A whole number from 0 below the count. */
  readonly below: (count: number) => number
  /** One of the choices. */
  readonly pick: <Value>(choices: readonly Value[]) => Value
}

/**
 * Wraps a generator with the picks a row is written with.
 *
 * @param seed - The generator's seed.
 * @returns The picks.
 */
export function draw(seed: number): Draw {
  const next = generator(seed)
  const below = (count: number): number => (next() * count) | 0
  return { next, below, pick: (choices) => choices[below(choices.length)] as (typeof choices)[number] }
}

/**
 * Draws a version set from the pool, each version kept with probability 2/3, with its mask.
 *
 * @param random - The picks.
 * @returns The versions and their mask.
 */
function versionSet(random: Draw): Pick<Case, 'versions' | 'mask'> {
  const kept = POOL.map(() => random.next() < 2 / 3)
  let mask = ''
  for (let at = 0; at < POOL.length; at += 4) {
    const nibble = [0, 1, 2, 3].reduce((sum, bit) => sum + (kept[at + bit] === true ? 1 << bit : 0), 0)
    mask = `${nibble.toString(16)}${mask}`
  }
  return { versions: POOL.filter((_version, index) => kept[index]), mask }
}

/**
 * Writes a partial version of a clean range: one to three numbers, and from some part on, wildcards alone.
 *
 * @param random - The picks.
 * @param prerelease - Whether a full version may carry a prerelease.
 * @returns The partial version.
 */
function cleanPartial(random: Draw, prerelease: boolean): string {
  const count = 1 + random.below(3)
  const wildcardFrom = random.next() < 0.25 ? random.below(count) : count
  const parts = [0, 1, 2].slice(0, count).map((index) => (index >= wildcardFrom ? random.pick(WILDCARDS) : random.pick(CLEAN_NUMBERS)))
  const full = count === 3 && wildcardFrom === 3
  return `${parts.join('.')}${prerelease && full && random.next() < 1 / 3 ? random.pick(CLEAN_PRERELEASES) : ''}`
}

/**
 * Writes a clean range: one to three alternatives, each a hyphen range or one to three comparators.
 *
 * @param random - The picks.
 * @param prerelease - Whether a full version may carry a prerelease.
 * @returns One to three alternatives joined by ` || `.
 */
function cleanRange(random: Draw, prerelease: boolean): string {
  const alternative = (): string =>
    random.next() < 0.25
      ? `${cleanPartial(random, prerelease)} - ${cleanPartial(random, prerelease)}`
      : [0, 1, 2]
          .slice(0, 1 + random.below(3))
          .map(() => `${random.pick(CLEAN_OPERATORS)}${cleanPartial(random, prerelease)}`)
          .join(' ')
  return [0, 1, 2]
    .slice(0, 1 + random.below(3))
    .map(alternative)
    .join(' || ')
}

/**
 * Writes one comparator of an adversarial range.
 *
 * @param random - The picks.
 * @returns An operator, maybe a space, a prefix, one to four parts and maybe a suffix.
 */
function adversarialComparator(random: Draw): string {
  const parts = [0, 1, 2, 3]
    .slice(0, 1 + random.below(4))
    .map(() => (random.next() < 0.25 ? random.pick(WILDCARDS) : random.pick(ADVERSARIAL_PARTS)))
  const operator = random.pick(ADVERSARIAL_OPERATORS)
  const space = operator !== '' && random.next() < 1 / 6 ? ' ' : ''
  const suffix = random.next() < 0.3 ? random.pick(SUFFIXES) : ''
  return `${operator}${space}${random.pick(PREFIXES)}${parts.join('.')}${suffix}`
}

/**
 * Writes an adversarial range: the classes where versioning and npm were found to differ.
 *
 * @param random - The picks.
 * @returns Up to three alternatives joined by any of the separators, maybe with a space around them.
 */
function adversarialRange(random: Draw): string {
  const alternative = (): string => {
    const roll = random.next()
    if (roll < 0.1) {
      return ''
    }
    return roll < 0.35
      ? `${adversarialComparator(random)}${random.pick(HYPHENS)}${adversarialComparator(random)}`
      : [0, 1, 2]
          .slice(0, 1 + random.below(3))
          .map(() => adversarialComparator(random))
          .join(' ')
  }
  const alternatives = [0, 1, 2].slice(0, 1 + random.below(3)).map(alternative)
  const joined = alternatives.slice(1).reduce((range, next) => `${range}${random.pick(SEPARATORS)}${next}`, alternatives[0] as string)
  const pad = random.below(4)
  return `${pad === 1 ? ' ' : ''}${joined}${pad === 2 ? ' ' : ''}`
}

/**
 * Draws one case of a half.
 *
 * @param random - The picks.
 * @param clean - Whether the range is clean or adversarial.
 * @param prerelease - Whether a clean range's full versions may carry a prerelease.
 * @returns A range and the versions it is asked of.
 */
export function drawCase(random: Draw, clean: boolean, prerelease: boolean): Case {
  const range = clean ? cleanRange(random, prerelease) : adversarialRange(random)
  return { range, ...versionSet(random) }
}
