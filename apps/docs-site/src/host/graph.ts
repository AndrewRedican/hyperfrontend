import type { ExplorerDocument } from '@/lib/ci/model'
import { STATE_CLIENT } from './run-state/client'

/**
 * The newest dependency graph a main run planned from, as the run-state service holds it. A read the service does not answer rejects, and the explorer says so.
 *
 * @returns The graph document, its schema not yet checked, or null while the service holds none
 */
export async function readGraph(): Promise<ExplorerDocument | null> {
  const held = await STATE_CLIENT.graph()
  return held === null ? null : (held.body as ExplorerDocument)
}
