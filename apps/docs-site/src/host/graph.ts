import type { ExplorerDocument } from '@/lib/ci/model'
import { readGraph as readRecordedGraph } from './github/graph'
import { STATE_CLIENT } from './run-state/client'

/**
 * The newest dependency graph a main run planned from: the one the run-state service holds, else
 * the last one the records branch kept, from before the service held one or while it cannot be read.
 *
 * @param signal - Aborts the read of the records branch
 * @returns The graph document, its schema not yet checked
 */
export async function readGraph(signal: AbortSignal): Promise<ExplorerDocument> {
  try {
    const held = await STATE_CLIENT.graph()
    if (held !== null) return held.body as ExplorerDocument
  } catch {
    // why: the records branch still holds the graph of the last run that recorded one
  }
  return readRecordedGraph(signal)
}
