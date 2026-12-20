import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The bounds a size report is held to, by its writer before it writes and by the service before it stores. */
export const SIZE_BOUNDS = freeze({
  /** The report's JSON text, at most 8 MiB. */
  reportBytes: 8 * 1024 * 1024,
  /** The files of a report. */
  files: 20_000,
  /** The `exports` subpaths of a report. */
  entries: 256,
  /** The exports of one entry. */
  exports: 2_000,
  /** The external specifiers of one bundle, of an entry or of one export. */
  external: 1_000,
  /** The characters of any name: a path, a subpath, a condition, an export, a version, a detail. */
  nameCharacters: 512,
})

/**
 * The analyser's format: raised by one with any change to what it measures, how, or what it writes. A report or a failure record of a
 * higher format is refused, so no write can name a format the analyser has not reached and stop a version from being measured again.
 */
export const ANALYSER_FORMAT = 2
