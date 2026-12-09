import type { ScannerSignature } from './signatures'
import { describe, expect, it } from '@hyperfrontend/testing'
import { findSignature, KNOWN_SIGNATURES } from './signatures'

describe('KNOWN_SIGNATURES', () => {
  it.each([
    ['/wp-login.php', 'scan.wordpress'],
    ['/blog/wp-admin/', 'scan.wordpress'],
    ['/wp-content/database.sql', 'scan.wordpress'],
    ['/xmlrpc.php', 'scan.wordpress'],
    ['/WordPress/index.php', 'scan.wordpress'],
    ['/.git/config', 'scan.vcs'],
    ['/old/.git/reconx-7d24fcffe86c', 'scan.vcs'],
    ['/.svn/wc.db', 'scan.vcs'],
    ['/.hg/store/requires', 'scan.vcs'],
    ['/CVS/Root', 'scan.vcs'],
    ['/@fs/proc/self/environ', 'scan.dev-server'],
    ['/console/@fs/proc/self/environ', 'scan.dev-server'],
    ['/@id/__vite-browser-external:x', 'scan.dev-server'],
    ['/@vite/client', 'scan.dev-server'],
    ['/__vite_ping', 'scan.dev-server'],
    ['/phpmyadmin/', 'scan.admin-console'],
    ['/phpMyAdmin-5.2/index.php', 'scan.admin-console'],
    ['/server-status', 'scan.admin-console'],
    ['/actuator/env', 'scan.admin-console'],
    ['/cgi-bin/luci', 'scan.admin-console'],
    ['/HNAP1', 'scan.admin-console'],
    ['/reconx-824771250386', 'scan.probe-marker'],
    ['/index.php', 'scan.php'],
    ['/shell.phtml', 'scan.php'],
    ['/vendor/phpunit/eval-stdin.php5', 'scan.php'],
    ['/backup.sql', 'scan.backup-file'],
    ['/dump.sql.gz', 'scan.backup-file'],
    ['/wp-config.php.swo', 'scan.wordpress'],
    ['/config.php.bak', 'scan.backup-file'],
    ['/site.bak', 'scan.backup-file'],
    ['/index.html~', 'scan.backup-file'],
    ['/.env', 'scan.dotfile'],
    ['/app/.env.production', 'scan.dotfile'],
    ['/.aws/credentials', 'scan.dotfile'],
    ['/.DS_Store', 'scan.dotfile'],
    ['/.bash_history', 'scan.dotfile'],
    ['/config.json', 'scan.config-file'],
    ['/api/credentials.json', 'scan.config-file'],
    ['/web.config', 'scan.config-file'],
    ['/docker-compose.yml', 'scan.config-file'],
  ])('names %s as %s', (path, code) => {
    expect(findSignature(KNOWN_SIGNATURES, path)).toBe(code)
  })

  it.each([
    ['/'],
    [''],
    ['/v1/downloads'],
    ['/v1/badges/@hyperfrontend/features/version.svg'],
    ['/.well-known/security.txt'],
    ['/favicon.ico'],
    ['/robots.txt'],
    ['/config.json/extra'],
    ['/backup.sql/extra'],
    ['/v1/sizes/@hyperfrontend/server'],
    ['//double//slashes//'],
  ])('names nothing for %j', (path) => {
    expect(findSignature(KNOWN_SIGNATURES, path)).toBeNull()
  })
})

describe('findSignature', () => {
  it('answers the first signature that matches, in the order given', () => {
    const signatures: ScannerSignature[] = [
      { code: 'scan.first', matches: (segments) => segments.includes('x') },
      { code: 'scan.second', matches: (segments) => segments.includes('x') },
    ]
    expect(findSignature(signatures, '/a/x')).toBe('scan.first')
  })

  it('hands a signature the lowercased segments without empty ones', () => {
    const seen: (readonly string[])[] = []
    findSignature([{ code: 'scan.any', matches: (segments) => seen.push(segments) < 0 }], '//A/b//C/')
    expect(seen).toEqual([['a', 'b', 'c']])
  })

  it('names nothing with no signatures', () => {
    expect(findSignature([], '/wp-login.php')).toBeNull()
  })
})
