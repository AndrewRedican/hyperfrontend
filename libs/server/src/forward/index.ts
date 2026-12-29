/**
 * Send a request on to another service, chosen by its host: a forward step that streams both ways under the service's bounds, and a host table.
 *
 * @module @hyperfrontend/server/forward
 */
export type { HostTable } from './by-host'
export type { ForwardDeps } from './forward'
export type { Upstream } from './upstream-check'
export { byHost } from './by-host'
export { forward } from './forward'
