import type { ClockDeps } from '../service/clock'
import type { BaseContext, NoContext, ServiceRequest, Step } from '../service/contract'

/**
 * How a caller proved who it is: one of the tier's four words, or a custom authenticator's own word of `[a-z][a-z0-9-]{0,31}`.
 * `session`: a credential a browser attaches by itself, the tier's cookie session first of all. It is the one kind the tier gives a meaning.
 * `bearer`: a signed token checked against a public key. `key`: a key shared with one service. `token`: a token looked up in a service's own registry.
 */
export type CredentialKind = 'session' | 'bearer' | 'key' | 'token' | (string & {})

/** The proof a caller presented, without the secret in it. */
export interface Credential {
  /** How the caller proved who it is. */
  readonly kind: CredentialKind
  /** The session's id, the token's id, the key's name, the registry record's id. Stable, loggable, never the secret. */
  readonly id: string
  /** `null` narrows nothing and is always written out. A list narrows what this credential may do, whatever the caller's roles allow. */
  readonly scopes: readonly string[] | null
  /** The id of the key a gateway signed with when it forwarded this credential; `null` when this service checked the credential itself. Always written out. */
  readonly via: string | null
}

/** Who is calling, as verified. Deeply frozen. Built only by an authenticator and checked by the identity step before a handler sees it. */
export interface Principal {
  /** Who vouched for the caller: an OIDC issuer's URL, or `urn:service-keys:<realm>` for a service key. */
  readonly issuer: string
  /** The caller's stable id at that issuer. The pair (issuer, subject) is the identity. */
  readonly subject: string
  /** The tenant the caller acts in. */
  readonly tenant: string
  /** Names the service's own checks read. They mean nothing to the tier. */
  readonly roles: readonly string[]
  /** How the caller proved it. */
  readonly credential: Credential
}

/** The principal without its roles: what an audit record is given. Deeply frozen, JSON values only. */
export interface Actor {
  /** Who vouched for the caller. */
  readonly issuer: string
  /** The caller's stable id at that issuer. */
  readonly subject: string
  /** The tenant the caller acts in. */
  readonly tenant: string
  /** How the caller proved it: the principal's own frozen credential. */
  readonly credential: Credential
}

/** What `requireIdentity` adds to the context of everything inside it. */
export interface Identified {
  /** The caller, checked and frozen. */
  readonly principal: Principal
}

/** What `optionalIdentity` adds to the context of everything inside it. */
export interface MaybeIdentified {
  /** The caller, or `null` when the request carried no credential. */
  readonly principal: Principal | null
}

/** What the tier needs of a request's context. A `BaseContext` is one; code outside a request passes an object with these three members. */
export type IdentityContext = Pick<BaseContext, 'signal' | 'annotate' | 'report'>

/** What a write to an identity store is told. */
export interface StoreWrite {
  /** How long the entry lives, in milliseconds, 1 to 2,592,060,000. An expired entry reads as absent whether or not a sweep has removed it. */
  readonly ttlMs: number
}

/** The state the tier keeps outside a cookie: text under a key, with a lifetime. The store entry's `tenantTextStore` returns one. */
export interface IdentityStore {
  /** The value under the key, or `null` when the key is absent or expired. */
  get(key: string): Promise<string | null>
  /** Writes the value, replacing any other, with the lifetime given. */
  set(key: string, value: string, options: StoreWrite): Promise<void>
  /** Writes `next` only when the current value is `expected`; `null` on either side means absent. Resolves `true` when it wrote. Atomic across every process that shares the store. */
  compareAndSet(key: string, expected: string | null, next: string | null, options: StoreWrite): Promise<boolean>
}

/** What an authenticator answers when it knows who is calling. */
export interface IdentifiedReading {
  /** Marks the reading. */
  readonly outcome: 'identified'
  /** The caller. The step checks and freezes it. */
  readonly principal: Principal
  /** Complete `Set-Cookie` lines the response must carry, for example a rotated session. */
  readonly cookies?: readonly string[]
}

/** What an authenticator answers when the credential it read must be turned away. */
export interface RefusedReading {
  /** Marks the reading. */
  readonly outcome: 'refused'
  /** 401: the credential is wrong, and the step's challenge is sent. 403: the credential must not be used this way, and no challenge is sent. */
  readonly status: 401 | 403
  /** A failure code. It reaches the log, never the client. */
  readonly code: string
  /** Complete `Set-Cookie` lines the refusal must carry, for example one that clears a revoked session. */
  readonly cookies?: readonly string[]
}

/** What an ambient authenticator answers when what it read is to be treated as no credential at all. */
export interface AbsentReading {
  /** Marks the reading. */
  readonly outcome: 'absent'
  /** Complete `Set-Cookie` lines the response must carry, for example one that clears a cookie that could not be opened. */
  readonly cookies?: readonly string[]
}

/** What an authenticator makes of a request it claimed. */
export type Reading = IdentifiedReading | RefusedReading | AbsentReading

/**
 * Reads one kind of credential off a request. It says which it is before it judges.
 * `claims` is a test of the request's shape alone (a header's name and scheme, a cookie's name): synchronous, no secret, no I/O.
 * `read` is called only when `claims` returned `true`.
 * An explicit authenticator answers `identified` or `refused`. Only an ambient one may answer `absent`.
 * A failure to reach what it checks against is thrown as an `HttpError` 503 and never answered as `refused`.
 */
export interface Authenticator {
  /** What the request's event shows under `auth` when this authenticator identified the caller: `[a-z][a-z0-9-]{0,31}`. Unique within a step. */
  readonly name: string
  /** `true` when a browser attaches the credential by itself (a cookie). Explicit authenticators are asked first. A principal from an ambient authenticator must be of kind `session`. */
  readonly ambient: boolean
  /** `true` when the credential arrives in the `Authorization` header. A request whose `Authorization` header no such authenticator claimed is refused. */
  readonly authorization: boolean
  /** Tells, from the request's shape alone, whether it carries this kind of credential. */
  claims(request: ServiceRequest): boolean
  /** Judges the credential of a request this authenticator claimed. */
  read(request: ServiceRequest, context: BaseContext): Reading | Promise<Reading>
}

/** What both identity steps are told. */
export interface IdentityOptions {
  /** The `WWW-Authenticate` value of a 401, or `null` for none. Always written out. */
  readonly challenge: string | null
  /** `Authorization` schemes, compared without case, that are treated as absent when no authenticator claims them. None when omitted. */
  readonly ignoreSchemes?: readonly string[]
}

/** How a handler is told to turn a caller away. */
export interface RefuseOptions {
  /** Whether the caller must not learn that the thing exists. */
  readonly hide: boolean
}

/**
 * Throws the refusal that belongs to its identity step. It never returns. Write it in return position: `return step.refuse(principal, how)`.
 * The compiler ends a path at such a call only when the step was declared with its type, so without the `return` the caller is still possibly `null` on the next line.
 * Nobody, behind a step with a challenge, is answered 401 with `WWW-Authenticate`, whatever `hide` says. Nobody, behind a step without one, is answered 404 when `hide` is `true`,
 * the same answer as for an unknown path, and 401 without `WWW-Authenticate` when it is `false`. A principal is answered 404 when `hide` is `true` and 403 when it is `false`, whatever the challenge.
 */
export type Refuse = (principal: Principal | null, how: RefuseOptions) => never

/** An identity step and the refusal that belongs to it. */
export interface IdentityStep<Adds extends object> {
  /** The step, which adds the caller to the context of everything inside it. */
  readonly step: Step<NoContext, Adds>
  /** Throws the refusal a handler behind this step answers with. */
  readonly refuse: Refuse
}

/** A signature algorithm the tier verifies. */
export type TokenAlgorithm = 'RS256' | 'ES256'

/** How a document fetched from a provider (a key set, the discovery document) is cached. */
export interface RemoteDocumentOptions {
  /** The least time between the starts of two fetches of one document, 30000 when omitted. */
  readonly cooldownMs?: number
  /** The age at which a document is fetched again, 600000 when omitted. */
  readonly refreshMs?: number
  /** How long a document that cannot be fetched again is still used, 86400000 when omitted. */
  readonly maxStaleMs?: number
  /** The time allowed to one fetch, 5000 when omitted. */
  readonly timeoutMs?: number
  /** The largest document read, in bytes, 262144 when omitted. */
  readonly maxBytes?: number
}

/** A token that passed every check, with who it stands for. */
export interface VerifiedToken {
  /** Marks the verdict. */
  readonly ok: true
  /** The caller the token's claims were mapped to. */
  readonly principal: Principal
}

/** A token that failed a check. */
export interface RefusedToken {
  /** Marks the verdict. */
  readonly ok: false
  /** The failure code of the first check that failed. */
  readonly code: string
}

/** What a verifier says about one token. */
export type TokenVerdict = VerifiedToken | RefusedToken

/** Something that verifies signed tokens. `createTokenVerifier` makes one; a service with more issuers than one verifier holds writes its own. */
export interface TokenVerifier {
  /** Verifies one compact JWS and maps its claims. Resolves with a verdict; rejects with an `HttpError` 503 when a key set cannot be reached. */
  verify(token: string, context: IdentityContext): Promise<TokenVerdict>
}

/** The `SameSite` attribute of a session cookie. */
export type SameSite = 'strict' | 'lax'

/** One signed-in caller, as a cookie holds it. */
export interface Session {
  /** 22 base64url characters, random, stable across rotation. */
  readonly id: string
  /** Who vouched for the caller. */
  readonly issuer: string
  /** The caller's stable id at that issuer. */
  readonly subject: string
  /** The tenant the caller acts in. */
  readonly tenant: string
  /** As of the last rotation. */
  readonly roles: readonly string[]
  /** Unix milliseconds of sign-in; kept across rotation; the absolute lifetime counts from it. */
  readonly createdAt: number
  /** Unix milliseconds of the last issue or rotation. */
  readonly rotatedAt: number
  /** Unix milliseconds at which this cookie stops being accepted: the earlier of `rotatedAt + idleMs` and `createdAt + absoluteMs`. */
  readonly expiresAt: number
  /** The caller's revocation marker when the session was issued; empty without a store or before any revocation. Opaque. */
  readonly epoch: string
}

/** Who a new session is made for. */
export interface SessionSubject {
  /** Who vouched for the caller. */
  readonly issuer: string
  /** The caller's stable id at that issuer. */
  readonly subject: string
  /** The tenant the caller acts in. */
  readonly tenant: string
  /** Names the service's own checks read. */
  readonly roles: readonly string[]
}

/** A session that was just sealed, with the lines that carry it. */
export interface IssuedSession {
  /** What the cookie holds. */
  readonly session: Session
  /** Complete `Set-Cookie` lines; one today. */
  readonly cookies: readonly string[]
}

/** The request carried no session cookie. */
export interface NoSession {
  /** Marks the reading. */
  readonly state: 'none'
}

/** The request carried a session cookie that cannot be accepted. */
export interface InvalidSession {
  /** Marks the reading. */
  readonly state: 'invalid'
  /** Why the cookie is not accepted. */
  readonly reason: 'duplicate' | 'malformed' | 'unknown-key' | 'unopenable' | 'expired'
  /** The line that clears the cookie. Empty for `unknown-key`, which is never cleared. */
  readonly cookies: readonly string[]
}

/** The request carried a session that was revoked. */
export interface RevokedSession {
  /** Marks the reading. */
  readonly state: 'revoked'
  /** The line that clears the cookie. */
  readonly cookies: readonly string[]
}

/** The request carried a session that is accepted. */
export interface ValidSession {
  /** Marks the reading. */
  readonly state: 'valid'
  /** What the cookie holds. */
  readonly session: Session
  /** Whether the cookie should be rotated now: it is older than `rotateAfterMs`, or it was sealed under a key that is no longer the first. */
  readonly due: boolean
}

/** What a request's session cookie amounts to. */
export type SessionReading = NoSession | InvalidSession | RevokedSession | ValidSession

/** Names one session to revoke. */
export interface SessionById {
  /** The session's id: 22 base64url characters. */
  readonly id: string
}

/** Names every session of one caller, in every tenant, to revoke. */
export interface SessionsOfCaller {
  /** Who vouched for the caller. */
  readonly issuer: string
  /** The caller's stable id at that issuer. */
  readonly subject: string
}

/** Sealed cookie sessions. `createSessions` makes one; `sessionCookie` and `sessionRoutes` accept any object of this shape. */
export interface Sessions {
  /** The cookie's full name, prefix included. */
  readonly cookieName: string
  /** The cookie's `SameSite`. */
  readonly sameSite: SameSite
  /** Whether a store was given. */
  readonly revocable: boolean
  /** Reads the session off a request. Rejects with 503 when the store cannot be reached. */
  read(request: ServiceRequest, context: IdentityContext): Promise<SessionReading>
  /** Makes a new session with a new id. Rejects with 500 `session-too-large`, 500 `principal-invalid` or 503. */
  issue(who: SessionSubject, context: IdentityContext): Promise<IssuedSession>
  /** Re-seals a session under the first key with new roles and a new idle expiry. Rejects with 401 `session-expired` past the absolute lifetime, and as `issue` does. */
  rotate(session: Session, roles: readonly string[], context: IdentityContext): Promise<IssuedSession>
  /** The line that clears the cookie. */
  clear(): readonly string[]
  /** One session by its id, or every session of a caller issued so far. Rejects with a `TypeError` without a store or for a target that is neither shape, with 503 when the store cannot be reached. */
  revoke(target: SessionById | SessionsOfCaller, context: IdentityContext): Promise<void>
}

/** Keys by id, the first being current. Prints as `[secret]` through `String`, a template, JSON and inspection. */
export interface KeyRing {
  /** The ids, current first. */
  readonly ids: readonly string[]
  /**
   * A copy of the secret bytes under an id, or `undefined`. The tier's own way in; treat it as `Secret.reveal()`.
   * Under every id the ring lists it must give 32 to 64 bytes, and under no two ids the same bytes: every constructor that takes a ring refuses one that does not.
   */
  reveal(id: string): Uint8Array | undefined
}

/** What a sign-in is started with. */
export interface BeginOptions {
  /** Where to send the browser after sign-in: a path on this origin. `/` when omitted or not valid. */
  readonly returnTo?: string
}

/** A sign-in that was started. */
export interface BegunSignIn {
  /** The provider's authorization address, to redirect the browser to. */
  readonly url: string
  /** The line that sets the flow cookie. */
  readonly cookies: readonly string[]
}

/** A sign-in the provider confirmed. */
export interface CompletedSignIn {
  /** The verified claims of the id token, deeply frozen. */
  readonly claims: Readonly<Record<string, unknown>>
  /** The path sealed in the flow. */
  readonly returnTo: string
  /** The line that clears the flow cookie. */
  readonly cookies: readonly string[]
}

/** One configured OIDC provider as a relying party sees it. The redirect address, the scopes and the challenge method (S256) are fixed when it is built. */
export interface IdentityProvider {
  /** The provider's issuer, exactly as its tokens spell it. */
  readonly issuer: string
  /** Starts a sign-in: makes the state, the nonce and the PKCE verifier, and seals them. Rejects with 503 when the provider's metadata cannot be had. */
  begin(options: BeginOptions, context: IdentityContext): Promise<BegunSignIn>
  /** Finishes a sign-in from the provider's answer, annotating what the provider said. Rejects with an `HttpError` that names the check that failed. */
  complete(request: ServiceRequest, context: IdentityContext): Promise<CompletedSignIn>
}

/** One HTTP call the tier makes to a provider. */
export interface HttpCall {
  /** An `https` URL, or `http` on a loopback host. */
  readonly url: string
  /** The request method. */
  readonly method: 'GET' | 'POST'
  /** The request headers, by exact name. */
  readonly headers: Readonly<Record<string, string>>
  /** The request body, or `null` for none. */
  readonly body: string | null
  /** The answer's body is refused past this many bytes. */
  readonly maxBytes: number
  /** The whole call is cut after this many milliseconds. */
  readonly timeoutMs: number
  /** Cuts the call when it aborts; `null` for a call that belongs to no request. */
  readonly signal: AbortSignal | null
}

/** What a provider answered. It has no headers: nothing in the tier reads one. */
export interface HttpAnswer {
  /** The response status. */
  readonly status: number
  /** The whole response body. */
  readonly body: Uint8Array
}

/** One HTTP call. It never follows a redirect: a 3xx is an answer like any other. It rejects when the call cannot be completed. */
export type HttpFetch = (call: HttpCall) => Promise<HttpAnswer>

/** The injectable boundary of everything in the tier that keeps time, reaches a provider or draws random bytes. */
export interface IdentityDeps extends ClockDeps {
  /** How the tier reaches a provider. Not the global `fetch`: a function of the `HttpFetch` shape. */
  readonly http?: HttpFetch
  /** Where random bytes come from. */
  readonly randomBytes?: (length: number) => Uint8Array
}
