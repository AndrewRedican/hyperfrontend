/* lint-disable workspace/lib-require-jsdoc-example */
import type { EnvironmentValues, Reader, Secret, Variable } from '@hyperfrontend/server/environment'
import type { KeyRing } from '@hyperfrontend/server/identity'
import type { ShieldVariables } from '@hyperfrontend/server/shield'
import type { ForgeSettings } from './settings'
import { isAbsolute } from 'node:path'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze, fromEntries, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { asDuration, asOrigin, asPort, asSecret, asText, asUrl, optional, required } from '@hyperfrontend/server/environment'
import { asKeyRing } from '@hyperfrontend/server/identity'
import { shieldVariables } from '@hyperfrontend/server/shield'

/** A secret Forge holds but needs only while some other value says so: read as text of 16 characters or more, its value behind `reveal`. */
export interface HeldSecret {
  /** The secret itself. */
  reveal(): string
}

// note: A whole number as a variable writes it: digits alone, no sign, no padding; fifteen digits keep it a safe integer.
const DIGITS = /^(?:0|[1-9][0-9]{0,14})$/

// note: The bounds of an egress budget in bytes: one mebibyte to one tebibyte.
const LEAST_BUDGET = 1048576
const MOST_BUDGET = 1099511627776

/**
 * Reads a count: a decimal integer within a range.
 *
 * @param least - The smallest count accepted.
 * @param most - The largest count accepted.
 * @returns The reader.
 */
export function asCount(least: number, most: number): Reader<number> {
  return freeze({
    expected: `a whole number between ${least} and ${most}`,
    secret: false,
    read: (raw: string): number | undefined => {
      const count = DIGITS.test(raw) ? Number(raw) : -1
      return count >= least && count <= most ? count : undefined
    },
  })
}

/**
 * Reads an egress budget: a count of bytes, or `off`.
 *
 * @returns The reader, which answers `null` for `off`.
 */
export function asBudget(): Reader<number | null> {
  const count = asCount(LEAST_BUDGET, MOST_BUDGET)
  return freeze({
    expected: `${count.expected}, or "off"`,
    secret: false,
    read: (raw: string): number | null | undefined => (raw === 'off' ? null : count.read(raw)),
  })
}

/**
 * Reads one of two words.
 *
 * @param words - The words accepted.
 * @returns The reader.
 */
function asWord<Word extends string>(words: readonly Word[]): Reader<Word> {
  return freeze({
    expected: words.map((word) => `"${word}"`).join(' or '),
    secret: false,
    read: (raw: string): Word | undefined => words.find((word) => word === raw),
  })
}

/**
 * Reads an absolute path.
 *
 * @returns The reader.
 */
export function asAbsolutePath(): Reader<string> {
  return freeze({
    expected: 'an absolute path',
    secret: false,
    read: (raw: string): string | undefined => (isAbsolute(raw) ? raw : undefined),
  })
}

/**
 * Reads a secret Forge holds but needs only while some other value says so, as the kernel reads a shield's key: not declared a secret, so
 * that it may be optional, while its value stays behind `reveal` and a problem names the variable alone.
 *
 * @param minLength - The fewest characters it takes: 16 when omitted, and 8 for an S3 secret key, since some S3-compatible stores issue keys that short.
 * @returns The reader, of any text of that length or more.
 */
export function asHeldSecret(minLength = 16): Reader<HeldSecret> {
  return freeze({
    expected: `a secret of ${minLength} characters or more`,
    secret: false,
    read: (raw: string): HeldSecret | undefined => (raw.length >= minLength ? freeze({ reveal: () => raw }) : undefined),
  })
}

/** Where an instance listens, its origin and the proxies it believes. */
export type HttpVariables = {
  /** The port it listens on; 0 lets the operating system choose. */
  readonly PORT: Variable<number>
  /** The interface it listens on, or `null` for every one. */
  readonly HOST: Variable<string | null>
  /** The instance's own origin. */
  readonly FORGE_ORIGIN: Variable<string>
  /** How many forwarded entries of a request are believed. */
  readonly FORGE_TRUSTED_PROXY_HOPS: Variable<number>
}

/** Where an instance's data is. */
export type DataVariables = {
  /** The data directory, an absolute path. */
  readonly FORGE_DATA_DIR: Variable<string>
}

/** The sessions of people who signed in. */
export type SessionVariables = {
  /** The keys sessions are sealed under. */
  readonly FORGE_SESSION_KEYS: Variable<KeyRing>
  /** How long a session lasts without a request. */
  readonly FORGE_SESSION_IDLE: Variable<number>
  /** How long a session lasts at most. */
  readonly FORGE_SESSION_LIFETIME: Variable<number>
  /** Sign-ins one address may begin in an hour. */
  readonly FORGE_SIGN_INS_PER_HOUR: Variable<number>
}

/** Git, its children and its outbound route. */
export type GitVariables = {
  /** The Git command. */
  readonly FORGE_GIT: Variable<string>
  /** The slots of the transport's pool. */
  readonly FORGE_GIT_CHILDREN: Variable<number>
  /** The slots of the pages' pool. */
  readonly FORGE_BROWSE_CHILDREN: Variable<number>
  /** The proxy of a mirror's Git calls, or `null`. */
  readonly FORGE_GIT_PROXY: Variable<string | null>
  /** Certificate authorities a mirror's Git calls trust, or `null`. */
  readonly FORGE_GIT_CA_FILE: Variable<string | null>
}

/** Rates, budgets and size bounds. */
export type LimitVariables = {
  /** Requests one address may make a minute. */
  readonly FORGE_REQUESTS_PER_MINUTE: Variable<number>
  /** Requests one token or session may make a minute. */
  readonly FORGE_CALLER_REQUESTS_PER_MINUTE: Variable<number>
  /** Anonymous bytes one address may receive a day, or `null` for no budget. */
  readonly FORGE_ANONYMOUS_BYTES_PER_DAY: Variable<number | null>
  /** Anonymous bytes about one repository an hour, or `null` for no budget. */
  readonly FORGE_REPOSITORY_ANONYMOUS_BYTES_PER_HOUR: Variable<number | null>
  /** Anonymous bytes of the instance an hour, or `null` for no budget. */
  readonly FORGE_ANONYMOUS_BYTES_PER_HOUR: Variable<number | null>
  /** The free space a write needs on the volume. */
  readonly FORGE_MIN_FREE_BYTES: Variable<number>
  /** The largest object a push may bring, and `raw` serve. */
  readonly FORGE_MAX_OBJECT_BYTES: Variable<number>
}

/** Time bounds and intervals. */
export type TimeVariables = {
  /** The longest a transfer runs. */
  readonly FORGE_TRANSFER_CEILING: Variable<number>
  /** The longest a push's request takes. */
  readonly FORGE_PUSH_TIMEOUT: Variable<number>
  /** The longest a background Git call runs. */
  readonly FORGE_BACKGROUND_TIMEOUT: Variable<number>
  /** The longest one repository's bundle takes. */
  readonly FORGE_BUNDLE_TIMEOUT: Variable<number>
  /** How often pull mirrors fetch. */
  readonly FORGE_MIRROR_PULL_EVERY: Variable<number>
  /** The first wait before a webhook is sent again. */
  readonly FORGE_HOOK_RETRY_BASE: Variable<number>
  /** How often a backup runs. */
  readonly FORGE_BACKUP_EVERY: Variable<number>
}

/** Where backups go. */
export type BackupVariables = {
  /** A backup directory, or `null`. */
  readonly FORGE_BACKUP_DIR: Variable<string | null>
  /** An S3-compatible endpoint, or `null`. */
  readonly FORGE_BACKUP_S3_ENDPOINT: Variable<string | null>
  /** Its region, or `null`. */
  readonly FORGE_BACKUP_S3_REGION: Variable<string | null>
  /** Its bucket, or `null`. */
  readonly FORGE_BACKUP_S3_BUCKET: Variable<string | null>
  /** The prefix of every key, or `null`. */
  readonly FORGE_BACKUP_S3_PREFIX: Variable<string | null>
  /** The access key's id, or `null`. */
  readonly FORGE_BACKUP_S3_ACCESS_KEY_ID: Variable<string | null>
  /** The secret access key, or `null`. */
  readonly FORGE_BACKUP_S3_SECRET_ACCESS_KEY: Variable<HeldSecret | null>
  /** Whether a put is sent conditional, or `null` for the default. */
  readonly FORGE_BACKUP_S3_CONDITIONAL_PUT: Variable<'on' | 'off' | null>
  /** Path-style or virtual-hosted requests, or `null` for the default. */
  readonly FORGE_BACKUP_S3_ADDRESSING: Variable<'path' | 'virtual' | null>
}

/** Whether outbound work runs. */
export type OutboundVariables = {
  /** `on`, or `off` for a drill or a restore. */
  readonly FORGE_OUTBOUND: Variable<'on' | 'off'>
}

/** The environment of a Forge instance, by group. */
export type ForgeEnvironment = {
  /** Where it listens, its origin and the proxies it believes. */
  readonly http: HttpVariables
  /** Where its data is. */
  readonly data: DataVariables
  /** The sessions of people who signed in. */
  readonly session: SessionVariables
  /** Each provider's client secret, under the variable the settings name. */
  readonly providers: Readonly<Record<string, Variable<Secret>>>
  /** Git, its children and its outbound route. */
  readonly git: GitVariables
  /** Rates and budgets. */
  readonly limits: LimitVariables
  /** Time bounds and intervals. */
  readonly time: TimeVariables
  /** Where backups go. */
  readonly backup: BackupVariables
  /** Whether outbound work runs. */
  readonly outbound: OutboundVariables
  /** Each credential's and hook secret's variable, and each previous one. */
  readonly held: Readonly<Record<string, Variable<HeldSecret | null>>>
  /** The central shield's origin and key, declared only when the consumer brings no shield of its own. */
  readonly shield?: ShieldVariables
}

/** The values of a Forge instance's environment. */
export type ForgeValues = EnvironmentValues<ForgeEnvironment>

/**
 * Lists the variables of the held secrets the settings name: each credential's and hook secret's, and each previous one.
 *
 * @param settings - The instance's settings.
 * @returns The variables' names.
 */
export function heldVariables(settings: ForgeSettings): readonly string[] {
  return [
    ...settings.credentials.map((credential) => credential.variable),
    ...settings.hookSecrets.flatMap((secret) => (secret.previous === undefined ? [secret.variable] : [secret.variable, secret.previous])),
  ]
}

/**
 * Builds the environment of an instance: Forge's fixed variables, each provider's secret, each held secret, and the kernel's two shield
 * variables unless the consumer brings a shield.
 *
 * @param settings - The instance's settings, which name the providers' and the held variables.
 * @param withShield - Whether the kernel's shield variables are read.
 * @returns The shape, for `defineEnvironment`.
 */
export function environmentShape(settings: ForgeSettings, withShield: boolean): ForgeEnvironment {
  const nothing = <Value>(reader: Reader<Value>): Variable<Value | null> => optional<Value | null>(reader, null)
  return {
    http: {
      // why: port 0 lets the operating system choose, which the specs use
      PORT: required(asPort({ allowZero: true })),
      HOST: nothing(asText()),
      FORGE_ORIGIN: required(asOrigin()),
      FORGE_TRUSTED_PROXY_HOPS: optional(asCount(0, 8), 0),
    },
    data: { FORGE_DATA_DIR: required(asAbsolutePath()) },
    session: {
      FORGE_SESSION_KEYS: required(asKeyRing()),
      FORGE_SESSION_IDLE: optional(asDuration({ minMs: 600000, maxMs: 2592000000 }), 3600000),
      FORGE_SESSION_LIFETIME: optional(asDuration({ minMs: 600000, maxMs: 2592000000 }), 43200000),
      FORGE_SIGN_INS_PER_HOUR: optional(asCount(10, 100000), 120),
    },
    providers: fromEntries(
      settings.signIn.flatMap((provider) =>
        provider.variable === undefined ? [] : [[provider.variable, required(asSecret({ minLength: 8 }))]]
      )
    ),
    git: {
      FORGE_GIT: optional(asText(), 'git'),
      FORGE_GIT_CHILDREN: optional(asCount(2, 64), 4),
      FORGE_BROWSE_CHILDREN: optional(asCount(2, 64), 4),
      FORGE_GIT_PROXY: nothing(asOrigin({ allowHttp: true })),
      FORGE_GIT_CA_FILE: nothing(asAbsolutePath()),
    },
    limits: {
      FORGE_REQUESTS_PER_MINUTE: optional(asCount(10, 100000), 240),
      FORGE_CALLER_REQUESTS_PER_MINUTE: optional(asCount(10, 100000), 1200),
      FORGE_ANONYMOUS_BYTES_PER_DAY: optional(asBudget(), 1073741824),
      FORGE_REPOSITORY_ANONYMOUS_BYTES_PER_HOUR: optional(asBudget(), 1073741824),
      FORGE_ANONYMOUS_BYTES_PER_HOUR: optional(asBudget(), 4294967296),
      FORGE_MIN_FREE_BYTES: optional(asCount(0, MOST_BUDGET), 2147483648),
      FORGE_MAX_OBJECT_BYTES: optional(asCount(1048576, 268435456), 52428800),
    },
    time: {
      FORGE_TRANSFER_CEILING: optional(asDuration({ minMs: 60000, maxMs: 86400000 }), 3600000),
      FORGE_PUSH_TIMEOUT: optional(asDuration({ minMs: 60000, maxMs: 14400000 }), 900000),
      FORGE_BACKGROUND_TIMEOUT: optional(asDuration({ minMs: 60000, maxMs: 14400000 }), 600000),
      FORGE_BUNDLE_TIMEOUT: optional(asDuration({ minMs: 60000, maxMs: 86400000 }), 1800000),
      FORGE_MIRROR_PULL_EVERY: optional(asDuration({ minMs: 10000, maxMs: 86400000 }), 60000),
      FORGE_HOOK_RETRY_BASE: optional(asDuration({ minMs: 1000, maxMs: 3600000 }), 30000),
      FORGE_BACKUP_EVERY: optional(asDuration({ minMs: 3600000, maxMs: 604800000 }), 86400000),
    },
    backup: {
      FORGE_BACKUP_DIR: nothing(asAbsolutePath()),
      FORGE_BACKUP_S3_ENDPOINT: nothing(asUrl()),
      FORGE_BACKUP_S3_REGION: nothing(asText()),
      FORGE_BACKUP_S3_BUCKET: nothing(asText()),
      FORGE_BACKUP_S3_PREFIX: nothing(asText()),
      FORGE_BACKUP_S3_ACCESS_KEY_ID: nothing(asText()),
      FORGE_BACKUP_S3_SECRET_ACCESS_KEY: nothing(asHeldSecret(8)),
      FORGE_BACKUP_S3_CONDITIONAL_PUT: nothing(asWord(['on', 'off'])),
      FORGE_BACKUP_S3_ADDRESSING: nothing(asWord(['path', 'virtual'])),
    },
    outbound: { FORGE_OUTBOUND: optional(asWord(['on', 'off']), 'on') },
    held: fromEntries(heldVariables(settings).map((variable) => [variable, nothing(asHeldSecret())])),
    ...(withShield ? { shield: shieldVariables() } : {}),
  }
}

/**
 * Checks what the environment's shape cannot: the push timeout within the transfer ceiling, the idle session within its lifetime, each
 * credential's and hook secret's variable present while outbound work is on, the S3 group all or none, and one backup target at most. A
 * hook secret's previous variable is never required: it is sent while it is set, so a rotation ends by unsetting it. One TypeError names
 * every variable at fault and never a value.
 *
 * @param environment - The values the environment loaded to.
 * @param settings - The instance's settings, which name the held secrets.
 */
export function checkEnvironment(environment: ForgeValues, settings: ForgeSettings): void {
  const { time, session, backup, held, outbound } = environment
  const s3 = [
    backup.FORGE_BACKUP_S3_ENDPOINT,
    backup.FORGE_BACKUP_S3_REGION,
    backup.FORGE_BACKUP_S3_BUCKET,
    backup.FORGE_BACKUP_S3_ACCESS_KEY_ID,
    backup.FORGE_BACKUP_S3_SECRET_ACCESS_KEY,
  ]
  const anyS3 = values(backup).some((value, index) => index > 0 && value !== null)
  const problems = [
    ...(time.FORGE_PUSH_TIMEOUT > time.FORGE_TRANSFER_CEILING ? ['FORGE_PUSH_TIMEOUT must be at most FORGE_TRANSFER_CEILING.'] : []),
    ...(session.FORGE_SESSION_IDLE > session.FORGE_SESSION_LIFETIME ? ['FORGE_SESSION_IDLE must be at most FORGE_SESSION_LIFETIME.'] : []),
    ...(outbound.FORGE_OUTBOUND === 'on'
      ? [...settings.credentials, ...settings.hookSecrets]
          .map((entry) => entry.variable)
          .filter((variable) => held[variable] === null)
          .map((variable) => `${variable} must be set while FORGE_OUTBOUND is on, since the settings name it.`)
      : []),
    ...(anyS3 && s3.includes(null)
      ? [
          'FORGE_BACKUP_S3_ENDPOINT, FORGE_BACKUP_S3_REGION, FORGE_BACKUP_S3_BUCKET, FORGE_BACKUP_S3_ACCESS_KEY_ID and FORGE_BACKUP_S3_SECRET_ACCESS_KEY must be set together, since a FORGE_BACKUP_S3_ variable is.',
        ]
      : []),
    ...(anyS3 && backup.FORGE_BACKUP_DIR !== null ? ['FORGE_BACKUP_DIR and the FORGE_BACKUP_S3_ variables must not both be set.'] : []),
  ]
  if (problems.length > 0) throw createTypeError(['Invalid Forge environment:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
}
