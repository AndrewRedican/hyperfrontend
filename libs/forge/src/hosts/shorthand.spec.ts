import { describe, expect, it } from '@hyperfrontend/testing'
import { fromPackageShorthand } from './shorthand'

describe('fromPackageShorthand', () => {
  it.each([
    ['github:acme/app', 'https://github.com/acme/app'],
    ['gitlab:group/team/app', 'https://gitlab.com/group/team/app'],
    ['bitbucket:acme/app', 'https://bitbucket.org/acme/app'],
    ['gist:11081aaa281', 'https://gist.github.com/11081aaa281'],
    ['GitHub:acme/app', 'https://github.com/acme/app'],
    ['  github:acme/app  ', 'https://github.com/acme/app'],
    ['acme/app', 'https://github.com/acme/app'],
    ['acme/app:next', 'https://github.com/acme/app:next'],
  ])('reads %s as %s', (value, expected) => {
    expect(fromPackageShorthand(value)).toBe(expected)
  })

  it.each([
    ['an empty text', ''],
    ['an address', 'https://github.com/acme/app'],
    ['an address behind a prefix', 'git+https://github.com/acme/app.git'],
    ['a remote over SSH', 'git@github.com:acme/app.git'],
    ['a remote over SSH with one slash and no colon', 'git@github.com/app'],
    ['a prefix npm does not have', 'codeberg:acme/app'],
    ['a prefix with nothing after it', 'github:'],
    ['a single word', 'app'],
    ['a path of three segments', 'acme/team/app'],
    ['a path that starts with a slash', '/app'],
    ['a path that ends with a slash', 'acme/'],
    ['a relative address with one slash', 'x://y'],
  ])('answers null for %s', (_title, value) => {
    expect(fromPackageShorthand(value)).toBeNull()
  })
})
