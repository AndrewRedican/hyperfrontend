import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { NPM_OWN_ARCHIVE, NPM_OWN_INSTALLED, NPM_TAR_ANSWERS } from './__test-utils__/npm-tar.recorded'
import { differentialCases } from './__test-utils__/tar-corpus'
import { inflateOne } from './gzip'
import { collidingPath, pathProblem } from './paths'
import { readTar } from './tar'
import { verifyUpload } from './verify'

/** One file as npm's recorded answers list it: its package path, size and SHA-256. */
type FileRow = readonly [string, number, string]

/**
 * Reads an archive as the host does before it reads a manifest: one gzip member, the tar of npm's subset, and every path one npm installs
 * under its own name on every platform with none colliding.
 *
 * @param archive - The archive, gzip over tar.
 * @returns The files the host would take, as npm's answers list them, or null where it refuses the archive.
 */
async function hostFiles(archive: Uint8Array): Promise<FileRow[] | null> {
  const inflated = await inflateOne(archive)
  const reading = 'reason' in inflated ? null : readTar(inflated.bytes)
  if (reading === null || 'rule' in reading) {
    return null
  }
  const paths = reading.files.map((file) => file.path)
  if (paths.some((path) => pathProblem(path) !== null) || collidingPath(paths) !== null) {
    return null
  }
  return reading.files
    .map((file): FileRow => [file.path, file.bytes.length, createHash('sha256').update(file.bytes).digest('hex')])
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
}

/**
 * Reads npm's recorded answer for a case as files, or its error.
 *
 * @param id - The case.
 * @returns The files npm installed, or the code of its error.
 */
function npmFiles(id: string): unknown {
  const answer = NPM_TAR_ANSWERS[id]
  return answer !== undefined && 'files' in answer ? answer.files : answer
}

const CASES = differentialCases()

describe('the tar reader against npm', () => {
  it('holds an answer of npm for every case of the corpus', () => {
    expect(CASES.map((corpusCase) => corpusCase.id).filter((id) => NPM_TAR_ANSWERS[id] === undefined)).toEqual([])
  })

  it.each(CASES.map((corpusCase) => [corpusCase.id, corpusCase.archive] as const))(
    'refuses %s or takes exactly the files npm installs',
    async (id, archive) => {
      const host = await hostFiles(archive)
      expect(host ?? 'refused').toEqual(host === null ? 'refused' : npmFiles(id))
    }
  )

  it.each(CASES.filter((corpusCase) => corpusCase.subset).map((corpusCase) => [corpusCase.id, corpusCase.archive] as const))(
    'takes %s, of the subset npm writes, as npm installs it',
    async (id, archive) => {
      expect(await hostFiles(archive)).toEqual(npmFiles(id))
    }
  )

  it("takes npm's own archive of a package with its manifest, file for file as npm installs it", async () => {
    const outcome = await verifyUpload(Buffer.from(NPM_OWN_ARCHIVE, 'base64'), { package: 'npm-tar-fixed', version: '1.0.0' })
    const listed = 'files' in outcome ? outcome.files.map((file): FileRow => [file.path, file.size, file.sha256]) : outcome
    expect(listed).toEqual(
      NPM_OWN_INSTALLED.filter(([path]) => path !== 'hf-release.json').sort(([left], [right]) => (left < right ? -1 : 1))
    )
  })
})
