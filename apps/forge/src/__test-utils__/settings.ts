import type { ForgeOwner, ForgeSettings } from '@hyperfrontend/forge/service'

/** The owner of the specs' instances, whose issuer nothing listens on: a token of theirs comes from the owner's token command's function. */
export const OWNER: ForgeOwner = { issuer: 'http://127.0.0.1:1', subject: 'spec-owner' }

/** The variable that holds the client's secret of the specs' one provider. */
export const PROVIDER_VARIABLE = 'FORGE_SPEC_PROVIDER_SECRET'

/** The settings the specs run an instance with: one namespace, one owner and one provider on the loopback interface, which nothing contacts. */
export const SPEC_SETTINGS: ForgeSettings = {
  schema: 1,
  site: { name: 'Spec Forge' },
  owners: [OWNER],
  namespaces: ['spec'],
  signIn: [{ name: 'spec', label: 'Spec', issuer: OWNER.issuer, clientId: 'spec', scopes: ['openid'], variable: PROVIDER_VARIABLE }],
  outbound: [],
  credentials: [],
  hookSecrets: [],
}

/** The variables an instance on those settings needs beside where it listens and where its data is. */
export const SPEC_VARIABLES: Readonly<Record<string, string>> = {
  FORGE_SESSION_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64url')}`,
  FORGE_REQUESTS_PER_MINUTE: '100000',
  // why: an instance refuses a push while its volume has less than 2 GiB free, which a developer's disk may well have
  FORGE_MIN_FREE_BYTES: '0',
  [PROVIDER_VARIABLE]: 'spec-provider-secret',
}
