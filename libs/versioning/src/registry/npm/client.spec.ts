import type { ChildProcess } from 'node:child_process'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { after, before } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { sendSignal } from '@hyperfrontend/testing/process'
import { createNpmRegistry, escapePackageName, escapeVersion } from './client'

// note: A registry on loopback that answers every request with a 404, as the public registry answers for a package never published. It runs in a child because the client blocks this thread while npm runs.
const ABSENT_REGISTRY = `
const { createServer } = require('node:http')
const server = createServer((request, response) => {
  response.writeHead(404, { 'content-type': 'application/json' })
  response.end('{"error":"Not found"}')
})
server.listen(0, '127.0.0.1', () => process.stdout.write(server.address().port + '\\n'))
`

describe('escapePackageName', () => {
  it.each(['lodash', 'my-package', 'my_package', 'package123'])('allows the valid package name %p', (name) => {
    expect(escapePackageName(name)).toBe(name)
  })

  it.each(['@scope/package', '@hyperfrontend/utils'])('allows the scoped package name %p', (name) => {
    expect(escapePackageName(name)).toBe(name)
  })

  it('allows dots in package names', () => {
    expect(escapePackageName('dotenv.config')).toBe('dotenv.config')
  })

  it('throws for empty name', () => {
    expect(() => escapePackageName('')).toThrow('Package name is required')
  })

  it.each(['package; rm -rf /', 'package`whoami`', 'package$HOME'])('throws for the invalid character in %p', (name) => {
    expect(() => escapePackageName(name)).toThrow('Invalid character')
  })

  it('throws for names exceeding max length', () => {
    const longName = 'a'.repeat(300)
    expect(() => escapePackageName(longName)).toThrow('maximum length')
  })
})

describe('escapeVersion', () => {
  it.each(['1.0.0', '1.0.0-alpha.1', '1.0.0+build.123'])('allows the valid version %p', (version) => {
    expect(escapeVersion(version)).toBe(version)
  })

  it('throws for empty version', () => {
    expect(() => escapeVersion('')).toThrow('Version is required')
  })

  it.each(['1.0.0; ls', '1.0.0$(whoami)'])('throws for the invalid character in %p', (version) => {
    expect(() => escapeVersion(version)).toThrow('Invalid character')
  })
})

// note: A registry on loopback that answers as the public registry does for a name whose first version was staged and never approved: one version, npm's own placeholder, which `latest` names.
const PLACEHOLDER_REGISTRY = `
const { createServer } = require('node:http')
const stub = { name: 'hyperfrontend-staged-only', version: '0.0.0-stage', stub: true, dist: { tarball: 'http://127.0.0.1/stub.tgz' } }
const packument = { name: stub.name, 'dist-tags': { latest: stub.version }, versions: { [stub.version]: stub } }
const server = createServer((request, response) => {
  response.writeHead(200, { 'content-type': 'application/json' })
  response.end(JSON.stringify(packument))
})
server.listen(0, '127.0.0.1', () => process.stdout.write(server.address().port + '\\n'))
`

describe('createNpmRegistry under a silenced npm', () => {
  let registry: ChildProcess

  before(async () => {
    registry = spawn(process.execPath, ['-e', ABSENT_REGISTRY], { stdio: ['ignore', 'pipe', 'inherit'] })
    const [port] = await once(registry.stdout as NonNullable<ChildProcess['stdout']>, 'data')
    jest.stubEnv('npm_config_registry', `http://127.0.0.1:${String(port).trim()}/`)
    jest.stubEnv('npm_config_loglevel', 'silent')
  })

  after(async () => {
    jest.restoreAllMocks()
    await sendSignal(registry, 'SIGTERM')
  })

  it('reads an unpublished package as absent', async () => {
    await expect(createNpmRegistry().getLatestVersion('hyperfrontend-never-published')).resolves.toBeNull()
  })
})

describe('createNpmRegistry against a name that holds only the staging placeholder', () => {
  let registry: ChildProcess

  before(async () => {
    registry = spawn(process.execPath, ['-e', PLACEHOLDER_REGISTRY], { stdio: ['ignore', 'pipe', 'inherit'] })
    const [port] = await once(registry.stdout as NonNullable<ChildProcess['stdout']>, 'data')
    jest.stubEnv('npm_config_registry', `http://127.0.0.1:${String(port).trim()}/`)
  })

  after(async () => {
    jest.restoreAllMocks()
    await sendSignal(registry, 'SIGTERM')
  })

  it('reads the name as one that has published nothing', async () => {
    await expect(createNpmRegistry().getLatestVersion('hyperfrontend-staged-only')).resolves.toBeNull()
  })

  it('still lists the placeholder among the versions the registry holds', async () => {
    await expect(createNpmRegistry().listVersions('hyperfrontend-staged-only')).resolves.toEqual(['0.0.0-stage'])
  })
})
