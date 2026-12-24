import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http'

/** Starts one request, as `request` of `node:http` and of `node:https` do when they are given options and a listener. */
export type RequestFunction = (options: RequestOptions, onResponse: (response: IncomingMessage) => void) => ClientRequest
