/**
 * Safe copies of `structuredClone`, MessageChannel and BroadcastChannel captured
 * at load, and helpers that post through the target's own `postMessage`.
 *
 * @module @hyperfrontend/immutable-api-utils/built-in-copy/messaging
 */

const _Reflect = globalThis.Reflect
const _freeze = globalThis.Object.freeze
const _structuredClone = typeof globalThis.structuredClone === 'function' ? globalThis.structuredClone : undefined
const _MessageChannel = typeof globalThis.MessageChannel === 'function' ? globalThis.MessageChannel : undefined
const _BroadcastChannel = typeof globalThis.BroadcastChannel === 'function' ? globalThis.BroadcastChannel : undefined

/**
 * (Safe copy) Creates a deep clone of a value using the structured clone algorithm.
 * Available in modern browsers and Node.js 17+.
 *
 * @param value - The value to clone.
 * @param options - Optional transfer or serialization options.
 * @returns A deep clone of the value.
 */
export const structuredClone = _structuredClone
  ? <T>(value: T, options?: StructuredSerializeOptions): T => _structuredClone(value, options)
  : undefined

/**
 * (Safe copy) Creates a new MessageChannel using the captured constructor.
 * MessageChannel provides two ports for bidirectional communication.
 *
 * @returns A new MessageChannel instance or undefined if not available.
 */
export const createMessageChannel = _MessageChannel
  ? (): MessageChannel => _Reflect.construct(_MessageChannel, []) as MessageChannel
  : undefined

/**
 * (Safe copy) Creates a new BroadcastChannel using the captured constructor.
 * BroadcastChannel enables communication between browsing contexts with the same origin.
 *
 * @param name - Identifier for the broadcast channel that other contexts use to subscribe.
 * @returns A new BroadcastChannel instance or undefined if not available.
 */
export const createBroadcastChannel = _BroadcastChannel
  ? (name: string): BroadcastChannel => _Reflect.construct(_BroadcastChannel, [name]) as BroadcastChannel
  : undefined

/**
 * PostMessage options for Window.postMessage.
 */
export interface PostMessageToWindowOptions {
  /**
   * The target origin for the message (e.g., "https://example.com" or "*").
   */
  targetOrigin: string

  /**
   * Array of Transferable objects to transfer ownership.
   */
  transfer?: Transferable[]
}

/**
 * Posts a message to a Window object, requiring an explicit target origin.
 * It calls the target's own `postMessage` at call time; nothing is captured.
 *
 * @param target - Destination window, iframe, or popup context.
 * @param message - The data payload to send, must be structured-cloneable.
 * @param options - Target origin and optional transferables.
 *
 * @example Posting message to Window
 * ```typescript
 * const iframe = document.querySelector('iframe')
 * postMessageToWindow(iframe.contentWindow, { action: 'refresh' }, {
 *   targetOrigin: 'https://trusted.example.com',
 * })
 * ```
 */
export const postMessageToWindow = (target: Window, message: unknown, options: PostMessageToWindowOptions): void => {
  target.postMessage(message, options.targetOrigin, options.transfer)
}

/**
 * Posts a message to a Worker through the worker's own `postMessage`, looked up at call time.
 *
 * @param target - Web Worker or service worker instance.
 * @param message - The data payload to send, must be structured-cloneable.
 * @param transfer - Optional array of Transferable objects.
 *
 * @example Posting message to Worker
 * ```typescript
 * const worker = new Worker('worker.js')
 * postMessageToWorker(worker, { task: 'process', data: [1, 2, 3] })
 * ```
 */
export const postMessageToWorker = (target: Worker, message: unknown, transfer?: Transferable[]): void => {
  if (transfer) {
    target.postMessage(message, transfer)
  } else {
    target.postMessage(message)
  }
}

/**
 * Posts a message to a MessagePort through the port's own `postMessage`, looked up at call time.
 *
 * @param port - One end of a two-way communication channel.
 * @param message - The data payload to send, must be structured-cloneable.
 * @param transfer - Optional array of Transferable objects.
 *
 * @example Posting message to MessagePort
 * ```typescript
 * const channel = new MessageChannel()
 * postMessageToPort(channel.port1, { status: 'ready' })
 * ```
 */
export const postMessageToPort = (port: MessagePort, message: unknown, transfer?: Transferable[]): void => {
  if (transfer) {
    port.postMessage(message, transfer)
  } else {
    port.postMessage(message)
  }
}

/**
 * Posts a message to a BroadcastChannel through the channel's own `postMessage`, looked up at call time.
 *
 * @param channel - Named broadcast channel for same-origin contexts.
 * @param message - The data payload to send, must be structured-cloneable.
 *
 * @example Broadcasting to channel
 * ```typescript
 * const channel = new BroadcastChannel('app-updates')
 * postMessageToBroadcast(channel, { type: 'cache-invalidate' })
 * ```
 */
export const postMessageToBroadcast = (channel: BroadcastChannel, message: unknown): void => {
  channel.postMessage(message)
}

/**
 * (Safe copy) Namespace object containing all Messaging functions.
 * Note: Importing this imports all methods in this namespace (no tree-shaking).
 */
export const Messaging = /*#__PURE__*/ _freeze({
  structuredClone,
  createMessageChannel,
  createBroadcastChannel,
  postMessageToWindow,
  postMessageToWorker,
  postMessageToPort,
  postMessageToBroadcast,
} as const)
