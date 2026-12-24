import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A pattern of requests that only a scanner sends, under the reason code it is reported with. */
export interface ScannerSignature {
  /** The reason code an offence of this signature carries. */
  readonly code: string
  /**
   * Tells whether a path is one of the signature's.
   *
   * @param segments - The path's segments, lowercased, without empty ones.
   * @returns `true` for a match.
   */
  matches(segments: readonly string[]): boolean
}

/**
 * Builds a signature that matches when any segment passes a test.
 *
 * @param code - The reason code.
 * @param test - The test of one lowercased segment.
 * @returns The signature.
 */
function anySegment(code: string, test: (segment: string) => boolean): ScannerSignature {
  return freeze({ code, matches: (segments: readonly string[]) => segments.some(test) })
}

/**
 * Builds a signature that matches on the last segment, the name of what was asked for.
 *
 * @param code - The reason code.
 * @param test - The test of the lowercased last segment.
 * @returns The signature.
 */
function lastSegment(code: string, test: (segment: string) => boolean): ScannerSignature {
  return freeze({ code, matches: (segments: readonly string[]) => segments.length > 0 && test(segments[segments.length - 1] as string) })
}

// note: Directory names of version control systems.
const VCS = /*#__PURE__*/ freeze(['.git', '.svn', '.hg', '.bzr', '_darcs', 'cvs'])

// note: Names of administration consoles no service here runs, as a first or any later segment.
const CONSOLES = /*#__PURE__*/ freeze([
  'phpmyadmin',
  'pma',
  'myadmin',
  'mysqladmin',
  'adminer',
  'server-status',
  'server-info',
  'actuator',
  'jmx-console',
  'web-console',
  'cgi-bin',
  'boaform',
  'hnap1',
  'telescope',
  '_ignition',
  'solr',
  'owa',
  'ecp',
  'autodiscover',
])

// note: Endings of database dumps and editor backups.
const BACKUP_ENDINGS = /*#__PURE__*/ freeze(['.sql', '.sql.gz', '.sql.zip', '.bak', '.swp', '.swo', '.orig', '.original', '.old', '~'])

// note: Endings of scripts no service here runs.
const PHP_ENDINGS = /*#__PURE__*/ freeze(['.php', '.php3', '.php4', '.php5', '.php7', '.phtml', '.phar'])

// note: Generic configuration names a scanner tries; dubious, since a tool of ours could ask for one by mistake.
const CONFIG_NAMES = /*#__PURE__*/ freeze([
  'config.json',
  'config.js',
  'config.yml',
  'config.yaml',
  'credentials.json',
  'credentials.xml',
  'secrets.json',
  'settings.json',
  'appsettings.json',
  'web.config',
  'app.config',
  'docker-compose.yml',
  'docker-compose.yaml',
])

/**
 * The signatures the kernel knows, most specific first, since the first that matches names the offence: a WordPress PHP script is
 * `scan.wordpress`, not `scan.php`, and a `.git` directory is `scan.vcs`, not `scan.dotfile`. `.well-known` is no dotfile: it holds
 * `security.txt`, ACME challenges and discovery documents.
 */
export const KNOWN_SIGNATURES: readonly ScannerSignature[] = /*#__PURE__*/ freeze([
  /*#__PURE__*/ anySegment('scan.wordpress', (segment) => segment.startsWith('wp-') || segment === 'xmlrpc.php' || segment === 'wordpress'),
  /*#__PURE__*/ anySegment('scan.vcs', (segment) => VCS.includes(segment)),
  /*#__PURE__*/ anySegment(
    'scan.dev-server',
    (segment) => segment.startsWith('@fs') || segment.startsWith('@id') || segment.startsWith('@vite') || segment.startsWith('__vite')
  ),
  /*#__PURE__*/ anySegment('scan.admin-console', (segment) => CONSOLES.includes(segment) || segment.startsWith('phpmyadmin')),
  /*#__PURE__*/ anySegment('scan.probe-marker', (segment) => segment.startsWith('reconx-')),
  /*#__PURE__*/ anySegment('scan.php', (segment) => PHP_ENDINGS.some((ending) => segment.endsWith(ending))),
  /*#__PURE__*/ lastSegment('scan.backup-file', (segment) => BACKUP_ENDINGS.some((ending) => segment.endsWith(ending))),
  /*#__PURE__*/ anySegment('scan.dotfile', (segment) => segment.startsWith('.') && segment !== '.well-known'),
  /*#__PURE__*/ lastSegment('scan.config-file', (segment) => CONFIG_NAMES.includes(segment)),
])

/**
 * Cuts a URL path into its non-empty segments.
 *
 * @param path - The request path, already lowercased, with its leading slash.
 * @returns The segments, in order.
 */
function urlSegments(path: string): string[] {
  const segments: string[] = []
  let start = 0
  for (let index = 0; index <= path.length; index += 1) {
    if (index === path.length || path[index] === '/') {
      if (index > start) {
        segments.push(path.slice(start, index))
      }
      start = index + 1
    }
  }
  return segments
}

/**
 * Finds the first signature a path matches.
 *
 * @param signatures - The signatures, in the order they are tried.
 * @param path - The request's canonical decoded path.
 * @returns The matching signature's code, or `null` when none matches.
 *
 * @example Naming what a scanner asked for
 * ```typescript
 * findSignature(KNOWN_SIGNATURES, '/wp-login.php') // => 'scan.wordpress'
 * findSignature(KNOWN_SIGNATURES, '/old/.git/config') // => 'scan.vcs'
 * findSignature(KNOWN_SIGNATURES, '/console/@fs/proc/self/environ') // => 'scan.dev-server'
 * findSignature(KNOWN_SIGNATURES, '/.well-known/security.txt') // => null
 * findSignature(KNOWN_SIGNATURES, '/v1/unknown') // => null
 * ```
 */
export function findSignature(signatures: readonly ScannerSignature[], path: string): string | null {
  // why: a request path is a URL path whatever the platform, so it is split on the URL's separator, never a file system's
  const segments = urlSegments(path.toLowerCase())
  return signatures.find((signature) => signature.matches(segments))?.code ?? null
}
