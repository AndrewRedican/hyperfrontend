import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { after, afterEach } from 'node:test'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseAll, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** One delivery as a webhook receiver took it in. */
export interface ReceivedDelivery {
  /** Where it was sent: the whole URL for a stand-in `fetch`, the path and query for a listener. */
  readonly url: string
  /** The request's method. */
  readonly method: string
  /** The request's headers, their names in lower case. */
  readonly headers: Readonly<Record<string, string>>
  /** The body, decoded as UTF-8. */
  readonly body: string
  /** What the sender asked of a redirect, or `undefined` where a listener cannot know. */
  readonly redirect: string | undefined
  /** The signal the sender gave, or `undefined` where a listener cannot know. */
  readonly signal: AbortSignal | undefined
}

/** What a webhook receiver keeps for a spec. */
export interface Receiver {
  /** Every delivery taken in, in order. */
  readonly deliveries: ReceivedDelivery[]
  /** Settles with a delivery once that many have been taken in, counted from 1: the wait is on the delivery itself, never on a time. */
  arrival(count: number): Promise<ReceivedDelivery>
}

/** A webhook receiver that is an HTTP function, to hand in as `ForgeOptions.fetch`. */
export interface StandInReceiver extends Receiver {
  /** The HTTP function, which contacts nothing. */
  readonly fetch: typeof fetch
}

/** A webhook receiver that is a listener on the loopback interface. */
export interface LoopbackReceiver extends Receiver {
  /** The origin it listens on, `http://127.0.0.1:<port>`. */
  readonly origin: string
  /** Stops listening and ends every connection. */
  close(): Promise<void>
}

/** What a loopback receiver answers one delivery with. */
export interface ReceiverAnswer {
  /** The status. */
  readonly status: number
  /** Headers of the answer, such as a redirect's `Location`. */
  readonly headers?: Readonly<Record<string, string>>
}

/** Someone waiting for a count of deliveries. */
interface Waiter {
  /** How many deliveries it waits for. */
  readonly count: number
  /** Settles the wait. */
  readonly settle: (delivery: ReceivedDelivery) => void
}

/** What a receiver keeps, with the way in for each delivery. */
interface Keeping extends Receiver {
  /** Keeps a delivery and settles the waits it ends. */
  take(delivery: ReceivedDelivery): void
}

/**
 * Builds what a receiver keeps: its deliveries, and the waits on them.
 *
 * @returns The record, and the function a receiver calls with each delivery it takes in.
 */
function keeping(): Keeping {
  const deliveries: ReceivedDelivery[] = []
  const waiters = createSet<Waiter>()
  return {
    deliveries,
    arrival: (count) =>
      createPromise<ReceivedDelivery>((settle) => {
        const arrived = deliveries[count - 1]
        if (arrived === undefined) waiters.add({ count, settle })
        else settle(arrived)
      }),
    take: (delivery) => {
      deliveries.push(delivery)
      for (const waiter of [...waiters].filter((entry) => entry.count === deliveries.length)) {
        waiters.delete(waiter)
        waiter.settle(delivery)
      }
    },
  }
}

/**
 * Answers a delivery never: the promise rejects only when the sender's signal aborts, as `fetch` does for a receiver that hangs.
 *
 * @param delivery - The delivery to leave unanswered.
 * @returns A promise that rejects with the signal's reason once it aborts.
 *
 * @example A receiver that hangs on every delivery
 * ```typescript
 * const receiver = standInReceiver((delivery) => unanswered(delivery))
 * ```
 */
export function unanswered(delivery: ReceivedDelivery): Promise<Response> {
  return createPromise<Response>((_resolve, reject) => {
    const signal = delivery.signal as AbortSignal
    if (signal.aborted) reject(signal.reason as Error)
    else signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true })
  })
}

/**
 * Builds a webhook receiver that is an HTTP function: it contacts nothing, keeps every delivery, and answers each as a spec says.
 *
 * @param answer - What each delivery is answered with, given the delivery and its place from 0; 204 for every one when omitted.
 * @returns The receiver, whose `fetch` is handed in as `ForgeOptions.fetch`.
 *
 * @example A receiver that fails its first delivery
 * ```typescript
 * const receiver = standInReceiver((_delivery, index) => new Response(null, { status: index === 0 ? 500 : 204 }))
 * const forge = await startForge({ dataDir: temp.path, options: { fetch: receiver.fetch } })
 * ```
 */
export function standInReceiver(
  answer: (delivery: ReceivedDelivery, index: number) => Response | Promise<Response> = () => new Response(null, { status: 204 })
): StandInReceiver {
  const kept = keeping()
  return {
    deliveries: kept.deliveries,
    arrival: kept.arrival,
    fetch: ((url: string, init: RequestInit) => {
      const delivery: ReceivedDelivery = {
        url,
        method: init.method as string,
        headers: fromEntries(entries(init.headers as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value])),
        body: init.body as string,
        redirect: init.redirect,
        signal: init.signal as AbortSignal,
      }
      kept.take(delivery)
      return promiseResolve(answer(delivery, kept.deliveries.length - 1))
    }) as typeof fetch,
  }
}

// note: The listeners that have not been closed: a test that throws before its own close leaves one, and a spec file's process that still holds one never exits.
const listening = createSet<Server>()

/**
 * Closes a listener and every connection it holds.
 *
 * @param server - What a spec started and is done with.
 * @returns A promise that settles once it has closed.
 */
function closeListener(server: Server): Promise<void> {
  listening.delete(server)
  return createPromise<void>((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
}

/**
 * Closes every listener a test left open.
 *
 * @returns A promise that settles once each has closed.
 */
async function closeLeft(): Promise<void> {
  await promiseAll([...listening].map((server) => closeListener(server)))
}

afterEach(closeLeft)
after(closeLeft)

/**
 * Starts a webhook receiver on the loopback interface, on a port the operating system chooses: it keeps every delivery and answers each
 * as a spec says. A listener a failed test leaves open is closed after the test.
 *
 * @param answer - What each delivery is answered with, given the delivery and its place from 0; 204 for every one when omitted.
 * @returns The receiver, listening.
 *
 * @example A receiver that redirects its first delivery
 * ```typescript
 * const receiver = await loopbackReceiver((_delivery, index) =>
 *   index === 0 ? { status: 302, headers: { Location: 'http://127.0.0.1:9/elsewhere' } } : { status: 204 }
 * )
 * ```
 */
export async function loopbackReceiver(
  answer: (delivery: ReceivedDelivery, index: number) => ReceiverAnswer = () => ({ status: 204 })
): Promise<LoopbackReceiver> {
  const kept = keeping()
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const delivery: ReceivedDelivery = {
        url: request.url as string,
        method: request.method as string,
        headers: fromEntries(entries(request.headers).map(([name, value]) => [name, [value ?? []].flat().join(', ')])),
        body: Buffer.concat(chunks).toString('utf8'),
        redirect: undefined,
        signal: undefined,
      }
      const answered = answer(delivery, kept.deliveries.length)
      response.writeHead(answered.status, answered.headers).end()
      kept.take(delivery)
    })
  })
  listening.add(server)
  await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    deliveries: kept.deliveries,
    arrival: kept.arrival,
    close: () => closeListener(server),
  }
}
