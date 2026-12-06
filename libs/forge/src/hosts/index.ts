/**
 * The hosts the package knows: which provider a hostname belongs to, the repository a remote or a page names, and every address of that repository's pages.
 *
 * @module @hyperfrontend/forge/hosts
 */
export type { DeclaredHost, DeclaredHosts, KnownHost } from './registry'
export { hostOf, HOSTNAMES, isKnownHost, KNOWN_HOSTS, SCHEMES } from './registry'
export { addressesOf, repositoryAt, repositoryOfPage } from './resolve'
export { fromPackageShorthand } from './shorthand'
