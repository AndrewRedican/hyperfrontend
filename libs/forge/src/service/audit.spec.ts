import type { AuditEntry } from '@hyperfrontend/server/store'
import { memoryAuditLog } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { actorOf, AUDIT, urlFacts } from './audit'

const ACTOR = actorOf({
  issuer: 'https://one.test',
  subject: 'owner-1',
  tenant: 'forge',
  roles: [],
  credential: { kind: 'session', id: 's1', scopes: null, via: null },
})
const ID = 'a'.repeat(32)
const CHANGES = { created: 1, updated: 2, deleted: 0, refs: ['refs/heads/main', 'refs/tags/v1'], truncated: false, oversize: 0 }

describe('every audit record', () => {
  it.each([
    ['push', AUDIT.push(ACTOR, ID, 'acme/widgets', CHANGES)],
    ['push that overflowed', AUDIT.push(null, ID, 'acme/widgets', null)],
    [
      'push with long refs and oversize events',
      AUDIT.push(null, ID, 'acme/widgets', {
        ...CHANGES,
        refs: Array.from({ length: 40 }, (_, index) => `refs/heads/branch-${index}`),
        oversize: 2,
      }),
    ],
    [
      'push.refused',
      AUDIT.pushRefused(ACTOR, ID, 'acme/widgets', 'object-too-large', 52428800, { index: 2, size: 62914560, part: 'object' }),
    ],
    ['push.refused of a malformed pack', AUDIT.pushRefused(ACTOR, ID, 'acme/widgets', 'pack-malformed', 52428800, null)],
    ['refs.reconciled', AUDIT.reconciled(ID, 'acme/widgets', CHANGES)],
    ['mirror.pull', AUDIT.mirrorPull(ID, 'acme/widgets', CHANGES)],
    ['mirror.push', AUDIT.mirrorPush(ID, 3, 1, 0)],
    ['token.create', AUDIT.token('token.create', ACTOR, ID, 'e'.repeat(32), ['git:read', 'git:write'], 1765238400000, 'form')],
    ['token.revoke by the command', AUDIT.token('token.revoke', null, ID, 'e'.repeat(32), ['admin'], 1765238400000, 'command')],
    ['token.prune', AUDIT.token('token.prune', null, ID, 'e'.repeat(32), ['git:read'], 1765238400000, 'maintenance', 'laptop')],
    ['profile.delete', AUDIT.profile('profile.delete', ACTOR, 'e'.repeat(32), 'https://one.test', 'alice', 'api')],
    ['repository.create', AUDIT.repository('repository.create', ACTOR, ID, 'acme/widgets', [])],
    ['repository.update', AUDIT.repository('repository.update', ACTOR, ID, 'acme/widgets', ['visibility', 'defaultBranch'])],
    ['collaborator.put', AUDIT.collaborator('collaborator.put', ACTOR, ID, 'b'.repeat(32), 'read')],
    ['collaborator.delete', AUDIT.collaborator('collaborator.delete', ACTOR, ID, 'b'.repeat(32), null)],
    ['hook.create', AUDIT.hook('hook.create', ACTOR, ID, 'c'.repeat(32), `https://hooks.example/${'x'.repeat(2000)}`)],
    ['hook.dead', AUDIT.hookDead(ID, 'c'.repeat(32), '3b241101-e2bb-4255-8caf-4136c566a962')],
    ['mirror.put', AUDIT.mirror('mirror.put', ACTOR, ID, 'push', 'https://github.com/acme/widgets.git')],
    ['backup', AUDIT.backup('20261209120000000', 3, 1024, 'd'.repeat(64))],
    ['sign-in', AUDIT.signIn('https://one.test', 'owner-1', 'forge', 'one', 'e'.repeat(32), true)],
  ] as [string, AuditEntry][])('appends %s to a memory log', async (_name, entry) => {
    expect(await memoryAuditLog().append('forge', entry)).toEqual(expect.objectContaining({ action: entry.action }))
  })

  it('cuts the refs at 256 characters and marks the record truncated', () => {
    const entry = AUDIT.push(null, ID, 'acme/widgets', {
      ...CHANGES,
      refs: Array.from({ length: 40 }, (_, index) => `refs/heads/branch-${index}`),
    })
    expect({ length: (entry.detail?.['refs'] as string).length, truncated: entry.detail?.['truncated'] }).toEqual({
      length: 256,
      truncated: true,
    })
  })

  it('writes the name of a pruned token into its detail', () => {
    expect(AUDIT.token('token.prune', null, ID, 'e'.repeat(32), ['git:read'], 1765238400000, 'maintenance', 'laptop').detail).toEqual({
      profile: 'e'.repeat(32),
      name: 'laptop',
      scopes: 'git:read',
      'expires-at': 1765238400000,
      via: 'maintenance',
    })
  })

  it('leaves every member without a value out', () => {
    expect(AUDIT.pushRefused(null, ID, 'acme/widgets', 'pack-malformed', 52428800, null).detail).toEqual({
      path: 'acme/widgets',
      reason: 'pack-malformed',
      limit: 52428800,
    })
  })

  it('records a URL by its origin and a digest', () => {
    expect(urlFacts('https://hooks.example/a?b')).toEqual({
      'url-origin': 'https://hooks.example',
      'url-digest': expect.stringMatching(/^[0-9a-f]{16}$/),
      truncated: undefined,
    })
  })

  it('cuts an origin past 256 characters', () => {
    expect(urlFacts(`https://${'h'.repeat(250)}.example:8443/`)['truncated']).toBe(true)
  })

  it('records an address that is no URL by its digest alone', () => {
    expect(urlFacts('not a url')['url-origin']).toBe('')
  })
})
