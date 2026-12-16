import type { LineSink } from '@hyperfrontend/server/lines'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

// note: How the line begins that the kernel writes for a list a consumer already held: the route `list` of `consumerRoutes`, answered 304.
const UNCHANGED = 'request method=GET route=list status=304 outcome=sent '

/**
 * Keeps out of the log service the lines that say a consumer asked for the list and held it already. Every consumer asks every half minute,
 * so they are half of all the lines every service writes, and they say nothing. They still go to standard output.
 *
 * @param sink - The sink the shield's lines go to, or `null` for none.
 * @returns The sink without those lines, or `null` for none.
 *
 * @example
 * ```typescript
 * const sink = withoutUnchangedLists(openLines(values.logs, { report: context.report }))
 * sink?.write('request method=GET route=list status=304 outcome=sent ms=1') // not sent
 * sink?.write('request method=GET route=list status=200 outcome=sent ms=2') // sent
 * ```
 */
export function withoutUnchangedLists(sink: LineSink | null): LineSink | null {
  if (sink === null) return null
  return freeze({
    write: (line: string): void => {
      if (!line.startsWith(UNCHANGED)) sink.write(line)
    },
    flush: () => sink.flush(),
  })
}
