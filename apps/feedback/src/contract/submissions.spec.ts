import { describe, expect, it } from '@hyperfrontend/testing'
import { isRefusal, LONGEST_TEXT, readDeletion, readRating, readReport } from './submissions'

const SECTIONS = ['/', '/docs']

describe('readRating', () => {
  it('reads a page usefulness rating', () => {
    expect(readRating({ schema: 1, question: 'usefulness', surface: '/docs/libraries/server', stars: 4 }, SECTIONS)).toEqual({
      question: 'usefulness',
      surface: '/docs/libraries/server',
      stars: 4,
    })
  })

  it('reads a website satisfaction rating, which names no surface', () => {
    expect(readRating({ schema: 1, question: 'satisfaction', stars: 5 }, SECTIONS)).toEqual({
      question: 'satisfaction',
      surface: null,
      stars: 5,
    })
  })

  it.each([
    ['a body that is no object', 'rating', { code: 'body-invalid', member: null }],
    ['a body that is null', null, { code: 'body-invalid', member: null }],
    ['a body that is an array', [], { code: 'body-invalid', member: null }],
    ['another schema', { schema: 2, question: 'satisfaction', stars: 5 }, { code: 'body-invalid', member: null }],
    [
      'a member the schema has not',
      { schema: 1, question: 'satisfaction', stars: 5, visitor: 'x' },
      { code: 'member-unknown', member: 'visitor' },
    ],
    ['another question', { schema: 1, question: 'overall', stars: 5 }, { code: 'member-invalid', member: 'question' }],
    [
      'a surface on satisfaction',
      { schema: 1, question: 'satisfaction', surface: '/docs', stars: 5 },
      { code: 'member-unknown', member: 'surface' },
    ],
    ['usefulness without a surface', { schema: 1, question: 'usefulness', stars: 5 }, { code: 'member-invalid', member: 'surface' }],
    [
      'a surface outside the sections',
      { schema: 1, question: 'usefulness', surface: '/admin', stars: 5 },
      { code: 'member-invalid', member: 'surface' },
    ],
    ['no stars', { schema: 1, question: 'satisfaction', stars: 0 }, { code: 'member-invalid', member: 'stars' }],
    ['six stars', { schema: 1, question: 'satisfaction', stars: 6 }, { code: 'member-invalid', member: 'stars' }],
    ['half a star', { schema: 1, question: 'satisfaction', stars: 4.5 }, { code: 'member-invalid', member: 'stars' }],
    ['stars as text', { schema: 1, question: 'satisfaction', stars: '5' }, { code: 'member-invalid', member: 'stars' }],
  ])('refuses %s', (_case, body, refusal) => {
    expect(readRating(body, SECTIONS)).toEqual(refusal)
  })
})

describe('readReport', () => {
  it('reads a problem with a page, its line ends and its control characters cleaned', () => {
    expect(readReport({ schema: 1, kind: 'problem', surface: '/docs', text: '  The example\r\nthrows.\u001b[2J\r ' }, SECTIONS)).toEqual({
      kind: 'problem',
      surface: '/docs',
      text: 'The example\nthrows.[2J',
      contact: null,
    })
  })

  it('reads a suggestion about the whole site with a contact address', () => {
    expect(readReport({ schema: 1, kind: 'suggestion', text: 'A dark logo.', contact: ' reader@example.org ' }, SECTIONS)).toEqual({
      kind: 'suggestion',
      surface: null,
      text: 'A dark logo.',
      contact: 'reader@example.org',
    })
  })

  it('keeps an address in another script', () => {
    expect(readReport({ schema: 1, kind: 'problem', text: 'x', contact: 'lectora@correo.españa.es' }, SECTIONS)).toMatchObject({
      contact: 'lectora@correo.españa.es',
    })
  })

  it('composes the text to one form', () => {
    expect(readReport({ schema: 1, kind: 'problem', text: 'é' }, SECTIONS)).toMatchObject({ text: 'é' })
  })

  it.each([
    ['another schema', { schema: 0, kind: 'problem', text: 'x' }, { code: 'body-invalid', member: null }],
    ['a member the schema has not', { schema: 1, kind: 'problem', text: 'x', page: '/docs' }, { code: 'member-unknown', member: 'page' }],
    ['another kind', { schema: 1, kind: 'praise', text: 'x' }, { code: 'member-invalid', member: 'kind' }],
    [
      'a surface outside the sections',
      { schema: 1, kind: 'problem', surface: '/admin', text: 'x' },
      { code: 'member-invalid', member: 'surface' },
    ],
    ['no text', { schema: 1, kind: 'problem' }, { code: 'member-invalid', member: 'text' }],
    ['text of spaces alone', { schema: 1, kind: 'problem', text: ' \n\t ' }, { code: 'member-invalid', member: 'text' }],
    ['text too long', { schema: 1, kind: 'problem', text: 'x'.repeat(LONGEST_TEXT + 1) }, { code: 'member-invalid', member: 'text' }],
    ['a contact that is no text', { schema: 1, kind: 'problem', text: 'x', contact: 7 }, { code: 'member-invalid', member: 'contact' }],
    ['an empty contact', { schema: 1, kind: 'problem', text: 'x', contact: '' }, { code: 'member-invalid', member: 'contact' }],
    [
      'a contact without @',
      { schema: 1, kind: 'problem', text: 'x', contact: 'reader.example.org' },
      { code: 'member-invalid', member: 'contact' },
    ],
    [
      'a contact with two @',
      { schema: 1, kind: 'problem', text: 'x', contact: 'a@b@example.org' },
      { code: 'member-invalid', member: 'contact' },
    ],
    [
      'a contact with one label',
      { schema: 1, kind: 'problem', text: 'x', contact: 'reader@localhost' },
      { code: 'member-invalid', member: 'contact' },
    ],
    [
      'a contact with a space',
      { schema: 1, kind: 'problem', text: 'x', contact: 'a reader@example.org' },
      { code: 'member-invalid', member: 'contact' },
    ],
    [
      'a contact whose label starts with a hyphen',
      { schema: 1, kind: 'problem', text: 'x', contact: 'a@-example.org' },
      { code: 'member-invalid', member: 'contact' },
    ],
    [
      'a contact whose label ends with a hyphen',
      { schema: 1, kind: 'problem', text: 'x', contact: 'a@example-.org' },
      { code: 'member-invalid', member: 'contact' },
    ],
    [
      'a contact with a markup bracket',
      { schema: 1, kind: 'problem', text: 'x', contact: '<a>@example.org' },
      { code: 'member-invalid', member: 'contact' },
    ],
    [
      'a contact too long',
      {
        schema: 1,
        kind: 'problem',
        text: 'x',
        contact: `a@${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.${'e'.repeat(60)}.${'f'.repeat(9)}.org`,
      },
      { code: 'member-invalid', member: 'contact' },
    ],
  ])('refuses %s', (_case, body, refusal) => {
    expect(readReport(body, SECTIONS)).toEqual(refusal)
  })
})

describe('isRefusal', () => {
  it('knows a refusal', () => {
    expect(isRefusal({ code: 'body-invalid', member: null })).toBe(true)
  })

  it('knows a submission is no refusal', () => {
    expect(isRefusal({ question: 'satisfaction', surface: null, stars: 1 })).toBe(false)
  })
})

describe('readDeletion', () => {
  it('reads the report and the secret a code names', () => {
    expect(readDeletion({ schema: 1, code: 'fb-mxci7eo0-k7q2m9xw4t-0123456789abcdefghjkmnpqrs' })).toEqual({
      id: '001796601600000-k7q2m9xw4t',
      secret: '0123456789abcdefghjkmnpqrs',
    })
  })

  it.each([
    ['another schema', { schema: 2, code: 'x' }, { code: 'body-invalid', member: null }],
    ['a member the schema has not', { schema: 1, code: 'x', contact: 'a@b.c' }, { code: 'member-unknown', member: 'contact' }],
    ['a code that is no text', { schema: 1, code: 7 }, { code: 'member-invalid', member: 'code' }],
    ['a reference without its secret', { schema: 1, code: 'fb-mxci7eo0-k7q2m9xw4t' }, { code: 'member-invalid', member: 'code' }],
  ])('refuses %s', (_case, body, refusal) => {
    expect(readDeletion(body)).toEqual(refusal)
  })
})
