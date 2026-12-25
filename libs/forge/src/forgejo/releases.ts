import type { Capability } from '../capability'
import type { HostEnvironment } from '../host-environment'
import type { NewRelease, Release, ReleaseAsset, Releases } from '../releases'
import type { RestAnswer } from '../rest/answer'
import type { HostRecord } from '../rest/record'
import type { HostRest } from '../rest/transport'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { absent, present } from '../capability'
import { forgeError, isForgeError } from '../error'
import { jsonOf } from '../rest/answer'
import { openHost } from '../rest/open-host'
import { idAt, pageAt, recordsOf, textAt, valueAt } from '../rest/record'
import { isTagName } from '../rest/ref-name'
import { BYTES, checkAsset, commitIdOf, pathOfTag, sendsFiles } from '../rest/releases'
import { PROFILE } from './profile'

/**
 * Tells whether Forgejo could not hold a release because one of the tag is there already, published or a draft: it answers 409 for that.
 *
 * @param error - What the creation rejected with.
 * @returns Whether a release of the tag is worth looking for.
 */
function isTaken(error: unknown): boolean {
  return isForgeError(error) && error.kind === 'refused' && error.detail === '409'
}

/**
 * Tells whether a release is a draft, which only a token that may write is answered.
 *
 * @param row - Forgejo's record of the release.
 * @returns Whether nobody published it yet.
 */
function isDraft(row: unknown): boolean {
  return valueAt(row, 'draft') === true
}

/**
 * Tells whether a release is the one of a tag: Forgejo looks a release up without regard to the case of its tag, so the release of
 * `v1.0.0` is answered for `V1.0.0` as well.
 *
 * @param row - Forgejo's record of the release.
 * @param tag - The tag that was asked for.
 * @returns Whether the release is of that tag, letter for letter.
 */
function isOf(row: unknown, tag: string): boolean {
  return valueAt(row, 'tag_name') === tag
}

/**
 * Tells whether an entry of a release is a file Forgejo holds, which a link somebody added to the release is not.
 *
 * @param entry - One entry of the release's files.
 * @returns Whether it is a file.
 */
function isFile(entry: HostRecord): boolean {
  return entry['type'] !== 'external'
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
   * Reads the release Forgejo answers for a tag, published or a draft, which may be the release of a tag that differs by case alone.
   *
   * @param tag - What the release is named by, checked when it is encoded.
   * @returns Forgejo's record of the release, or null for none.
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
    return row === null || !isOf(row, tag) || isDraft(row) ? null : freeze({ tag, url: pageAt(row, 'html_url') })
  }

  /**
   * Answers the commit a tag names, through any annotated tags.
   *
   * @param tag - What the release is to be named by.
   * @returns The commit's id.
   * @throws {ForgeError} `refused` where Forgejo holds no such tag.
   */
  async function commitOf(tag: string): Promise<string> {
    const answer = await rest({ method: 'GET', path: `/tags/${pathOfTag(tag)}`, absent: [404] })
    if (answer === null) {
      // why: Forgejo would make a missing tag at the head of the default branch, which is never what releasing a tag meant
      throw forgeError('refused', `Forgejo holds no tag ${tag}: there is no such tag, or the token cannot see the repository.`, {
        detail: 'no-tag',
      })
    }
    return commitIdOf(valueAt(jsonOf(answer), 'commit', 'sha'))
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
      const row = isTaken(error) ? await recordOf(tag) : null
      if (row === null) throw error
      if (!isOf(row, tag)) {
        throw forgeError(
          'refused',
          `Forgejo holds a release of ${textAt(row, 'tag_name')}, and keeps one release for tags that differ by case alone.`,
          { detail: 'release-tag-case' }
        )
      }
      if (isDraft(row)) {
        // why: a draft is somebody's unfinished page, so it is neither published nor written over from here
        throw forgeError('refused', `Forgejo holds a draft of the release of ${tag}, and keeps one release per tag.`, {
          detail: 'draft-release',
        })
      }
      return freeze({ tag, url: pageAt(row, 'html_url') })
    }
  }

  /**
   * Attaches a file to the published release of a tag, then removes every file of the same name the release held before.
   *
   * @param tag - What the release is named by.
   * @param asset - The name, media type, size and bytes of what is attached.
   */
  async function attach(tag: string, asset: ReleaseAsset): Promise<void> {
    pathOfTag(tag)
    checkAsset(asset, null)
    const row = await recordOf(tag)
    if (row === null || !isOf(row, tag) || isDraft(row)) {
      throw forgeError('refused', `Forgejo holds no published release of ${tag} to attach ${asset.name} to.`, { detail: 'no-release' })
    }
    const id = idAt(row, 'id')
    const replaced = recordsOf(valueAt(row, 'assets')).filter((entry) => isFile(entry) && entry['name'] === asset.name)
    const { size, content } = asset
    // why: Forgejo keeps no media type, and reads a body sent as a form for its parts
    await rest({
      method: 'POST',
      path: `/releases/${id}/assets?name=${encodeURIComponent(asset.name)}`,
      upload: { contentType: BYTES, size, content },
    })
    // why: Forgejo lets two files share a name, so the new one is there before the old ones go, and an upload that fails removes nothing
    for (const file of replaced) {
      // why: a file another call removed first is gone all the same
      await rest({ method: 'DELETE', path: `/releases/${id}/assets/${idAt(file, 'id')}`, absent: [404] })
    }
  }

  return freeze({ find, create, attach: streams ? attach : null })
}

/**
 * Answers the releases of a repository on a Forgejo instance, Codeberg among them, over the REST API: a tag's published release, a new
 * one made at the commit the tag names, and files attached to it. No request is made until a member is called. The token needs to write
 * repositories.
 *
 * @param environment - The repository, the token, and where the API is when the instance is mounted below a path.
 * @returns The capability, absent with its reason without a token, a repository of Forgejo's, or an API reached over HTTPS. Its `attach`
 * is null where no `fetch` was given and the global one sends no stream.
 *
 * @example Publishing a tag's release with a file
 * ```typescript
 * import { forgejoEnvironment, forgejoReleases } from '@hyperfrontend/forge/forgejo'
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const repository = repositoryAt('https://codeberg.org/acme/app.git')
 * const { value: releases, reason } = forgejoReleases(forgejoEnvironment(repository, process.env))
 *
 * if (releases === null) {
 *   console.log(reason)
 * } else {
 *   const release = (await releases.find('v1.4.0')) ?? (await releases.create({ tag: 'v1.4.0', title: 'v1.4.0', notes: '', prerelease: false }))
 *   console.log(release.url) // => https://codeberg.org/acme/app/releases/tag/v1.4.0
 *   const bytes = new TextEncoder().encode('{"version":"1.4.0"}')
 *   const content = async function* () {
 *     yield bytes
 *   }
 *   await releases.attach?.('v1.4.0', { name: 'manifest.json', contentType: 'application/json', size: bytes.byteLength, content })
 * }
 * ```
 */
export function forgejoReleases(environment: HostEnvironment): Capability<Releases> {
  const { value: rest, reason } = openHost(environment, PROFILE, 'releases')
  return rest === null ? absent(reason) : present(releasesOver(rest, sendsFiles(environment)))
}
