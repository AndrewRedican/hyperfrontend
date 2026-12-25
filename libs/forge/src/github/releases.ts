import type { Capability } from '../capability'
import type { HostEnvironment } from '../host-environment'
import type { NewRelease, Release, ReleaseAsset, Releases } from '../releases'
import type { RestAnswer } from '../rest/answer'
import type { AssetLimit } from '../rest/releases'
import type { HostRest } from '../rest/transport'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { absent, present } from '../capability'
import { forgeError, isForgeError } from '../error'
import { jsonOf } from '../rest/answer'
import { openHost } from '../rest/open-host'
import { everyRecord } from '../rest/pages'
import { idAt, pageAt, valueAt } from '../rest/record'
import { isTagName } from '../rest/ref-name'
import { checkAsset, commitIdOf, pathOfTag, sendsFiles } from '../rest/releases'
import { PAGE, PROFILE } from './profile'

// note: GitHub's limit on one file of a release: below 2 GiB.
const LIMIT: AssetLimit = /*#__PURE__*/ freeze({ below: 2 ** 31, words: 'a size below 2 GiB' })

// note: The media type that makes GitHub answer a commit with its id alone, not with its files and their patches.
const BARE_ID = 'application/vnd.github.sha'

/**
 * Tells whether GitHub could not hold a release because one of the tag is there already: it answers 422 for that and for a few other faults.
 *
 * @param error - What the creation rejected with.
 * @returns Whether a release of the tag is worth looking for.
 */
function isTaken(error: unknown): boolean {
  return isForgeError(error) && error.kind === 'refused' && error.detail === '422'
}

/**
 * Builds the members of a repository's releases over its calls.
 *
 * @param rest - Makes a call of the repository's API.
 * @param streams - Whether a file can be sent from where the adapter runs.
 * @returns Its find, create and attach, the last null where no file can be sent.
 */
function releasesOver(rest: HostRest, streams: boolean): Releases {
  /**
   * Reads the published release of a tag.
   *
   * @param tag - What the release is named by, checked when it is encoded.
   * @returns GitHub's record of the release, or null for none.
   */
  async function recordOf(tag: string): Promise<unknown> {
    const answer = await rest({ method: 'GET', path: `/releases/tags/${pathOfTag(tag)}`, absent: [404] })
    return answer === null ? null : jsonOf(answer)
  }

  /**
   * Finds the published release of a tag.
   *
   * @param tag - What the release is named by; one Git could not hold has none.
   * @returns The release, or null for none.
   */
  async function find(tag: string): Promise<Release | null> {
    if (!isTagName(tag)) return null
    const row = await recordOf(tag)
    return row === null ? null : freeze({ tag, url: pageAt(row, 'html_url') })
  }

  /**
   * Answers the commit a tag names, through any annotated tags.
   *
   * @param tag - What the release is to be named by.
   * @returns The commit's id.
   * @throws {ForgeError} `refused` where GitHub finds no commit for the tag.
   */
  async function commitOf(tag: string): Promise<string> {
    const answer = await rest({ method: 'GET', path: `/commits/refs/tags/${pathOfTag(tag)}`, accept: BARE_ID, absent: [404, 422] })
    if (answer === null) {
      // why: GitHub would make a missing tag at the head of the default branch, which is never what releasing a tag meant
      throw forgeError(
        'refused',
        `GitHub finds no commit for the tag ${tag}: there is no such tag, it names something else, or the token cannot see the repository.`,
        {
          detail: 'no-tag',
        }
      )
    }
    return commitIdOf(answer.text)
  }

  /**
   * Creates the release of a tag, at the commit it names, or answers the published one it has.
   *
   * @param release - What the release is created with.
   * @returns The release.
   */
  async function create(release: NewRelease): Promise<Release> {
    const { tag, title, notes, prerelease } = release
    const commit = await commitOf(tag)
    const body = { tag_name: tag, target_commitish: commit, name: title, body: notes, draft: false, prerelease }
    try {
      const answer = (await rest({ method: 'POST', path: '/releases', body })) as RestAnswer
      return freeze({ tag, url: pageAt(jsonOf(answer), 'html_url') })
    } catch (error) {
      // why: two calls at once both find the tag free and one of them is refused; the release the other made is the answer
      const found = isTaken(error) ? await find(tag) : null
      if (found === null) throw error
      return found
    }
  }

  /**
   * Attaches a file to the published release of a tag, replacing every file of the same name.
   *
   * @param tag - What the release is named by.
   * @param asset - The name, media type, size and bytes of what is attached.
   */
  async function attach(tag: string, asset: ReleaseAsset): Promise<void> {
    pathOfTag(tag)
    checkAsset(asset, LIMIT)
    const row = await recordOf(tag)
    if (row === null) {
      throw forgeError('refused', `GitHub holds no published release of ${tag} to attach ${asset.name} to.`, { detail: 'no-release' })
    }
    if (valueAt(row, 'immutable') === true) {
      throw forgeError('refused', `The release of ${tag} is immutable, so it takes no file.`, { detail: 'immutable-release' })
    }
    const id = idAt(row, 'id')
    const held = await everyRecord(rest, { path: `/releases/${id}/assets`, query: [], size: PAGE, absent: [] })
    for (const file of held.filter((record) => record['name'] === asset.name)) {
      // why: a file another call removed first is gone all the same
      await rest({ method: 'DELETE', path: `/releases/assets/${idAt(file, 'id')}`, absent: [404] })
    }
    const { contentType, size, content } = asset
    await rest({
      method: 'POST',
      path: `/releases/${id}/assets?name=${encodeURIComponent(asset.name)}`,
      upload: { contentType, size, content },
    })
  }

  return freeze({ find, create, attach: streams ? attach : null })
}

/**
 * Answers the releases of a repository on GitHub or on a GitHub Enterprise Server, over the REST API: a tag's published release, a new
 * one made at the commit the tag names, and files attached to it. No request is made until a member is called. The token needs to read
 * and write the repository's contents.
 *
 * @param environment - The repository, the token, and where the API is when that does not follow from the repository's address.
 * @returns The capability, absent with its reason without a token, a repository of GitHub's, or an API reached over HTTPS. Its `attach`
 * is null where no `fetch` was given and the global one sends no stream.
 *
 * @example Publishing a tag's release with a file
 * ```typescript
 * import { githubEnvironment, githubReleases } from '@hyperfrontend/forge/github'
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const repository = repositoryAt('git@github.com:acme/app.git')
 * const { value: releases, reason } = githubReleases(githubEnvironment(repository, process.env))
 *
 * if (releases === null) {
 *   console.log(reason)
 * } else {
 *   const release = (await releases.find('v1.4.0')) ?? (await releases.create({ tag: 'v1.4.0', title: 'v1.4.0', notes: '', prerelease: false }))
 *   console.log(release.url) // => https://github.com/acme/app/releases/tag/v1.4.0
 *   const bytes = new TextEncoder().encode('{"version":"1.4.0"}')
 *   const content = async function* () {
 *     yield bytes
 *   }
 *   await releases.attach?.('v1.4.0', { name: 'manifest.json', contentType: 'application/json', size: bytes.byteLength, content })
 * }
 * ```
 */
export function githubReleases(environment: HostEnvironment): Capability<Releases> {
  const { value: rest, reason } = openHost(environment, PROFILE, 'releases')
  return rest === null ? absent(reason) : present(releasesOver(rest, sendsFiles(environment)))
}
