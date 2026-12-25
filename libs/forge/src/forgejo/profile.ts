import type { HostProfile } from '../rest/open-host'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** How Forgejo's API is reached and called. */
export const PROFILE: HostProfile = /*#__PURE__*/ freeze({
  kind: 'forgejo',
  name: 'Forgejo',
  tokenSource: 'FORGEJO_TOKEN holds one for the server FORGEJO_SERVER_URL names',
  nested: false,
  limitPhrase: null,
  rootOf: (origin: string) => `${origin}/api/v1`,
  baseOf: (path: string) => `/repos/${path}`,
  headersOf: (token: string) => ({ accept: 'application/json', authorization: `token ${token}` }),
})
