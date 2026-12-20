import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { fileAsset } from './asset'

/**
 * Every byte an asset's content yields.
 *
 * @param content - What the asset yields, chunk by chunk
 * @returns The bytes, as text
 */
async function textOf(content: AsyncIterable<Uint8Array>): Promise<string> {
  const chunks: Uint8Array[] = []
  for await (const chunk of content) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

describe('fileAsset', () => {
  const directory = useTempDir({ prefix: 'release-asset-' })

  it('names the file by its base name, sizes it and serves it as bytes', () => {
    const { name, contentType, size } = fileAsset(directory.write('hf-build.linux-x64', 'binary'))
    expect({ name, contentType, size }).toEqual({ name: 'hf-build.linux-x64', contentType: 'application/octet-stream', size: 6 })
  })

  it('reads the whole file afresh each time its content is asked for', async () => {
    const asset = fileAsset(directory.write('hf-build.linux-x64', 'binary'))
    expect([await textOf(asset.content()), await textOf(asset.content())]).toEqual(['binary', 'binary'])
  })
})
