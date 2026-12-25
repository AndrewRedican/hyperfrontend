/**
 * Records of the release routes of a Forgejo 17.0.4 on loopback, answered on 2026-12-25 and trimmed to the members around those the
 * adapter reads. The instance's origin is written as a public one; a name, an id and a commit are as they were answered.
 *
 * @module rest/__test-utils__/recorded/releases-forgejo
 */
import type { HostRecord } from '../../record'

/** A published release with one file, as `GET /repos/probe/app/releases/tags/v1.0.0` answered it. */
export const FORGEJO_RELEASE: HostRecord = {
  id: 1,
  tag_name: 'v1.0.0',
  target_commitish: '4a69d4b6c01811c8340a0a45d53f7d7bf2de98b6',
  name: 'v1.0.0',
  body: 'notes',
  url: 'https://forgejo.example/api/v1/repos/probe/app/releases/1',
  html_url: 'https://forgejo.example/probe/app/releases/tag/v1.0.0',
  hide_archive_links: false,
  upload_url: 'https://forgejo.example/api/v1/repos/probe/app/releases/1/assets',
  draft: false,
  prerelease: true,
  created_at: '2026-12-25T22:41:52Z',
  published_at: '2026-12-25T22:41:52Z',
  assets: [
    {
      id: 1,
      name: 'manifest.json',
      size: 19,
      download_count: 0,
      created_at: '2026-12-25T22:42:31Z',
      uuid: '1541c380-b0ea-470f-8be5-c0108657799f',
      browser_download_url: 'https://forgejo.example/attachments/1541c380-b0ea-470f-8be5-c0108657799f',
      type: 'attachment',
    },
  ],
}

/** What Forgejo answers for a tag without a release, and for a release or a file that is not there. */
export const FORGEJO_NOT_FOUND: HostRecord = {
  message: "The target couldn't be found.",
  url: 'https://forgejo.example/api/swagger',
  errors: [],
}

/** An annotated tag, as `GET /repos/probe/app/tags/lib-app%401.1.0` answered it: the id is the tag's own, the commit the one it names. */
export const FORGEJO_TAG: HostRecord = {
  name: 'lib-app@1.1.0',
  message: 'annotated',
  id: 'a0dc1e07596b96a072c76071235fb4764a75d9cf',
  commit: {
    url: 'https://forgejo.example/api/v1/repos/probe/app/git/commits/4a69d4b6c01811c8340a0a45d53f7d7bf2de98b6',
    sha: '4a69d4b6c01811c8340a0a45d53f7d7bf2de98b6',
    created: '2026-12-25T22:41:52Z',
  },
}

/** What Forgejo answers, with 409, to a release of a tag that has one already, published or a draft. */
export const FORGEJO_TAKEN: HostRecord = { message: 'Release has no Tag', url: 'https://forgejo.example/api/swagger' }

/** A file as Forgejo answered its upload, sent as `application/octet-stream` with its name in the query. */
export const FORGEJO_FILE: HostRecord = {
  id: 2,
  name: 'manifest.json',
  size: 19,
  download_count: 0,
  created_at: '2026-12-25T22:42:31Z',
  uuid: '4952d7e0-e25e-4f8a-8f26-084c08d7bbe2',
  browser_download_url: 'https://forgejo.example/attachments/4952d7e0-e25e-4f8a-8f26-084c08d7bbe2',
  type: 'attachment',
}
