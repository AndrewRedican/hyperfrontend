/**
 * Public records of GitHub's release routes, fetched without an account on 2026-12-24 and trimmed to the members around those the adapter
 * reads. The notes are replaced; a name, an id and an address are as they were answered.
 *
 * @module rest/__test-utils__/recorded/releases-github
 */
import type { HostRecord } from '../../record'

/** A published release with two files, as `GET /repos/cli/cli/releases/tags/v2.63.0` answered it. */
export const GITHUB_RELEASE: HostRecord = {
  url: 'https://api.github.com/repos/cli/cli/releases/187910174',
  html_url: 'https://github.com/cli/cli/releases/tag/v2.63.0',
  id: 187910174,
  tag_name: 'v2.63.0',
  target_commitish: '1fe14c956d057e6abda50a76d8820a6e668ba70a',
  name: 'GitHub CLI 2.63.0',
  draft: false,
  immutable: false,
  prerelease: false,
  created_at: '2024-11-27T20:57:08Z',
  published_at: '2024-11-27T21:10:54Z',
  upload_url: 'https://uploads.github.com/repos/cli/cli/releases/187910174/assets{?name,label}',
  body: 'The notes.',
  assets: [
    {
      url: 'https://api.github.com/repos/cli/cli/releases/assets/209499373',
      id: 209499373,
      name: 'gh_2.63.0_checksums.txt',
      label: 'GitHub CLI 2.63.0 checksums',
      content_type: 'text/plain; charset=utf-8',
      state: 'uploaded',
      size: 1856,
      browser_download_url: 'https://github.com/cli/cli/releases/download/v2.63.0/gh_2.63.0_checksums.txt',
    },
    {
      url: 'https://api.github.com/repos/cli/cli/releases/assets/209499372',
      id: 209499372,
      name: 'gh_2.63.0_linux_386.deb',
      label: 'GitHub CLI 2.63.0 linux 386 deb',
      content_type: 'application/x-debian-package',
      state: 'uploaded',
      size: 12560572,
      browser_download_url: 'https://github.com/cli/cli/releases/download/v2.63.0/gh_2.63.0_linux_386.deb',
    },
  ],
}

/** What GitHub answers for a tag without a published release, as `GET /repos/cli/cli/releases/tags/no-such-tag-xyz` did. */
export const GITHUB_NO_RELEASE: HostRecord = {
  message: 'Not Found',
  documentation_url: 'https://docs.github.com/rest/releases/releases#get-a-release-by-tag-name',
  status: '404',
}

/** The commit an annotated tag names, as `GET /repos/git/git/commits/refs/tags/v2.47.0` answered it with GitHub's media type for an id. */
export const GITHUB_TAGGED_COMMIT = '777489f9e09c8d0dd6b12f9d90de6376330577a2'

/** What GitHub answers for a tag it finds no commit for, as `GET /repos/git/git/commits/refs/tags/no-such-xyz` did. */
export const GITHUB_NO_COMMIT: HostRecord = {
  message: 'No commit found for SHA: refs/tags/no-such-xyz',
  documentation_url: 'https://docs.github.com/rest/commits/commits#get-a-commit',
  status: '422',
}
