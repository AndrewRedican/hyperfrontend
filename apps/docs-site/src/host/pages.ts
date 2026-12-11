import { ADDRESSES } from '@/lib/repository'

/** The page of the CI host that lists every run of the repository, for a reader the run-state service cannot answer. */
export const RUNS_PAGE = `${ADDRESSES.repository.base}/actions`

/**
 * The CI host's own page of one run, for a run the run-state service does not hold.
 *
 * @param id - The run id, as the CI host counts it
 * @returns The address of the run's page
 */
export function runPage(id: number): string {
  return `${RUNS_PAGE}/runs/${id}`
}
