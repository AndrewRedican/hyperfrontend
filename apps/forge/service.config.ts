import type { ForgeSettings } from '@hyperfrontend/forge/service'

// note: The id of the OAuth client people sign in with. THIS IS A STAND-IN: the instance cannot sign anyone in until it is replaced by the id of the client the owner creates at Google; an id is public, and the client's secret goes in the variable FORGE_GOOGLE_CLIENT_SECRET, never here
const GOOGLE_CLIENT_ID = 'REPLACE-WITH-THE-GOOGLE-OAUTH-CLIENT-ID'

/**
 * The configuration the service-forge service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * `site` is how the instance names itself, `namespaces` is where repositories may be created, and `signIn` is who may prove who they are, each provider's secret read from the variable it names.
 * `owners` is empty until the owner's subject at the provider is known: a person reads it on their own profile page after signing in once, and until it is listed here the owner's API answers 403 to everyone and no owner's token can be made.
 * `outbound` is every origin the instance may contact for a mirror or a webhook, and `credentials` is what it may present there, its secret read from the variable it names.
 * The tenant and the token prefix are left at the library's defaults. Both are fixed for the life of the instance's data, and the tenant is also the name the instance has at the central shield.
 */
const immutable: ForgeSettings = {
  schema: 1,
  site: {
    name: 'hyperfrontend',
    links: [
      { label: 'Documentation', href: 'https://www.hyperfrontend.dev/docs/' },
      { label: 'GitHub', href: 'https://github.com/AndrewRedican/hyperfrontend' },
    ],
  },
  owners: [],
  namespaces: ['hyperfrontend'],
  signIn: [
    {
      name: 'google',
      label: 'Google',
      issuer: 'https://accounts.google.com',
      clientId: GOOGLE_CLIENT_ID,
      scopes: ['openid', 'email', 'profile'],
      variable: 'FORGE_GOOGLE_CLIENT_SECRET',
    },
  ],
  outbound: ['https://github.com'],
  credentials: [{ name: 'github', variable: 'FORGE_GITHUB_TOKEN', origin: 'https://github.com', username: 'x-access-token' }],
  hookSecrets: [],
}

export default { immutable }
