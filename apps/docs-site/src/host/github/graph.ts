import type { ExplorerDocument } from '@/lib/ci/model'
import { fetchJson } from './fetch'
import { recordUrl } from './sources'

/**
 * The newest dependency graph the main workflow recorded.
 *
 * @param signal - Aborts the read
 * @returns The graph document as recorded, its schema not yet checked
 */
export async function readGraph(signal: AbortSignal): Promise<ExplorerDocument> {
  return (await fetchJson<ExplorerDocument>(recordUrl('graph/latest.json'), { signal })).value
}
