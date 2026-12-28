import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** What Railway takes in one release of a Website, in bytes. */
export const RELEASE_LIMITS = freeze({
  /** Every file of the release together: 1 GiB */
  release: 1024 * 1024 * 1024,
  /** Any one file: 25 MiB */
  file: 25 * 1024 * 1024,
} as const)

/** A file of the export. */
export interface ExportedFile {
  /** Its path below the export's directory */
  readonly path: string
  /** Its size in bytes */
  readonly size: number
}

/**
 * A size as a person reads it.
 *
 * @param bytes - The size in bytes
 * @returns The size in MiB, to one decimal
 *
 * @example
 * ```ts
 * mebibytes(26214400) // => '25.0 MiB'
 * ```
 */
export function mebibytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

/**
 * How much an export weighs, which is what one release's limit is held against.
 *
 * @param files - Every file of the export
 * @returns Their sizes together, in bytes
 *
 * @example
 * ```ts
 * exportSize([{ path: 'index.html', size: 10 }, { path: '404.html', size: 5 }]) // => 15
 * ```
 */
export function exportSize(files: readonly ExportedFile[]): number {
  return files.reduce((total, file) => total + file.size, 0)
}

/**
 * What stops an export from being taken as one release.
 *
 * A release that breaks a limit is refused whole and the one before it keeps
 * serving, so the build says which file is at fault before anything is pushed.
 *
 * @param files - Every file of the export
 * @returns One sentence for each file over the file limit, by path, then one for the export when it is over the release limit; empty when it fits
 *
 * @example An export with one file too large
 * ```ts
 * releaseProblems([{ path: 'video/film.mp4', size: 37471527 }])
 * // => ['video/film.mp4 is 35.7 MiB, over the 25.0 MiB one file may be.']
 * ```
 */
export function releaseProblems(files: readonly ExportedFile[]): string[] {
  const problems = files
    .filter((file) => file.size > RELEASE_LIMITS.file)
    .sort((left, right) => (left.path < right.path ? -1 : 1))
    .map((file) => `${file.path} is ${mebibytes(file.size)}, over the ${mebibytes(RELEASE_LIMITS.file)} one file may be.`)
  const total = exportSize(files)
  if (total > RELEASE_LIMITS.release) {
    problems.push(
      `The export is ${mebibytes(total)} in ${files.length} files, over the ${mebibytes(RELEASE_LIMITS.release)} one release may be.`
    )
  }
  return problems
}
