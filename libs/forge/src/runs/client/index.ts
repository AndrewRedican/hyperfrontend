/**
 * The client of a run-state service: the state of a pipeline's runs read and written over the service's HTTP interface, on the global `fetch`.
 *
 * @module @hyperfrontend/forge/runs/client
 */
export type {
  AttemptChanged,
  AttemptSince,
  AttemptUnchanged,
  RunStateClient,
  RunStateClientDeps,
  RunStateClientOptions,
  RunStateFetch,
  RunStateHeaders,
  RunStateRequestInit,
  RunStateResponse,
  RunStateWrite,
  RunStateWriter,
  UndeliveredWrite,
} from './types'
export { runStateClient } from './client'
