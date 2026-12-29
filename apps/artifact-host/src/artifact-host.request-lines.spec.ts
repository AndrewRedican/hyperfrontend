import type { Running } from './__test-utils__/run'
import { describe, expect, it } from '@hyperfrontend/testing'
import { runArtifactHost } from './__test-utils__/run'
import { shellTarball } from './__test-utils__/shell'

// note: A release the specs publish, and a digest no release has.
const SHELL = shellTarball({ package: '@acme/clock-shell', version: '1.0.0' })
const NO_RELEASE = 'a'.repeat(64)

/**
 * Runs the service through what a spec does and reads the lines it wrote of the requests for one path.
 *
 * @param path - The path a line is wanted for: every request's line carries its route's name, or its path where no route claimed it.
 * @param act - What the spec sends.
 * @returns Each line of a request whose route or path the text names.
 */
async function linesOf(path: string, act: (running: Running) => Promise<unknown>): Promise<string[]> {
  const running = await runArtifactHost()
  await act(running)
  await running.stop()
  return running.written.filter((line) => line.startsWith('request ') && line.includes(path))
}

describe("a request's line", () => {
  it('names the client it came from', async () => {
    expect(await linesOf('route=list', (running) => running.send('/v1/acme/releases/clock'))).toEqual([
      expect.stringContaining(' client=127.0.0.1 '),
    ])
  })

  it('names the name a list was asked of', async () => {
    expect(await linesOf('route=list', (running) => running.send('/v1/acme/releases/clock'))).toEqual([
      expect.stringContaining(' name=clock'),
    ])
  })

  it('names the name a selection was asked of', async () => {
    expect(await linesOf('route=select', (running) => running.send('/v1/acme/select/clock?range=1'))).toEqual([
      expect.stringContaining(' name=clock'),
    ])
  })

  it('names the name and the version of a tarball that was read', async () => {
    expect(await linesOf('route=tarball', (running) => running.send('/v1/acme/releases/clock/1.0.0/tarball'))).toEqual([
      expect.stringContaining(' name=clock version=1.0.0'),
    ])
  })

  it('names the release a file was asked of by the first 16 characters of its digest', async () => {
    expect(await linesOf('route=artifact', (running) => running.send(`/v1/acme/artifacts/${NO_RELEASE}/index.mjs`))).toEqual([
      expect.stringContaining(' release=aaaaaaaaaaaaaaaa'),
    ])
  })

  it('names what was published, and who published it', async () => {
    expect(await linesOf('route=publish', (running) => running.publish('clock', '1.0.0', SHELL.bytes))).toEqual([
      expect.stringMatching(/ status=201 .* name=clock version=1\.0\.0 publisher=key:local/),
    ])
  })

  it('names nothing a path of the wrong shape says', async () => {
    expect(await linesOf('route=tarball', (running) => running.send('/v1/acme/releases/Clock/1.0.0/tarball'))).toEqual([
      expect.not.stringContaining('name='),
    ])
  })

  it('names no client for a probe, which answers ahead of the note', async () => {
    expect(await linesOf('path=/readyz', (running) => running.send('/readyz'))).toEqual([expect.not.stringContaining('client=')])
  })
})
