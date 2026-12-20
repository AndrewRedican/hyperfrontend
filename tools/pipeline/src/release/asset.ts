/**
 * A file on disk as a release's file: the bytes read afresh each time they are asked for, so an upload
 * made again sends the whole file.
 *
 * @module release/asset
 */

import type { ReleaseAsset } from '@hyperfrontend/forge'
import { createReadStream, statSync } from 'node:fs'
import { basename } from 'node:path'

/** The media type every attached file is served as. */
const OCTET_STREAM = 'application/octet-stream'

/**
 * A release's file made of a file on disk.
 *
 * @param path - Where the file is on disk
 * @returns The file under its base name, its size as it is now, served as bytes
 *
 * @example Attaching a built binary to the release of its tag
 * ```typescript
 * const asset = fileAsset('dist/libs/builder/bin/hf-build.linux-x64')
 * asset.name // => 'hf-build.linux-x64'
 * await releases.attach?.('lib-builder@1.2.0', asset)
 * ```
 */
export function fileAsset(path: string): ReleaseAsset {
  return { name: basename(path), contentType: OCTET_STREAM, size: statSync(path).size, content: () => createReadStream(path) }
}
