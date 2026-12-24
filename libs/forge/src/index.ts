/**
 * Contracts for what a repository host does: the capability rule, the one error a call rejects with, and the types of change requests, a CI host, releases and a repository's address.
 *
 * @module @hyperfrontend/forge
 */
export type { RepositoryAddress } from './address/types'
export type { Absent, Capability, Present } from './capability'
export type {
  ChangeRequest,
  ChangeRequestBase,
  ChangeRequestHead,
  ChangeRequestOptions,
  ChangeRequests,
  NewChangeRequest,
} from './change-requests'
export type { ChangeRun, CiFiles, CiHost, CiHostOptions, CiLog, CiRun, HostJob, StartRunRequest } from './ci-host'
export type { ForgeError, ForgeErrorOptions } from './error'
export type { HostEnvironment, HostFetch, HostRequestInit, HostResponse, HostResponseHeaders } from './host-environment'
export type { NewRelease, Release, ReleaseAsset, Releases } from './releases'
export type {
  WebhookAccepted,
  WebhookBody,
  WebhookEvent,
  WebhookEventBase,
  WebhookEventType,
  WebhookHeaderLookup,
  WebhookHeaders,
  WebhookKind,
  WebhookOptions,
  WebhookOtherEvent,
  WebhookReading,
  WebhookRefEvent,
  WebhookRefused,
  WebhookRepository,
  WebhookRun,
  WebhookRunEvent,
} from './webhook'
export { absent, present } from './capability'
export { forgeError, isForgeError } from './error'
