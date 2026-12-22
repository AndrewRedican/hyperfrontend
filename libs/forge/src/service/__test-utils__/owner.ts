import type { ForgeSettings } from '../settings'
import type { StandInIssuers } from './issuer'
import type { SpecAnswer, SpecForge, SpecForgeSetup } from './service'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { standInIssuers } from './issuer'
import { SETTINGS, signIn, startForge } from './service'

/** The origin the specs' instance is configured with, which a session's write must send. */
export const ORIGIN = 'http://127.0.0.1:8080'

/** The specs' first provider. */
export const ONE = { name: 'one', issuer: 'https://one.test' } as const

/** Settings with an owner of the first provider. */
export const OWNED: ForgeSettings = { ...SETTINGS, owners: [{ issuer: ONE.issuer, subject: 'owner-1' }] }

/**
 * Reads the token out of the page that shows it once.
 *
 * @param html - The page the token form answered with.
 * @returns The token, or `undefined` when the page shows none.
 *
 * @example The token a form made
 * ```typescript
 * const token = shownToken((await forge.send('POST', '/-/tokens', headers, 'name=ci&scope=read&days=1')).body)
 * ```
 */
export function shownToken(html: string): string | undefined {
  return /<code data-copy>([^<]+)<\/code>/.exec(html)?.[1]
}

/** An instance with stand-in issuers and an owner signed in. */
export interface OwnedForge {
  /** The instance. */
  readonly forge: SpecForge
  /** Its issuers. */
  readonly issuers: StandInIssuers
  /** The owner's session cookie. */
  readonly owner: string
  /** Calls the owner's API with a session cookie, or with a Bearer token when the credential starts with `Bearer `. */
  api(method: string, path: string, credential: string | null, body?: unknown): Promise<SpecAnswer>
  /** Signs a person in through the first provider and answers their cookie. */
  person(subject: string, claims?: Readonly<Record<string, unknown>>): Promise<string>
}

/**
 * Starts an instance whose identity tier speaks to stand-in issuers on the hand clock, and signs its owner in.
 *
 * @param setup - What differs from the specs' instance; its settings default to those with an owner.
 * @returns The instance, its issuers, the owner's cookie and two helpers.
 *
 * @example A repository made by the owner
 * ```typescript
 * const { api, owner } = await startOwned({ dataDir: temp.path })
 * await api('PUT', '/-/api/v0/repositories/acme/widgets', owner, { visibility: 'public', defaultBranch: 'main' })
 * ```
 */
export async function startOwned(setup: SpecForgeSetup): Promise<OwnedForge> {
  const clock = setup.clock ?? { now: 1765238400000 }
  const issuers = standInIssuers(() => clock.now)
  const forge = await startForge({
    settings: OWNED,
    ...setup,
    clock,
    options: {
      identity: {
        http: issuers.http,
        clock: {
          now: () => clock.now,
          setTimeout: (callback, ms) => setTimeout(callback, ms),
          clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
        },
      },
      ...setup.options,
    },
  })
  const person = (subject: string, claims: Readonly<Record<string, unknown>> = {}): Promise<string> =>
    signIn(forge, issuers, ONE, { sub: subject, ...claims })
  const owner = await person('owner-1', { name: 'Owner' })
  return {
    forge,
    issuers,
    owner,
    person,
    api: (method, path, credential, body) =>
      forge.send(
        method,
        `/-/api/v0${path}`,
        {
          ...(credential === null
            ? {}
            : credential.startsWith('Bearer ')
              ? { Authorization: credential }
              : { Cookie: credential, Origin: ORIGIN }),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body === undefined ? undefined : stringify(body)
      ),
  }
}
