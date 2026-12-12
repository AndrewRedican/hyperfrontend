/**
 * What the artifacts endpoint answered on 2026-12-12 for the Windows results of the main run that merged pull request 226
 * (commit 08276260d), asked by name, as the host served it but for the node id; and the same answer after a job is run again,
 * when the name has been uploaded twice.
 *
 * @module host/github/__test-utils__/recorded-artifacts
 */

/** The run. */
export const RECORDED_RUN = '48909102176'

/** The artifact the Windows leg uploaded. */
export const RECORDED_ARTIFACT = 'pipeline-results-windows'

/** The id the host gave the artifact. */
export const RECORDED_ID = 16593945248

/** The answer of `GET /repos/{repository}/actions/runs/{run}/artifacts?name=pipeline-results-windows`. */
export const RECORDED_LISTING = {
  total_count: 1,
  artifacts: [
    {
      id: RECORDED_ID,
      name: RECORDED_ARTIFACT,
      size_in_bytes: 823311,
      url: `https://api.github.com/repos/o/r/actions/artifacts/${RECORDED_ID}`,
      archive_download_url: `https://api.github.com/repos/o/r/actions/artifacts/${RECORDED_ID}/zip`,
      expired: false,
      digest: 'sha256:0ea65f6d79dd5370ed4b1d4f043927edbbc6eb77ce77155d4126355b044e515d',
      created_at: '2026-12-12T02:44:52Z',
      updated_at: '2026-12-12T02:44:52Z',
      expires_at: '2026-12-15T00:54:05Z',
      workflow_run: { id: 48909102176, head_branch: 'main', head_sha: '08276260d9e137e02905971cb02057a62f4f2453' },
    },
  ],
} as const
