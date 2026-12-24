import type { AddressScheme } from '../address/types'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze, hasOwn } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { azureDevOpsAddress } from '../azure-devops/address'
import { bitbucketAddress } from '../bitbucket/address'
import { forgeAddress } from '../forge/address'
import { forgejoAddress } from '../forgejo/address'
import { githubAddress } from '../github/address'
import { gitlabAddress } from '../gitlab/address'

/** The key of every provider the package knows the address scheme of. */
export type KnownHost = 'github' | 'gitlab' | 'bitbucket' | 'azure-devops' | 'forgejo' | 'forge'

/** One host a caller knows. */
export interface DeclaredHost {
  /** The provider whose software the host runs. */
  readonly kind: KnownHost
  /** The host's web origin, where that is not `https` on the default port. */
  readonly origin?: string
}

/** Hosts a caller knows, by hostname in lower case: a hostname's kind, and its web origin where that is not `https` on the default port. */
export type DeclaredHosts = Readonly<Record<string, DeclaredHost>>

/** Every provider the package knows the address scheme of, in a fixed order. */
export const KNOWN_HOSTS: readonly KnownHost[] = /*#__PURE__*/ freeze(['github', 'gitlab', 'bitbucket', 'azure-devops', 'forgejo', 'forge'])

/** The address scheme of every known provider, by its key. */
export const SCHEMES: Readonly<Record<KnownHost, AddressScheme>> = /*#__PURE__*/ freeze({
  github: githubAddress,
  gitlab: gitlabAddress,
  bitbucket: bitbucketAddress,
  'azure-devops': azureDevOpsAddress,
  forgejo: forgejoAddress,
  forge: forgeAddress,
})

/** Every hostname a scheme claims exactly, with its kind. */
export const HOSTNAMES: ReadonlyMap<string, KnownHost> = /*#__PURE__*/ createMap<string, KnownHost>(
  /*#__PURE__*/ KNOWN_HOSTS.flatMap((kind) => SCHEMES[kind].hostnames.map((hostname): [string, KnownHost] => [hostname, kind]))
)

// note: The order the naming habits are asked in: a hostname that carries two providers' words belongs to the earlier one.
const LIKELY_ORDER: readonly KnownHost[] = /*#__PURE__*/ freeze(['azure-devops', 'github', 'gitlab', 'bitbucket', 'forgejo'])

/**
 * Tells whether a host's kind is one the package knows the address scheme of.
 *
 * @param kind - Any text: the kind of a repository's host, or a value from configuration.
 * @returns `true` only for the key of a known provider.
 *
 * @example Telling a known provider from a kind a caller formats itself
 * ```typescript
 * import { isKnownHost } from '@hyperfrontend/forge/hosts'
 *
 * isKnownHost('forgejo') // => true
 * isKnownHost('custom') // => false
 * ```
 */
export function isKnownHost(kind: string): kind is KnownHost {
  return hasOwn(SCHEMES, kind)
}

/**
 * Answers the provider a hostname belongs to: a declared host first, then a hostname some scheme claims exactly,
 * then the naming habits in a fixed order (Azure DevOps, GitHub, GitLab, Bitbucket, Forgejo).
 *
 * @param hostname - A hostname, in any case.
 * @param declared - Hosts the caller knows, which a name alone would not reveal.
 * @returns The provider's key, or `null` when nobody claims the hostname.
 *
 * @example A self-managed instance is known by its name, and any other host by being declared
 * ```typescript
 * import { hostOf } from '@hyperfrontend/forge/hosts'
 *
 * hostOf('gitlab.example.com') // => 'gitlab'
 * hostOf('code.example.com') // => null
 * hostOf('code.example.com', { 'code.example.com': { kind: 'forgejo' } }) // => 'forgejo'
 * ```
 */
export function hostOf(hostname: string, declared?: DeclaredHosts): KnownHost | null {
  const normalized = hostname.toLowerCase()
  if (declared !== undefined && hasOwn(declared, normalized)) {
    return declared[normalized].kind
  }
  return HOSTNAMES.get(normalized) ?? LIKELY_ORDER.find((kind) => SCHEMES[kind].claims(normalized) === 'likely') ?? null
}
