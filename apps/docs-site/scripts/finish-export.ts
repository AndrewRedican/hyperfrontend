#!/usr/bin/env node
import type { ExportedFile } from '../src/lib/release-limits'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep, posix } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { logger } from '@hyperfrontend/logging'
import { LAUNCH_FILM } from '../src/components/landing/discovery-model'
import { edgeHeaders } from '../src/lib/edge-headers'
import { exportSize, mebibytes, releaseProblems } from '../src/lib/release-limits'

logger.setLogLevel('log')

/** Where `next build` writes a static export. */
const EXPORT_DIR = resolve(__dirname, '../out')

/**
 * How the launch film is encoded for a deployment: H.264 at about two megabits
 * a second with AAC sound, its index at the front so playback starts before
 * the file has arrived. The committed file is the master and is over what one
 * file of a release may be; the copy a deployment ships is made from it here.
 */
const FILM_ENCODING = [
  '-c:v',
  'libx264',
  '-preset',
  'medium',
  '-b:v',
  '2000k',
  '-maxrate',
  '2200k',
  '-bufsize',
  '4400k',
  '-c:a',
  'aac',
  '-b:a',
  '128k',
  '-movflags',
  '+faststart',
]

/**
 * Replace the exported launch film with the encode a deployment ships.
 *
 * @throws {Error} When the export holds no film, or ffmpeg is missing or fails
 */
function encodeFilm(): void {
  const film = join(EXPORT_DIR, LAUNCH_FILM.src)
  if (!existsSync(film)) throw createError(`The export holds no launch film at ${LAUNCH_FILM.src}.`)
  // why: ffmpeg reads the container from the name, so the encode keeps the extension while it is written beside the master's copy
  const encoded = join(EXPORT_DIR, 'video', 'encoding.mp4')
  const before = statSync(film).size
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', film, ...FILM_ENCODING, encoded], {
      stdio: ['ignore', 'inherit', 'inherit'],
    })
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw createError('ffmpeg is not installed, and a deployment encodes the launch film with it.', { cause: error })
    }
    throw error
  }
  renameSync(encoded, film)
  logger.log(`🎞️  Launch film: ${mebibytes(before)} encoded to ${mebibytes(statSync(film).size)}`)
}

/**
 * Every file of the export.
 *
 * @returns Each file's path below the export's directory, with forward slashes, and its size
 */
function exportedFiles(): ExportedFile[] {
  return readdirSync(EXPORT_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = join(entry.parentPath, entry.name)
      return { path: relative(EXPORT_DIR, file).split(sep).join(posix.sep), size: statSync(file).size }
    })
}

/**
 * Make the static export what a release takes: the launch film encoded to fit
 * one file, the edge's header rules written beside the pages, and the whole
 * held to the release's limits.
 *
 * A build that is no deployment writes no export, and is left as it is.
 */
function finishExport(): void {
  if (!process.env['HF_DOCS_DEPLOYMENT']) {
    logger.log('⏭  Not a deployment; no export to finish.')
    return
  }
  encodeFilm()
  writeFileSync(
    join(EXPORT_DIR, '_headers'),
    edgeHeaders(
      exportedFiles()
        .filter((file) => file.path.endsWith('.md'))
        .map((file) => `/${file.path}`)
    )
  )
  const files = exportedFiles()
  logger.log(`📦 Export: ${mebibytes(exportSize(files))} in ${files.length} files`)
  const problems = releaseProblems(files)
  if (problems.length === 0) return
  logger.error('\n❌ The export does not fit a release:')
  for (const problem of problems) logger.error(`   ${problem}`)
  process.exit(1)
}

try {
  finishExport()
} catch (error: unknown) {
  logger.error('\n❌ The export could not be finished:', error instanceof Error ? error.message : error)
  process.exit(1)
}
