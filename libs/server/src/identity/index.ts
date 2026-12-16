/**
 * The identity tier of a service: who is calling, verified from a signed token, a session cookie, a service key, a registry token or a gateway's signature, and the steps that restrict a route by it.
 *
 * @module @hyperfrontend/server/identity
 */
export type { ForwardedPrincipalOptions } from './forwarded-principal'
export type { ClaimGrant, ClaimPin, PinnedClaimMapper, PinnedClaimMapperOptions } from './pinned-claims'
export type { ForwardedRequest, PrincipalForwarder, PrincipalForwarderOptions } from './principal-forwarder'
export type { IdentityProviderOptions } from './provider'
export type { RegistryOwner, RegistryRecord, RegistryTokenOptions, TokenRegistry } from './registry-token'
export type { ServiceKeyEntry, ServiceKeyOptions } from './service-key'
export type { AdmittedCaller, Admit } from './session-callback'
export type { RolesRefresh, SessionCookieOptions } from './session-cookie'
export type { SessionsOptions } from './session-options'
export type { SessionRoutePaths, SessionRoutes, SessionRoutesOptions } from './session-routes'
export type { ClaimMapper, MappedClaims, TokenIssuer, TokenType, TokenVerifierOptions } from './token-verifier'
export type {
  AbsentReading,
  Actor,
  Authenticator,
  BeginOptions,
  BegunSignIn,
  CompletedSignIn,
  Credential,
  CredentialKind,
  HttpAnswer,
  HttpCall,
  HttpFetch,
  Identified,
  IdentifiedReading,
  IdentityContext,
  IdentityDeps,
  IdentityOptions,
  IdentityProvider,
  IdentityStep,
  IdentityStore,
  InvalidSession,
  IssuedSession,
  KeyRing,
  MaybeIdentified,
  NoSession,
  Principal,
  Reading,
  Refuse,
  RefuseOptions,
  RefusedReading,
  RefusedToken,
  RemoteDocumentOptions,
  RevokedSession,
  SameSite,
  Session,
  SessionById,
  SessionReading,
  SessionSubject,
  Sessions,
  SessionsOfCaller,
  StoreWrite,
  TokenAlgorithm,
  TokenVerdict,
  TokenVerifier,
  ValidSession,
  VerifiedToken,
} from './types'
export { bearerToken } from './bearer-token'
export { ambientOrigin, requireRole, requireScope } from './caller-checks'
export { FORWARDED_PRINCIPAL_HEADER } from './forwarded-format'
export { forwardedPrincipal } from './forwarded-principal'
export { optionalIdentity, requireIdentity } from './identity-step'
export { asIssuer } from './issuer'
export { asKeyRing } from './key-ring'
export { claimText, pinnedClaimMapper } from './pinned-claims'
export { actor, credentialKey, identityKey } from './principal'
export { createPrincipalForwarder } from './principal-forwarder'
export { createIdentityProvider } from './provider'
export { registryToken } from './registry-token'
export { serviceKey } from './service-key'
export { sessionCookie } from './session-cookie'
export { sessionRoutes } from './session-routes'
export { createSessions } from './sessions'
export { createTokenVerifier } from './token-verifier'
