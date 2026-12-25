import type { Capability } from '../capability'
import type { HostEnvironment } from '../host-environment'
import type { NewRelease, Release, ReleaseAsset, Releases } from '../releases'
import type { RestAnswer } from '../rest/answer'
import type { HostRest } from '../rest/transport'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { absent, present } from '../capability'
import { forgeError, isForgeError } from '../error'
import { jsonOf } from '../rest/answer'
import { openHost } from '../rest/open-host'
import { idAt, pageAt, recordsOf, valueAt } from '../rest/record'
import { isTagName } from '../rest/ref-name'
import { BYTES, checkAsset, pathOfTag, sendsFiles } from '../rest/releases'
import { PROFILE } from './profile'

// note: The generic package of a project that holds the files of its releases, one version per tag.
const PACKAGE = 'release-assets'

// note: What an encoded tag holds that a package's version may not: an encoded byte, and the marks encoding leaves as they are.
const OUTSIDE_VERSION = /%([0-9A-F]{2})|[_!~*'()]/g

/**
 * Writes a tag as the version of a package, which GitLab takes only in letters, digits, `.`, `+`, `-` and `_`: letters, digits, `.` and
 * `-` stay, and every other byte of the tag's UTF-8 is `_` and its two hexadecimal digits, so no two tags share a version.
 *
 * @param tag - A tag Git could hold.
 * @returns The version its files are published under.
 */
function versionOf(tag: string): string {
  return encodeURIComponent(tag).replace(
    OUTSIDE_VERSION,
    (found: string, hex: string | undefined) => `_${(hex ?? found.charCodeAt(0).toString(16)).toLowerCase()}`
  )
}

/**
 * Tells whether GitLab could not hold a release, or a link of one, because one is there already: it answers 409 for a release it finds
 * before it starts, and 400 for a release or a link another call made while this one was under way.
 *
 * @param error - What the creation rejected with.
 * @returns Whether what was to be made is worth looking for.
 */
function isTaken(error: unknown): boolean {
  return isForgeError(error) && error.kind === 'refused' && (error.detail === '409' || error.detail === '400')
}

/**
 * Tells whether a release links a name to an address already.
 *
 * @param row - GitLab's record of the release, which lists every link, or null for a release that is gone.
 * @param name - The link's name.
 * @param url - Where it leads.
 * @returns Whether such a link is there.
 */
function isLinked(row: unknown, name: string, url: string): boolean {
  return row !== null && recordsOf(valueAt(row, 'assets', 'links')).some((link) => link['name'] === name && link['url'] === url)
}

/**
 * Reads a release from GitLab's record of it.
 *
 * @param tag - What the release is named by.
 * @param row - The record.
 * @returns The release, with the address of its page.
 */
function releaseOf(tag: string, row: unknown): Release {
  return freeze({ tag, url: pageAt(valueAt(row, '_links'), 'self') })
}

/**
 * Builds the members of a project's releases over its calls.
 *
 * @param rest - Makes a call of the project's API.
 * @param streams - Whether a file can be sent from where the adapter runs.
 * @returns Its find, create and attach, the last null where no file can be sent.
 */
function releasesOver(rest: HostRest, streams: boolean): Releases {
  /**
   * Reads the release of a tag.
   *
   * @param tag - What the release is named by, checked when it is encoded.
   * @returns GitLab's record of the release, or null for none.
   */
  async function recordOf(tag: string): Promise<unknown> {
    const answer = await rest({ method: 'GET', path: `/releases/${pathOfTag(tag)}`, absent: [404] })
    return answer === null ? null : jsonOf(answer)
  }

  /**
   * Finds the release of a tag.
   *
   * @param tag - What the release is named by; one Git could not hold has none.
   * @returns The release, or null for none.
   */
  async function find(tag: string): Promise<Release | null> {
    if (!isTagName(tag)) return null
    const row = await recordOf(tag)
    return row === null ? null : releaseOf(tag, row)
  }

  /**
   * Creates the release of a tag the project holds, or answers the one it has.
   *
   * @param release - What the release is created with.
   * @returns The release.
   */
  async function create(release: NewRelease): Promise<Release> {
    const { tag, title, notes } = release
    const held = await rest({ method: 'GET', path: `/repository/tags/${pathOfTag(tag)}`, absent: [404] })
    if (held === null) {
      throw forgeError('refused', `GitLab holds no tag ${tag}: there is no such tag, or the token cannot see the project.`, {
        detail: 'no-tag',
      })
    }
    // why: no ref goes along, so GitLab makes the release of the tag as it is and can never make a tag
    const body = { tag_name: tag, name: title, description: notes }
    try {
      return releaseOf(tag, jsonOf((await rest({ method: 'POST', path: '/releases', body })) as RestAnswer))
    } catch (error) {
      // why: two calls at once both find the tag free and one of them is refused; the release the other made is the answer
      const found = isTaken(error) ? await find(tag) : null
      if (found === null) throw error
      return found
    }
  }

  /**
   * Attaches a file to the release of a tag: the release links to the file's address in the project's package registry, then the file
   * is published there.
   *
   * @param tag - What the release is named by.
   * @param asset - The name, media type, size and bytes of what is attached.
   */
  async function attach(tag: string, asset: ReleaseAsset): Promise<void> {
    const links = `/releases/${pathOfTag(tag)}/assets/links`
    checkAsset(asset, null)
    const { name, size, content } = asset
    const row = await recordOf(tag)
    if (row === null) {
      throw forgeError('refused', `GitLab holds no release of ${tag} to attach ${name} to.`, { detail: 'no-release' })
    }
    // how: the project's own address in the API is by its number, which a renamed or moved project keeps; it is written, never asked
    const project = jsonOf((await rest({ method: 'GET', path: '' })) as RestAnswer)
    const file = `/packages/generic/${PACKAGE}/${versionOf(tag)}/${name}`
    const url = `${pageAt(valueAt(project, '_links'), 'self')}${file}`
    for (const link of recordsOf(valueAt(row, 'assets', 'links')).filter((held) => held['name'] === name && held['url'] !== url)) {
      // why: a link another call removed first is gone all the same
      await rest({ method: 'DELETE', path: `${links}/${idAt(link, 'id')}`, absent: [404] })
    }
    if (!isLinked(row, name, url)) {
      try {
        // why: the link is what a token may be refused, so it is made before any bytes are published
        await rest({ method: 'POST', path: links, body: { name, url, link_type: 'package' } })
      } catch (error) {
        // why: two calls at once both find no link and one of them is refused; the link the other made is the one wanted
        if (!isTaken(error) || !isLinked(await recordOf(tag), name, url)) throw error
      }
    }
    // why: a package's file has no media type, and the newest of a name is the one its address answers
    await rest({ method: 'PUT', path: file, upload: { contentType: BYTES, size, content } })
  }

  return freeze({ find, create, attach: streams ? attach : null })
}

/**
 * Answers the releases of a project on GitLab, self-managed or not, over the REST API: a tag's release, a new one of a tag the project
 * holds, and files attached to it through the project's package registry. No request is made until a member is called. The token needs
 * the scope named api and the Developer role or one above it.
 *
 * @param environment - The project, the token, and where the API is when the instance is mounted below a path.
 * @returns The capability, absent with its reason without a token, a project of GitLab's, or an API reached over HTTPS. Its `attach`
 * is null where no `fetch` was given and the global one sends no stream.
 *
 * @example Publishing a tag's release with a file
 * ```typescript
 * import { gitlabEnvironment, gitlabReleases } from '@hyperfrontend/forge/gitlab'
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const repository = repositoryAt('git@gitlab.com:acme/tools/app.git')
 * const { value: releases, reason } = gitlabReleases(gitlabEnvironment(repository, process.env))
 *
 * if (releases === null) {
 *   console.log(reason)
 * } else {
 *   const release = (await releases.find('v1.4.0')) ?? (await releases.create({ tag: 'v1.4.0', title: 'v1.4.0', notes: '', prerelease: false }))
 *   console.log(release.url) // => https://gitlab.com/acme/tools/app/-/releases/v1.4.0
 *   const bytes = new TextEncoder().encode('{"version":"1.4.0"}')
 *   const content = async function* () {
 *     yield bytes
 *   }
 *   await releases.attach?.('v1.4.0', { name: 'manifest.json', contentType: 'application/json', size: bytes.byteLength, content })
 * }
 * ```
 */
export function gitlabReleases(environment: HostEnvironment): Capability<Releases> {
  const { value: rest, reason } = openHost(environment, PROFILE, 'releases')
  return rest === null ? absent(reason) : present(releasesOver(rest, sendsFiles(environment)))
}
