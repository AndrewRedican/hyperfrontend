import type { HostProfile } from '../rest/open-host'
import type { PageSize } from '../rest/pages'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The longest page GitLab answers, and how many notes of a million characters fit in one that is read. */
export const PAGE: PageSize = /*#__PURE__*/ freeze({ name: 'per_page', count: 100, fewer: 5 })

/** How GitLab's API is reached and called. */
export const PROFILE: HostProfile = /*#__PURE__*/ freeze({
  kind: 'gitlab',
  name: 'GitLab',
  tokenSource: 'GITLAB_TOKEN holds one for gitlab.com, or for the server CI_SERVER_URL names',
  nested: true,
  limitPhrase: null,
  rootOf: (origin: string) => `${origin}/api/v4`,
  baseOf: (path: string) => `/projects/${encodeURIComponent(path)}`,
  headersOf: (token: string) => ({ accept: 'application/json', authorization: `Bearer ${token}` }),
})
