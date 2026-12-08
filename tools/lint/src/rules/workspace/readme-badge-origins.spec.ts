import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createMarkdownWorkspace } from './__test-utils__/markdown-workspace.ts'
import rule, { badgeHostsProblems } from './readme-badge-origins.ts'

const workspace = createMarkdownWorkspace()
const README = workspace.libraryFile('README.md')
const ROOT_README = workspace.rootFile('README.md')
const HOSTS_FILE = 'apps/site/content.ts'

/** The exceptions the repository's own configuration lists. */
const EXCEPTIONS = ['https://devhunt.org/badge/', 'https://raw.githubusercontent.com/all-contributors/all-contributors-cli/']

/** The docs site's list as it should be. */
const GOOD_HOSTS = "const BADGE_HOSTS = ['runs.hyperfrontend.dev', 'stats.hyperfrontend.dev', 'img.shields.io']\n"

workspace.write('apps/site/good.ts', GOOD_HOSTS)

const foreign = (url: string): string =>
  `Badges come from the repository's own services (https://runs.hyperfrontend.dev, https://stats.hyperfrontend.dev); ${url} is served by another. Draw it there, or list its address prefix as an exception.`

testRule(rule, {
  valid: [
    {
      name: "the services' own badges, in Markdown and HTML",
      path: README,
      text: '![b](https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-pub)\n<img src="https://stats.hyperfrontend.dev/v1/badges/@s/pub/size.svg">\n',
    },
    {
      name: "the repository's own assets and the site's media",
      path: README,
      text: '<img src="https://www.hyperfrontend.dev/media/x/banner.svg">\n<img src="https://github.com/AndrewRedican/hyperfrontend/blob/main/assets/logo.svg">\n<img src="https://raw.githubusercontent.com/AndrewRedican/hyperfrontend/main/assets/logo.svg">\n',
    },
    { name: 'an image that is no badge', path: README, text: '![x](https://example.com/photo.png)\n' },
    { name: 'a badge inside fenced code', path: README, text: '```markdown\n![x](https://img.shields.io/npm/v/x)\n```\n' },
    {
      name: 'a file that is neither a README nor FUNDING.md',
      path: workspace.libraryFile('ARCHITECTURE.md'),
      text: '![x](https://img.shields.io/x)\n',
    },
    {
      name: "the award and the all-contributors bot's logo, by their prefixes",
      path: ROOT_README,
      text: '<img src="https://devhunt.org/badge/hyperfrontend.svg">\n<img src="https://raw.githubusercontent.com/all-contributors/all-contributors-cli/main/assets/logo.svg">\n',
      options: { exceptions: EXCEPTIONS },
    },
    { name: 'an address that does not parse', path: README, text: '![x](not a url.svg)\n' },
    {
      name: "the workspace README with the docs site's list in order",
      path: ROOT_README,
      text: '# Root\n',
      options: { badgeHostsFile: 'apps/site/good.ts' },
    },
    {
      name: "a library README, which never reads the docs site's list",
      path: README,
      text: '# Pub\n',
      options: { badgeHostsFile: HOSTS_FILE },
    },
  ],
  invalid: [
    {
      name: 'a badge of a known badge service, in Markdown, at its address',
      path: README,
      text: '# T\n\n[![v](https://img.shields.io/npm/v/x)](https://npm.example)\n',
      errors: [{ message: foreign('https://img.shields.io/npm/v/x'), line: 3, column: 6, endLine: 3, endColumn: 36 }],
    },
    {
      name: 'an svg served from elsewhere, in a srcset candidate',
      path: workspace.rootFile('FUNDING.md'),
      text: '<img srcset="https://badges.example/x.svg 2x, https://www.hyperfrontend.dev/media/y.svg">\n',
      errors: [{ message: foreign('https://badges.example/x.svg'), line: 1, column: 13 }],
    },
    {
      name: "another svg on the bot's host, and another DevHunt address, outside the prefixes",
      path: ROOT_README,
      text: '<img src="https://raw.githubusercontent.com/someone/else/main/logo.svg">\n<img src="https://devhunt.org/embed/hyperfrontend.svg">\n',
      options: { exceptions: EXCEPTIONS },
      errors: [
        { message: foreign('https://raw.githubusercontent.com/someone/else/main/logo.svg'), line: 1, column: 10 },
        { message: foreign('https://devhunt.org/embed/hyperfrontend.svg'), line: 2, column: 10 },
      ],
    },
    {
      name: "a codecov badge, the docs site's list missing",
      path: ROOT_README,
      text: '<img src="https://codecov.io/gh/o/r/graph/badge.svg">\n',
      options: { badgeHostsFile: 'apps/site/missing.ts' },
      errors: [
        { message: 'apps/site/missing.ts is missing', line: 1, column: 0 },
        { message: foreign('https://codecov.io/gh/o/r/graph/badge.svg'), line: 1, column: 10 },
      ],
    },
  ],
})

describe('badgeHostsProblems', () => {
  it('finds nothing wrong with a list naming both services in literals', () => {
    expect(badgeHostsProblems(GOOD_HOSTS)).toEqual([])
  })

  it.each([
    ['no declaration', 'const OTHER = []\n', ['declares no BADGE_HOSTS array']],
    ['a declaration that is no array', "const BADGE_HOSTS = 'runs.hyperfrontend.dev'\n", ['declares no BADGE_HOSTS array']],
    ['a file that does not parse', 'const = [\n', ['declares no BADGE_HOSTS array']],
    [
      'an element that is no literal, and a missing service',
      "const BADGE_HOSTS = ['runs.hyperfrontend.dev', HOST, 1]\n",
      [
        'BADGE_HOSTS holds 2 element(s) that are not string literals',
        "BADGE_HOSTS lacks stats.hyperfrontend.dev, which serves the repository's badges",
      ],
    ],
  ])('reports %s', (_case, text, problems) => {
    expect(badgeHostsProblems(text)).toEqual(problems)
  })
})
