/**
 * Exclusion of hostile clients: address ranges, reason codes and their policy, scanner signatures, the steps that refuse, catch and report, and a shield kept locally or by a central service.
 *
 * @module @hyperfrontend/server/shield
 */
export type { AddressRange } from './address'
export type { ShieldAnswer, ShieldCall, ShieldConnectionDeps, ShieldConnectionOptions } from './connect'
export type { Exclusion, ExclusionCause, ExclusionIndex, ExclusionSnapshot, OffenceEvidence } from './exclusions'
export type { OpenShieldOptions } from './open'
export type { ExclusionReason, ReasonCatalog, ReasonCertainty, ReasonKind, RepeatThreshold, StandingExclusion } from './reasons'
export type { LocalExclusionOptions, LocalExclusions, LocalShieldDeps, LocalShieldOptions, OffenceReport, Shield } from './shield'
export type { ScannerSignature } from './signatures'
export type { TripwireOptions } from './steps'
export type { ShieldVariables } from './variables'
export { addressKey, isPublicAddress, parseRange, rangeCovers, rangeHolds, subjectRange } from './address'
export { connectShield } from './connect'
export { compileExclusions, describeExclusion, keepableText, readSnapshot } from './exclusions'
export { openShield } from './open'
export { defineReasons, exclusionUntil, KNOWN_REASONS, LONGEST_WINDOW_MS } from './reasons'
export { createLocalExclusions, localShield } from './shield'
export { findSignature, KNOWN_SIGNATURES } from './signatures'
export { excludedClients, reportRefusals, tripwire } from './steps'
export { shieldVariables } from './variables'
