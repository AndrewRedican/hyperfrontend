import type { BaseContext, ServiceRequest, ServiceResponse } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { Egress, EgressSubject } from '../egress'
import type { ForgeLimits } from '../limits'
import type { RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import type { PageGit, PageRepository } from './git'
import type { PageAudience } from './html'
import type { PageIdentities } from './profile'
import type { ReadmeRenderer } from './readme'
import type { RevisionSource } from './resolve'
import type { RepositoryNames } from './views/parts'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '@hyperfrontend/server'
import { addressKey } from '@hyperfrontend/server/shield'
import { repositoryDirectory } from '../data-dir'
import { objectIdBytes } from '../git/refs'
import { accessOf, listedCaller, meets } from '../registry/access'
import { isRepositoryName } from '../registry/repositories'
import { judgePath } from '../shield'
import { pageGit } from './git'
import { htmlResponse, layout } from './html'

/** What the pages are built from. */
export interface PageDeps {
  /** The running instance. */
  readonly runtime: ForgeRuntime
  /** The registry. */
  readonly registry: Registry
  /** The pages' identity steps: a session, or nobody. */
  readonly identities: PageIdentities
  /** The anonymous egress budgets. */
  readonly egress: Egress
  /** The rate limits. */
  readonly limits: ForgeLimits
  /** The README renderer. */
  readonly readme: ReadmeRenderer
}

/** The context of a page's request: the kernel's, and the caller. */
export type PageContext = BaseContext & MaybeIdentified

/** The path parameters every page about a repository has. */
export type RepositoryParams = {
  /** The namespace. */
  readonly ns: string
  /** The repository's name, which may end in `.git`. */
  readonly repo: string
}

/** The path parameters of a page whose address ends in a revision and a path. */
export type RestParams = {
  /** The namespace. */
  readonly ns: string
  /** The repository's name, which may end in `.git`. */
  readonly repo: string
  /** Everything after the route's word. */
  readonly rest: string
}

/** The path parameters of a commit's page. */
export type CommitParams = {
  /** The namespace. */
  readonly ns: string
  /** The repository's name, which may end in `.git`. */
  readonly repo: string
  /** The commit's id, whole. */
  readonly id: string
}

/** A request the budgets let through, and whom it is answered to. */
export interface Entered {
  /** Whether the caller presented no session the settings know: nobody. */
  readonly anonymous: boolean
  /** Whether a shared cache may keep the page: a page of a public repository to nobody. */
  readonly audience: PageAudience
  /** What the answer's bytes are counted against. */
  readonly subject: EgressSubject
}

/** A request about a repository its caller may read. */
export interface Visit extends Entered {
  /** The repository's record. */
  readonly record: RepositoryRecord
  /** The repository as its pages name it. */
  readonly names: RepositoryNames
  /** The repository as its Git calls name it. */
  readonly repository: PageRepository
  /** The repository's Git calls. */
  readonly git: PageGit
  /** What a revision of an address is read against. */
  readonly source: RevisionSource
}

/** A page as a handler hands it over. */
export interface BuiltPage {
  /** The page's own title, before the site's name. */
  readonly title: string
  /** The page's HTML. */
  readonly body: string
}

// note: How long a page waits for a slot of its pool.
const SLOT_WAIT_MS = 10000

/**
 * Enters a page that is about no repository, the home page and a namespace's: nobody goes through the address's and the instance's
 * budgets before anything is read.
 *
 * @param deps - What the pages are built from.
 * @param request - The page's request.
 * @param context - Its context, with the caller.
 * @returns Whom the page is answered to.
 *
 * @example The home page
 * ```typescript
 * const entered = await enterSite(deps, request, context)
 * ```
 */
export async function enterSite(deps: PageDeps, request: ServiceRequest, context: PageContext): Promise<Entered> {
  const anonymous = listedCaller(deps.runtime.settings, context.principal) === null
  const subject: EgressSubject = freeze({
    address: addressKey(context.client.address),
    client: context.client.address,
    repository: null,
    method: request.method,
    path: request.path,
  })
  if (anonymous) await deps.egress.check(subject)
  return freeze({ anonymous, audience: 'private', subject })
}

/**
 * Enters a page about a repository: a namespace the settings do not list is handed to the shield's judge, a repository that is unknown or
 * that the caller may not read is answered as an unknown path, a name that ends in `.git` is looked up without it, and nobody goes
 * through the three budgets before a Git call is made.
 *
 * @param deps - What the pages are built from.
 * @param request - The page's request.
 * @param context - Its context, with the caller.
 * @returns The repository and whom the page is answered to.
 *
 * @example In a page's handler
 * ```typescript
 * const visit = await enterRepository(deps, request, context)
 * const refs = await inPageSlot(deps, visit, context.signal, () => visit.git.refs())
 * ```
 */
export async function enterRepository(deps: PageDeps, request: ServiceRequest<RepositoryParams>, context: PageContext): Promise<Visit> {
  const { runtime, registry } = deps
  const { settings } = runtime
  const namespace = request.params.ns
  const name = request.params.repo.replace(/\.git$/, '')
  const listed = settings.namespaces.includes(namespace)
  if (!listed) judgePath(runtime.shield, request, context)
  const found = listed && isRepositoryName(namespace, name) ? await registry.find(namespace, name) : null
  const caller = listedCaller(settings, context.principal)
  if (found === null || !meets(await accessOf(settings, registry.collections, runtime.tenant, caller, found.value), 'read'))
    return deps.identities.optional.refuse(context.principal, { hide: true })
  const record = found.value
  registry.preparation.gate(record)
  const anonymous = caller === null
  const subject: EgressSubject = freeze({
    address: addressKey(context.client.address),
    client: context.client.address,
    repository: record.id,
    method: request.method,
    path: request.path,
  })
  if (anonymous) await deps.egress.check(subject)
  const directory = repositoryDirectory(runtime.layout, record.id)
  const hex = objectIdBytes(directory) * 2
  const repository = freeze({ id: record.id, directory, hex })
  const git = pageGit(runtime.git, repository)
  return freeze({
    anonymous,
    audience: anonymous && record.visibility === 'public' ? 'public' : 'private',
    subject,
    record,
    names: freeze({ base: `/${namespace}/${name}`, namespace, name }),
    repository,
    git,
    source: freeze({ git, hex, defaultBranch: record.defaultBranch }),
  })
}

/**
 * Runs a page's Git calls under one slot of the pages' pool, of which nobody may hold all but one, and gives the slot back whatever the
 * calls came to. A slot not had within 10 s is 503 `busy`.
 *
 * @param deps - What the pages are built from.
 * @param entered - Whom the page is answered to.
 * @param signal - The request's signal, which ends the wait.
 * @param work - The page's Git calls.
 * @returns What the calls answered.
 *
 * @example A page's one listing
 * ```typescript
 * const listing = await inPageSlot(deps, visit, context.signal, () => visit.git.tree(tree))
 * ```
 */
export async function inPageSlot<Value>(deps: PageDeps, entered: Entered, signal: AbortSignal, work: () => Promise<Value>): Promise<Value> {
  const release = await deps.runtime.pools.pages.acquire(entered.anonymous, SLOT_WAIT_MS, signal)
  if (release === null) throw httpError(503, 'busy', { 'Retry-After': '10' })
  try {
    return await work()
  } finally {
    release()
  }
}

/**
 * Answers a page in the instance's layout and counts its bytes against the budgets when it goes to nobody. A `HEAD` request is answered
 * with the same head and counts nothing, since no body is sent.
 *
 * @param deps - What the pages are built from.
 * @param request - What was asked, whose method says whether a body is sent.
 * @param entered - Whom the page is answered to.
 * @param page - The title and the HTML to answer with.
 * @returns The response, in the instance's layout.
 *
 * @example A page of a public repository to nobody
 * ```typescript
 * return answerPage(deps, request, visit, { title: 'acme/widgets', body })
 * ```
 */
export function answerPage(deps: PageDeps, request: ServiceRequest, entered: Entered, page: BuiltPage): ServiceResponse {
  const response = htmlResponse(200, layout(deps.runtime.settings.site, { ...page, signedIn: !entered.anonymous }), entered.audience)
  if (entered.anonymous && request.method !== 'HEAD') void deps.egress.charge(entered.subject, (response.body as Buffer).length)
  return response
}
