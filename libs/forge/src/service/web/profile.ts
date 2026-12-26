/* lint-disable workspace/lib-require-jsdoc-example */
import type { Handler, Route, ServiceRequest, Step } from '@hyperfrontend/server'
import type { Identified, IdentityStep, MaybeIdentified, Principal, Sessions } from '@hyperfrontend/server/identity'
import type { ForgeLimits } from '../limits'
import type { ProfileDeletion } from '../registry/profiles'
import type { Registry } from '../registry/registry'
import type { TokenScope } from '../registry/tokens'
import type { ForgeRuntime } from '../runtime'
import type { Frame } from './html'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { chain, guard, httpError, route } from '@hyperfrontend/server'
import { ambientOrigin } from '@hyperfrontend/server/identity'
import { actorOf } from '../audit'
import { requireLease } from '../instance'
import { isOwner, listedCaller } from '../registry/access'
import { collaborationsOf, deleteProfile, profileIdOf } from '../registry/profiles'
import { isPlainLabel } from '../text'
import { escapeHtml, htmlResponse, layout } from './html'
import { icon } from './icons'
import { preferencesOf } from './prefs'
import { touchmark } from './touchmark'

/** The identity steps of the profile page and the token forms. */
export interface PageIdentities {
  /** A session, or nobody. */
  readonly optional: IdentityStep<MaybeIdentified>
  /** A session, required. */
  readonly required: IdentityStep<Identified>
}

/** The path parameters of a token's revocation. */
interface TokenParams {
  /** The token's id. */
  readonly id: string
}

// note: The largest form body Forge reads: three short fields.
const FORM_BYTES = 4096

// note: What a person's deletion of their own profile is refused with, by how the deletion ended.
const REFUSALS: Readonly<Record<Exclude<ProfileDeletion, 'deleted'>, readonly [number, string]>> = /*#__PURE__*/ freeze({
  'not-found': [404, 'not-found'],
  owner: [409, 'profile-owner'],
  changed: [409, 'profile-changed'],
})

// note: The form that deletes a person's own profile, with what goes and what stays, folded away at the end of the page.
const DELETION_FORM = /*#__PURE__*/ [
  '<details class="more"><summary>Delete my profile</summary>',
  '<p class="note">This ends your sessions, revokes your tokens, removes your collaborations and then your profile, with your name and any email your provider gave. What stays: the audit log, which keeps your issuer and subject; the names Git wrote into commits; deliveries already sent; and backups made before, until they are deleted. Signing in again makes a new, empty profile.</p>',
  '<form class="inline" method="post" action="/-/profile/delete">',
  '<label><input type="checkbox" name="confirm" value="yes" required> Delete my profile and everything attached to it</label>',
  '<button class="btn danger" type="submit">Delete my profile</button></form></details>',
].join('')

/**
 * Writes a time as a person reads it.
 *
 * @param ms - Milliseconds since the epoch.
 * @returns The date and time in UTC, to the minute.
 */
function when(ms: number): string {
  return `${createDate(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/**
 * Reads a form body of at most 4,096 bytes.
 *
 * @param request - A form's request.
 * @returns The form's fields.
 */
async function formOf(request: ServiceRequest): Promise<URLSearchParams> {
  if (!String(request.headers['content-type']).toLowerCase().startsWith('application/x-www-form-urlencoded'))
    throw httpError(415, 'media-type')
  return createURLSearchParams((await request.body.bytes(FORM_BYTES)).toString('utf8'))
}

/**
 * Builds the profile page, the token forms, and the form by which a person who is no owner deletes their own profile.
 *
 * @param runtime - The running instance.
 * @param registry - The registry of profiles and tokens.
 * @param identities - The pages' identity steps.
 * @param limits - The rate limits.
 * @param frame - What every page of the instance has in common.
 * @param sessions - The sessions, whose revocation ends a deleted person's and whose clearing line drops their cookie.
 * @returns The routes, by name.
 */
export function profileRoutes(
  runtime: ForgeRuntime,
  registry: Registry,
  identities: PageIdentities,
  limits: ForgeLimits,
  frame: Frame,
  sessions: Pick<Sessions, 'revoke' | 'clear'>
): Readonly<Record<string, Route>> {
  const { settings, tenant } = runtime
  const page = (
    request: ServiceRequest,
    caller: Principal,
    title: string,
    body: string,
    extra: Readonly<Record<string, string>> = {}
  ): ReturnType<typeof htmlResponse> =>
    htmlResponse(
      200,
      layout(frame, {
        title,
        body,
        look: preferencesOf(request).look,
        caller: { issuer: caller.issuer, subject: caller.subject },
        here: '/-/profile',
      }),
      'private',
      { 'X-Robots-Tag': 'noindex', ...extra }
    )
  const scopesOf = (principal: Principal): readonly TokenScope[] =>
    isOwner(settings, principal) ? ['read', 'write', 'admin'] : ['read', 'write']
  const profilePage: Handler<MaybeIdentified> = async (request, { principal }) => {
    const caller = listedCaller(settings, principal)
    if (caller === null)
      return { status: 303, headers: { Location: '/-/auth/sign-in?return_to=/-/profile', 'Cache-Control': 'no-store' }, body: null }
    const id = profileIdOf(caller.issuer, caller.subject)
    const profile = await registry.collections.profiles.get(tenant, id)
    const access = isOwner(settings, caller)
      ? '<li class="row"><span class="name">Every repository of this instance</span><span class="meta"><span class="chip">Owner</span></span></li>'
      : (await collaborationsOf(registry.collections, tenant, id))
          .map(
            ({ record, access }) =>
              `<li class="row"><a class="name" href="/${escapeHtml(record.namespace)}/${escapeHtml(record.name)}">${escapeHtml(record.namespace)}/${escapeHtml(record.name)}</a><span class="meta"><span class="chip">You may ${access}</span></span></li>`
          )
          .join('')
    const tokens = (await registry.tokens.liveOf(id))
      .map(
        (token) =>
          `<tr><td>${escapeHtml(token.name)}</td><td>${escapeHtml(token.scopes.join(' '))}</td><td>${when(token.createdAt)}</td><td>${when(token.expiresAt)}</td><td><form method="post" action="/-/tokens/${token.id}/revoke"><button class="btn danger" type="submit">Revoke</button></form></td></tr>`
      )
      .join('')
    const choices = scopesOf(caller)
      .map((scope) => `<option value="${scope}">${scope}</option>`)
      .join('')
    return page(
      request,
      caller,
      'Profile',
      [
        `<div class="profile">${touchmark(caller.issuer, caller.subject)}<div><h1>${escapeHtml(profile?.value.name ?? 'Your profile')}</h1><form method="post" action="/-/auth/sign-out"><button class="btn" type="submit">${icon('out')}Sign out</button></form></div></div>`,
        `<details class="more"><summary>How this instance knows you</summary><dl class="known"><dt>Issuer</dt><dd><code>${escapeHtml(caller.issuer)}</code></dd><dt>Subject</dt><dd><code>${escapeHtml(caller.subject)}</code></dd><dt>Profile id</dt><dd><code>${id}</code></dd></dl></details>`,
        `<h2 class="label">What you may reach</h2>${access === '' ? '<p class="note">Nothing is shared with you yet.</p>' : `<ul class="rows">${access}</ul>`}`,
        `<h2 class="label">Tokens</h2>${tokens === '' ? '<p class="note">No token yet. A token is what Git asks for as a password.</p>' : `<div class="scroll"><table><tr><th>Name</th><th>Scopes</th><th>Created</th><th>Expires</th><th></th></tr>${tokens}</table></div>`}`,
        `<h2 class="label">New token</h2><form class="inline" method="post" action="/-/tokens"><label>Name <input name="name" maxlength="64" required></label><label>Scope <select name="scope">${choices}</select></label><label>Days <input name="days" type="number" min="1" max="${runtime.limits.tokenDays}" value="90" required></label><button class="btn go" type="submit">Create</button></form>`,
        isOwner(settings, caller) ? '' : DELETION_FORM,
      ].join('\n')
    )
  }
  const createToken: Handler<Identified> = async (request, { principal }) => {
    const form = await formOf(request)
    const name = form.get('name') ?? ''
    const scope = form.get('scope') ?? ''
    const daysText = String(form.get('days'))
    const days = /^[1-9][0-9]{0,3}$/.test(daysText) ? Number(daysText) : 0
    if (!isPlainLabel(name)) throw httpError(400, 'invalid-name')
    if (!(scopesOf(principal) as readonly string[]).includes(scope)) throw httpError(400, 'invalid-scope')
    if (days < 1 || days > runtime.limits.tokenDays) throw httpError(400, 'invalid-days')
    const id = profileIdOf(principal.issuer, principal.subject)
    if (!isOwner(settings, principal) && (await collaborationsOf(registry.collections, tenant, id)).length === 0)
      throw httpError(403, 'no-access')
    if ((await registry.tokens.liveOf(id)).length >= runtime.limits.tokens) throw httpError(409, 'too-many-tokens')
    const issued = await registry.tokens.issue(
      { profile: id, issuer: principal.issuer, subject: principal.subject },
      name,
      scope as TokenScope,
      days,
      actorOf(principal),
      'form'
    )
    return page(
      request,
      principal,
      'New token',
      `<div class="intro"><h1>New token</h1><p>This token is shown once. Copy it now: it cannot be shown again.</p></div><div class="clone"><code data-copy>${escapeHtml(issued.token)}</code></div><p><a href="/-/profile">Back to your profile</a></p>`,
      { 'Cache-Control': 'no-store' }
    )
  }
  const revokeToken: Handler<Identified, TokenParams> = async (request, { principal }) => {
    if (!(await registry.tokens.revoke(request.params.id, profileIdOf(principal.issuer, principal.subject), actorOf(principal), 'form')))
      throw httpError(404, 'not-found')
    return { status: 303, headers: { Location: '/-/profile', 'Cache-Control': 'no-store' }, body: null }
  }
  const deleteOwn: Handler<Identified> = async (request, context) => {
    if ((await formOf(request)).get('confirm') !== 'yes') throw httpError(400, 'confirm-missing')
    const { principal } = context
    const outcome = await deleteProfile(
      { collections: registry.collections, tenant, settings, audit: runtime.stores.audit, sessions, now: runtime.now },
      profileIdOf(principal.issuer, principal.subject),
      actorOf(principal),
      'form',
      context
    )
    if (outcome !== 'deleted') throw httpError(...REFUSALS[outcome])
    // how: the session was revoked with the rest, and the clearing line drops its cookie too
    return { status: 303, headers: { Location: '/', 'Cache-Control': 'no-store' }, cookies: sessions.clear(), body: null }
  }
  const forms = chain(
    chain(identities.required.step, ambientOrigin([runtime.values.http.FORGE_ORIGIN])),
    limits.caller as Step<Identified>,
    requireLease(runtime.lease)
  )
  return freeze({
    'web.profile': route('GET', '/-/profile', guard(chain(identities.optional.step, limits.caller), profilePage)),
    'tokens.create': route('POST', '/-/tokens', guard(chain(forms, limits.tokens), createToken)),
    'tokens.revoke': route('POST', '/-/tokens/:id/revoke', guard(forms, revokeToken)),
    'web.profile-delete': route('POST', '/-/profile/delete', guard(forms, deleteOwn)),
  })
}
