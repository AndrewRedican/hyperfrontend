/* lint-disable workspace/lib-require-jsdoc-example */
import type { Handler, ServiceRequest } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { MetadataDocument } from '@hyperfrontend/server/store'
import type { RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import { statfsSync } from 'node:fs'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { actorOf, AUDIT } from '../audit'
import { profileIdOf } from '../registry/profiles'
import { isRepositoryName } from '../registry/repositories'
import { apiAnswer, newRepository, objectBody, pageQuery, refusal, repositoryChanges } from './bodies'

/** A handler of the owner's API, behind the owner's checks. */
export type ApiHandler = Handler<Identified, Readonly<Record<string, string>>>

/** What the owner's API reports beside the registry's own: the egress budgets and the last backup, from the parts that keep them. */
export interface StatusExtras {
  /** This hour's and today's anonymous bytes against each budget, or `null` before Part 6. */
  readonly budgets: () => unknown
  /** The last backup turn, or `null`. */
  readonly lastBackup: () => unknown
}

const PROFILE_ID = /^[0-9a-f]{32}$/

/**
 * Builds the handlers of the owner's API over the registry: status, repositories, collaborators, profiles, tokens and the audit.
 *
 * @param runtime - The running instance.
 * @param registry - The registry the handlers read and write.
 * @param extras - What other parts add to the status.
 * @returns The handlers, by route name.
 */
export function registryHandlers(runtime: ForgeRuntime, registry: Registry, extras: StatusExtras): Readonly<Record<string, ApiHandler>> {
  const { tenant, settings } = runtime
  const { collections } = registry
  const existing = async (request: ServiceRequest<Readonly<Record<string, string>>>): Promise<MetadataDocument<RepositoryRecord>> => {
    const found = await registry.find(request.params['ns'] as string, request.params['name'] as string)
    if (found === null) throw refusal(404, 'not-found')
    return found
  }
  return freeze<Readonly<Record<string, ApiHandler>>>({
    status: () => {
      const volume = statfsSync(runtime.layout.root)
      return apiAnswer(200, {
        children: {
          transport: runtime.pools.transport.inUse(),
          pages: runtime.pools.pages.inUse(),
          background: runtime.pools.background.inUse(),
        },
        jobs: registry.jobs.counts(),
        lease: runtime.lease.held(),
        freeBytes: volume.bavail * volume.bsize,
        lastBackup: extras.lastBackup(),
        budgets: extras.budgets(),
        shield: runtime.shieldKind,
      })
    },
    listRepositories: async (request) => {
      const { limit, cursor } = pageQuery(request, 'after')
      const page = await collections.repositories.list(tenant, { limit, ...(cursor === undefined ? {} : { after: cursor }) })
      return apiAnswer(200, { repositories: page.data.map((document) => document.value), next: page.after ?? null })
    },
    createRepository: async (request, { principal, signal }) => {
      const namespace = request.params['ns'] as string
      const name = request.params['name'] as string
      if (!settings.namespaces.includes(namespace)) throw refusal(400, 'invalid', 'ns')
      if (!isRepositoryName(namespace, name)) throw refusal(400, 'invalid', 'name')
      const wanted = newRepository(
        await objectBody(request, ['visibility', 'defaultBranch', 'description', 'pushLimitBytes', 'allowForcePush'])
      )
      const record = await registry.repositories.create(
        namespace,
        name,
        wanted,
        actorOf(principal),
        profileIdOf(principal.issuer, principal.subject),
        signal
      )
      registry.preparation.prepared(record.id)
      return apiAnswer(201, { repository: record })
    },
    updateRepository: async (request, { principal, signal }) => {
      const found = await existing(request)
      const changes = repositoryChanges(
        await objectBody(request, ['visibility', 'defaultBranch', 'description', 'pushLimitBytes', 'allowForcePush'])
      )
      return apiAnswer(200, {
        repository: await registry.repositories.update(found.value, changes, found.version, actorOf(principal), signal),
      })
    },
    deleteRepository: async (request, { principal, signal }) => {
      const found = await existing(request)
      if (request.query.get('confirm') !== `${found.value.namespace}/${found.value.name}`) throw refusal(400, 'confirm-missing', 'confirm')
      await registry.repositories.delete(found.value, found.version, actorOf(principal), signal)
      return { status: 204, headers: { 'Cache-Control': 'no-store' }, body: null }
    },
    listProfiles: async (request) => {
      const { limit, cursor } = pageQuery(request, 'after')
      const page = await collections.profiles.list(tenant, { limit, ...(cursor === undefined ? {} : { after: cursor }) })
      return apiAnswer(200, {
        profiles: page.data.map((document) => ({
          id: document.id,
          issuer: document.value.issuer,
          subject: document.value.subject,
          name: document.value.name,
          lastSignInAt: document.value.lastSignInAt,
        })),
        next: page.after ?? null,
      })
    },
    listCollaborators: async (request) => {
      const found = await existing(request)
      const page = await collections.collaborators.list(tenant, { prefix: `${found.value.id}/`, limit: 200 })
      return apiAnswer(200, {
        collaborators: page.data.map((entry) => ({
          profile: entry.id.slice(found.value.id.length + 1),
          access: entry.value.access,
          addedAt: entry.value.addedAt,
        })),
      })
    },
    putCollaborator: async (request, { principal }) => {
      const found = await existing(request)
      const profile = request.params['profile'] as string
      const { access } = await objectBody(request, ['access'])
      if (access !== 'read' && access !== 'write') throw refusal(400, 'invalid', 'access')
      if (!PROFILE_ID.test(profile) || (await collections.profiles.get(tenant, profile)) === null)
        throw refusal(400, 'profile-unknown', 'profile')
      const id = `${found.value.id}/${profile}`
      const before = await collections.collaborators.get(tenant, id)
      if (before === null) {
        let count = 0
        let after: string | undefined
        do {
          const page = await collections.collaborators.list(tenant, {
            prefix: `${found.value.id}/`,
            limit: 200,
            ...(after === undefined ? {} : { after }),
          })
          count += page.data.length
          after = page.after
        } while (after !== undefined && count < runtime.limits.collaborators)
        if (count >= runtime.limits.collaborators) throw refusal(409, 'too-many-collaborators')
      }
      const path = `${found.value.namespace}/${found.value.name}`
      const reverse = await collections.profileAccess.get(tenant, `${profile}/${found.value.id}`)
      await collections.profileAccess.put(tenant, `${profile}/${found.value.id}`, { schema: 1, access, path }, reverse?.version ?? null)
      await collections.collaborators.put(
        tenant,
        id,
        { schema: 1, access, addedAt: before?.value.addedAt ?? runtime.now() },
        before?.version ?? null
      )
      await runtime.stores.audit.append(tenant, AUDIT.collaborator('collaborator.put', actorOf(principal), found.value.id, profile, access))
      return apiAnswer(before === null ? 201 : 200, { profile, access })
    },
    deleteCollaborator: async (request, { principal }) => {
      const found = await existing(request)
      const profile = request.params['profile'] as string
      const forward = await collections.collaborators.get(tenant, `${found.value.id}/${profile}`)
      if (forward !== null) await collections.collaborators.delete(tenant, forward.id, forward.version)
      const reverse = await collections.profileAccess.get(tenant, `${profile}/${found.value.id}`)
      if (reverse !== null) await collections.profileAccess.delete(tenant, reverse.id, reverse.version)
      if (forward !== null)
        await runtime.stores.audit.append(
          tenant,
          AUDIT.collaborator('collaborator.delete', actorOf(principal), found.value.id, profile, null)
        )
      return { status: 204, headers: { 'Cache-Control': 'no-store' }, body: null }
    },
    listTokens: async (request) => {
      const { limit, cursor } = pageQuery(request, 'after')
      const page = await collections.tokenOwners.list(tenant, { limit, ...(cursor === undefined ? {} : { after: cursor }) })
      const tokens = []
      for (const entry of page.data) {
        const token = await collections.tokens.get(tenant, entry.value.digest)
        if (token !== null) {
          const { id, profile, name, scopes, createdAt, expiresAt } = token.value
          tokens.push({ id, profile, name, scopes, createdAt, expiresAt })
        }
      }
      return apiAnswer(200, { tokens, next: page.after ?? null })
    },
    revokeToken: async (request, { principal }) => {
      if (!(await registry.tokens.revoke(request.params['id'] as string, null, actorOf(principal), 'api'))) throw refusal(404, 'not-found')
      return { status: 204, headers: { 'Cache-Control': 'no-store' }, body: null }
    },
    readAudit: async (request) => {
      const { limit, cursor } = pageQuery(request, 'before')
      const page = await runtime.stores.audit.read(tenant, { limit, ...(cursor === undefined ? {} : { after: cursor }) })
      return apiAnswer(200, { records: page.data, next: page.after ?? null })
    },
  })
}
