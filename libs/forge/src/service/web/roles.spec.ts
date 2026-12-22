import type { Role } from './roles'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it } from '@hyperfrontend/testing'
import { endingOf, helpOf, iconOf, isPicture, kindOf, purposeOf, ROLE_LABELS, roleOf } from './roles'

// note: A file by its own name alone, with the role the name gives it.
const FILES: readonly (readonly [string, string, Role])[] = [
  ['a Markdown file', 'guide.md', 'prose'],
  ['a text file', 'notes.txt', 'prose'],
  ['a README without an ending', 'README', 'prose'],
  ['a change log in any case', 'ChangeLog', 'prose'],
  ['a licence', 'LICENSE', 'legal'],
  ['a licence in the other spelling, with an ending', 'LICENCE.md', 'legal'],
  ['a licence named for what it licenses', 'LICENSE-MIT', 'legal'],
  ['a licence with two endings', 'license.apache.txt', 'legal'],
  ['a legal notice', 'NOTICE', 'legal'],
  ['a lock file', 'package-lock.json', 'generated'],
  ['a lock file in capitals', 'Cargo.lock', 'generated'],
  ['a source map', 'app.js.map', 'generated'],
  ['a snapshot', 'render.spec.ts.snap', 'generated'],
  ['a minified file', 'vendor.min.js', 'generated'],
  ['a file that says it is generated', 'schema.generated.ts', 'generated'],
  ['a Makefile', 'Makefile', 'automation'],
  ['a Dockerfile', 'Dockerfile', 'automation'],
  ['a shell script', 'deploy.sh', 'automation'],
  ['a pipeline of a host, though its name starts with a dot', '.gitlab-ci.yml', 'automation'],
  ['a spec', 'parse.spec.ts', 'test'],
  ['a test', 'parse.test.js', 'test'],
  ['a test as Go names one', 'parse_test.go', 'test'],
  ['a picture', 'logo.png', 'asset'],
  ['a font', 'inter.woff2', 'asset'],
  ['a document for print', 'manual.PDF', 'asset'],
  ['a table of values', 'users.csv', 'data'],
  ['a dump', 'schema.sql', 'data'],
  ['a file whose name starts with a dot', '.gitignore', 'settings'],
  ['a JSON file', 'tsconfig.json', 'settings'],
  ['a TOML file', 'settings.toml', 'settings'],
  ['a configuration in code', 'lint.config.ts', 'settings'],
  ['a TypeScript file', 'parse.ts', 'source'],
  ['a file whose name only starts as a licence does', 'licensed.ts', 'source'],
  ['a name nothing is known of', 'Gemfile', 'source'],
  ['a file whose name is a directory that names a role', 'docs', 'source'],
]

// note: A path whose directories say what it is for, with whether its last segment is a directory.
const PLACED: readonly (readonly [string, readonly string[], boolean, Role])[] = [
  ['a source file below a documentation directory', ['docs', 'api', 'index.ts'], false, 'prose'],
  ['a file below a directory of generated code', ['src', 'generated', 'types.ts'], false, 'generated'],
  ['a file below a build output', ['dist', 'index.js'], false, 'generated'],
  ['a workflow', ['.github', 'workflows', 'ci.yml'], false, 'automation'],
  ['a helper below a test directory', ['test', 'helper.ts'], false, 'test'],
  ['a vector picture below assets, which is no picture by its ending alone', ['assets', 'icons.svg'], false, 'asset'],
  ['a JSON file below data', ['data', 'cities.json'], false, 'data'],
  ['a file below two directories that each name a role, by the first', ['docs', 'dist', 'bundle.js'], false, 'prose'],
  ['a file below directories in capitals', ['SRC', 'Docs', 'Intro.MD'], false, 'prose'],
  ['a source file named as a directory that names a role', ['src', 'docs.ts'], false, 'source'],
  ['a documentation directory', ['docs'], true, 'prose'],
  ['a test directory below source', ['src', '__tests__'], true, 'test'],
  ['a directory of dependencies', ['node_modules'], true, 'generated'],
  ['a directory of scripts', ['scripts'], true, 'automation'],
  ['a directory a site serves as it is', ['public'], true, 'asset'],
  ['a data directory', ['data'], true, 'data'],
  ['a directory nothing is known of', ['src', 'core'], true, 'source'],
  ['a directory whose name starts with a dot', ['.vscode'], true, 'settings'],
  ['a directory named as a lock file', ['yarn.lock'], true, 'source'],
  ['the root as a directory', [], true, 'source'],
  ['the root as a file', [], false, 'source'],
]

describe('ROLE_LABELS', () => {
  it('names every role as a page calls it', () => {
    expect(ROLE_LABELS).toEqual({
      prose: 'Documentation',
      source: 'Source',
      test: 'Tests',
      settings: 'Settings',
      automation: 'Automation',
      data: 'Data',
      asset: 'Assets',
      legal: 'Legal',
      generated: 'Generated',
    })
  })
})

describe('endingOf', () => {
  it.each([
    ['what follows the last dot, in lower case', 'index.spec.TS', 'ts'],
    ['the last of several endings', 'archive.tar.gz', 'gz'],
    ['nothing for a name without a dot', 'Makefile', ''],
    ['nothing for a name that starts with its only dot', '.gitignore', ''],
    ['what follows the last dot of a name that starts with one', '.env.local', 'local'],
    ['nothing for a name that ends with its dot', 'notes.', ''],
    ['nothing for the empty name', '', ''],
  ])('reads %s', (_name, name, ending) => {
    expect(endingOf(name)).toBe(ending)
  })
})

describe('roleOf', () => {
  it.each(FILES)('reads %s by its name', (_name, name, role) => {
    expect(roleOf([name], false)).toBe(role)
  })

  it.each(PLACED)('reads %s', (_name, path, directory, role) => {
    expect(roleOf(path, directory)).toBe(role)
  })

  it('reads a file two directories below the root by its own name where no directory names a role', () => {
    expect(roleOf(['src', 'parse', 'token.spec.ts'], false)).toBe('test')
  })
})

describe('purposeOf', () => {
  it.each([
    ['README.md', 'Start here'],
    ['readme', 'Start here'],
    ['CHANGELOG.md', 'What changed, by version'],
    ['CONTRIBUTING.rst', 'How to contribute'],
    ['ARCHITECTURE.md', 'How it is built'],
    ['SECURITY.md', 'Reporting a vulnerability'],
    ['LICENSE', 'Licence'],
    ['LICENCE.txt', 'Licence'],
    ['COPYING', 'Licence'],
    ['package.json', 'Package manifest'],
    ['Cargo.toml', 'Package manifest'],
    ['go.mod', 'Module manifest'],
    ['tsconfig.json', 'TypeScript settings'],
    ['Makefile', 'Build recipes'],
    ['Dockerfile', 'Container image'],
    ['.gitignore', 'Paths Git ignores'],
    ['.editorconfig', 'Editor settings'],
  ])('says what %s is for', (name, purpose) => {
    expect(purposeOf(name)).toBe(purpose)
  })

  it.each(['parse.ts', 'index.ts', 'data.json', 'notes.md', 'readme.config.ts', ''])('says nothing of %s', (name) => {
    expect(purposeOf(name)).toBe('')
  })
})

describe('kindOf', () => {
  it.each([
    ['parse.ts', 'TypeScript'],
    ['App.TSX', 'TypeScript'],
    ['server.mjs', 'JavaScript'],
    ['package.json', 'JSON'],
    ['ci.yml', 'YAML'],
    ['Cargo.toml', 'TOML'],
    ['README.md', 'Markdown'],
    ['Cargo.lock', 'Lock file'],
    ['logo.svg', 'SVG picture'],
    ['photo.JPEG', 'Picture'],
    ['deploy.sh', 'Shell script'],
    ['parse.h', 'C header'],
  ])('says what %s is by its ending', (name, kind) => {
    expect(kindOf(name)).toBe(kind)
  })

  it.each([
    ['LICENSE', 'Licence'],
    ['Makefile', 'Build recipes'],
    ['.gitignore', 'Paths Git ignores'],
    ['README.rst', 'Start here'],
  ])('says what %s is for where its ending says nothing', (name, kind) => {
    expect(kindOf(name)).toBe(kind)
  })

  it.each(['notes.xyz', 'Gemfile', ''])('says nothing of %s', (name) => {
    expect(kindOf(name)).toBe('')
  })
})

describe('isPicture', () => {
  it.each(['logo.png', 'logo.PNG', 'photo.jpg', 'photo.jpeg', 'spin.gif', 'hero.webp', 'a.b.Png'])('takes %s', (name) => {
    expect(isPicture(name)).toBe(true)
  })

  it.each(['icons.svg', 'favicon.ico', 'scan.bmp', 'png', '.png', 'logo.png.txt', 'notes.md', ''])('refuses %s', (name) => {
    expect(isPicture(name)).toBe(false)
  })
})

describe('helpOf', () => {
  it.each([
    ['a README at the root', ['README.md'], 1],
    ['a README of any ending and case', ['Readme.txt'], 1],
    ['a README one directory down', ['docs', 'README.md'], 0.8],
    ['a source file three directories down', ['src', 'core', 'parse', 'token.ts'], 0.5 / 1.75],
    ['a source file one directory down', ['src', 'parse.ts'], 0.4],
    ['an entry of the source one directory down', ['src', 'index.ts'], 0.48],
    ['a main file at the root', ['main.go'], 0.6],
    ['a guide, which helps no more than a README', ['docs', 'guide.md'], 0.8],
    ['a guide to contributing at the root', ['CONTRIBUTING.md'], 1],
    ['a plain document at the root', ['notes.md'], 0.9],
    ['a change log, which records and does not explain', ['CHANGELOG.md'], 0.54],
    ['a licence', ['LICENSE'], 0.35],
    ['a spec', ['parse.spec.ts'], 0.3],
    ['a Makefile', ['Makefile'], 0.25],
    ['a script that installs, one directory down', ['scripts', 'install.sh'], 0.32],
    ['a table of values', ['users.csv'], 0.2],
    ['a settings file', ['tsconfig.json'], 0.2],
    ['a picture', ['logo.png'], 0.15],
    ['a lock file', ['package-lock.json'], 0],
    ['a README below a build output', ['dist', 'README.md'], 0],
  ])('weighs %s', (_name, path, weight) => {
    expect(helpOf(path)).toBeCloseTo(weight, 10)
  })

  it('weighs a file the less the deeper it lies', () => {
    expect([1, 2, 3, 4, 5].map((depth) => helpOf([...from({ length: depth - 1 }, () => 'lib'), 'parse.ts']))).toEqual([
      0.5,
      0.4,
      0.5 / 1.5,
      0.5 / 1.75,
      0.25,
    ])
  })

  it('answers a weight from 0 to 1, whatever the path', () => {
    const paths = [
      [],
      [''],
      ['README.md'],
      ['docs', 'getting-started-guide.md'],
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'overview.md'],
      ['dist', 'x.js'],
    ]
    expect(paths.filter((path) => !(helpOf(path) >= 0 && helpOf(path) <= 1))).toEqual([])
  })
})

describe('iconOf', () => {
  it.each([
    ['a directory', ['src'], 'tree', '040000', 'directory'],
    ['a directory whose name is a file of prose', ['README.md'], 'tree', '040000', 'directory'],
    ['a submodule', ['vendor', 'lib'], 'commit', '160000', 'module'],
    ['a symbolic link', ['GUIDE'], 'blob', '120000', 'link'],
    ['a symbolic link to a document', ['README.md'], 'blob', '120000', 'link'],
    ['a document', ['README.md'], 'blob', '100644', 'prose'],
    ['a licence', ['LICENSE'], 'blob', '100644', 'prose'],
    ['a source file', ['src', 'parse.ts'], 'blob', '100644', 'source'],
    ['a spec', ['src', 'parse.spec.ts'], 'blob', '100644', 'source'],
    ['an executable source file', ['bin', 'run.js'], 'blob', '100755', 'source'],
    ['a settings file', ['tsconfig.json'], 'blob', '100644', 'settings'],
    ['a picture', ['logo.png'], 'blob', '100644', 'file'],
    ['a table of values', ['users.csv'], 'blob', '100644', 'file'],
    ['a script', ['deploy.sh'], 'blob', '100755', 'file'],
    ['a lock file', ['yarn.lock'], 'blob', '100644', 'file'],
  ])('chooses the icon of %s', (_name, path, type, mode, icon) => {
    expect(iconOf(path, type, mode)).toBe(icon)
  })
})
