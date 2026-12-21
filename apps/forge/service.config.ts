import type { ForgeSettings } from '@hyperfrontend/forge/service'

// note: The id of the OAuth client people sign in with, made under the project's Google account; an id is public, and the client's secret goes in the variable FORGE_GOOGLE_CLIENT_SECRET, never here
const GOOGLE_CLIENT_ID = '994982818058-mdidbv78cl42r670jurqbvj2pp84b7lq.apps.googleusercontent.com'

/**
 * The configuration the service-forge service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * `site` is how the instance names itself, `namespaces` is where repositories may be created, and `signIn` is who may prove who they are, each provider's secret read from the variable it names.
 * `owners` is empty until the owner's subject at the provider is known: a person reads it on their own profile page after signing in once, and until it is listed here the owner's API answers 403 to everyone and no owner's token can be made.
 * `outbound` is every origin the instance may contact for a mirror or a webhook. `credentials` is empty: a pull mirror of a public repository presents none, and no token that may write to GitHub sits on the host until a push mirror needs one.
 * The tenant and the token prefix are left at the library's defaults. Both are fixed for the life of the instance's data, and the tenant is also the name the instance has at the central shield.
 */
const immutable: ForgeSettings = {
  schema: 1,
  site: {
    name: 'hyperfrontend',
    links: [
      { label: 'Documentation', href: 'https://www.hyperfrontend.dev/docs/' },
      { label: 'GitHub', href: 'https://github.com/AndrewRedican/hyperfrontend' },
      { label: 'Privacy', href: 'https://www.hyperfrontend.dev/privacy/' },
      { label: 'Terms', href: 'https://www.hyperfrontend.dev/terms/' },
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
      scopes: ['openid', 'profile'],
      variable: 'FORGE_GOOGLE_CLIENT_SECRET',
    },
  ],
  outbound: ['https://github.com'],
  credentials: [],
  hookSecrets: [],
  // why: Railway's Hobby plan caps a volume at 5,000 MB, and one backup set of this repository was 176 MB on 2026-12-19; 7 daily and 6 monthly sets come to about 2.3 GB, leaving the rest of the volume to the repository, its database and growth
  limits: { backupDays: 7, backupMonths: 6 },
}

export default { immutable }
