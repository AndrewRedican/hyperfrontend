import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** Why a listed path is one the host refuses. */
export type PathProblem = 'path-too-long' | 'path-unservable' | 'path-unportable'

/** The file name of the release manifest, which a manifest never lists and which takes part in every collision. */
export const MANIFEST_PATH = 'hf-release.json'

// note: What a manifest's path may never hold: a backslash, a control character, an unpaired surrogate or U+FFFD.
const PATH_FORBIDDEN = /[\\\p{Cc}\uD800-\uDFFF\uFFFD]/u

// note: The characters the kernel refuses in any decoded segment of a request target besides those the manifest already refuses.
const UNSERVABLE = /[\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/

// note: Characters npm strips or re-encodes on install, or that a platform cannot hold in a name.
const UNPORTABLE_CHARACTER = /[<>:"|?*]/

// note: A Windows device name, compared on the part of a segment ahead of its first dot, in any case.
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])$/i

// note: An 8.3 short name's tilde and digit, which can alias another file on Windows.
const SHORT_NAME = /~[0-9]/

// note: The longest path the host takes, counted in bytes of UTF-8 as JSON writes it.
const LONGEST_PATH_BYTES = 512

/**
 * Tells whether a value is a path a release manifest may list: well-formed text with no backslash, control character or U+FFFD, whose `/`
 * separated segments are all named and none is `.` or `..`.
 *
 * @param value - The candidate path.
 * @returns `true` for a path a manifest may list.
 *
 * @example A listed path and two that are not
 * ```typescript
 * isReleasePath('assets/app.css') // => true
 * isReleasePath('assets/') // => false
 * isReleasePath('../app.css') // => false
 * ```
 */
export function isReleasePath(value: string): boolean {
  return !PATH_FORBIDDEN.test(value) && value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

/**
 * Tells whether one segment of a path is one npm installs under another name, or one a platform cannot write.
 *
 * @param segment - One segment of a listed path.
 * @returns `true` for a segment that ends with a dot or a space, is a Windows device name before its first dot, or holds an 8.3 alias.
 */
function isUnportableSegment(segment: string): boolean {
  return segment.endsWith('.') || segment.endsWith(' ') || DEVICE.test(segment.split('.')[0] as string) || SHORT_NAME.test(segment)
}

/**
 * Finds why a listed path is one the host refuses: longer than 512 bytes of UTF-8 as JSON writes it, holding a character the kernel never
 * serves, or one npm would install under another name, or could not write, on Linux, Windows or macOS.
 *
 * @param path - A path a manifest lists, already a release path.
 * @returns Null for a path the host takes, else the code of what is wrong.
 *
 * @example Three paths the host refuses
 * ```typescript
 * pathProblem('index.mjs') // => null
 * pathProblem('a:b.js') // => 'path-unportable'
 * pathProblem('lib/.gitignore') // => 'path-unportable'
 * pathProblem('a\u202eb.js') // => 'path-unservable'
 * ```
 */
export function pathProblem(path: string): PathProblem | null {
  if (Buffer.byteLength(stringify(path)) - 2 > LONGEST_PATH_BYTES) {
    return 'path-too-long'
  }
  if (UNSERVABLE.test(path)) {
    return 'path-unservable'
  }
  const segments = path.split('/')
  const unportable = UNPORTABLE_CHARACTER.test(path) || segments.some(isUnportableSegment) || segments[segments.length - 1] === '.gitignore'
  return unportable ? 'path-unportable' : null
}

/**
 * Builds node-tar's own key of a path on a file system that folds case or normalises Unicode: NFD, then lower case, then upper case.
 *
 * @param path - A path.
 * @returns The key two paths share when such a file system holds them as one.
 *
 * @example Two names one file system holds as one
 * ```typescript
 * collisionKey('A.js') === collisionKey('a.js') // => true
 * ```
 */
export function collisionKey(path: string): string {
  return path.normalize('NFD').toLocaleLowerCase('en').toLocaleUpperCase('en')
}

/**
 * Finds the first listed path that npm would install as the same file as another on a file system that folds case or normalises Unicode, or
 * as a file where another listed path needs a directory. The manifest's own path takes part, as a file listed ahead of every other.
 *
 * @param paths - The listed paths, in the manifest's order.
 * @returns The index of the first path that collides, or null where none does.
 *
 * @example A file and a directory of one name
 * ```typescript
 * collidingPath(['a', 'a/b.js']) // => 0
 * collidingPath(['hf-release.json/x.js']) // => 0
 * collidingPath(['A.js', 'a.js']) // => 1
 * collidingPath(['index.mjs', 'package.json']) // => null
 * ```
 */
export function collidingPath(paths: readonly string[]): number | null {
  const files = createSet<string>([collisionKey(MANIFEST_PATH)])
  const directories = createMap<string, number>()
  const colliding: number[] = []
  paths.forEach((path, index) => {
    const key = collisionKey(path)
    if (files.has(key)) {
      colliding.push(index)
    }
    files.add(key)
    const segments = path.split('/')
    segments.slice(1).forEach((_segment, depth) => {
      const directory = collisionKey(segments.slice(0, depth + 1).join('/'))
      directories.set(directory, directories.get(directory) ?? index)
    })
  })
  // why: a directory is created by the first path under it, and the manifest's own file stands for no index of its own
  const manifestShadow = directories.get(collisionKey(MANIFEST_PATH))
  colliding.push(...(manifestShadow === undefined ? [] : [manifestShadow]))
  paths.forEach((path, index) => colliding.push(...(directories.has(collisionKey(path)) ? [index] : [])))
  return colliding.length === 0 ? null : min(...colliding)
}
