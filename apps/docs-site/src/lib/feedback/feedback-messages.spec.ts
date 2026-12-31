import { describe, expect, it } from 'vitest'
import { failureMessage, retryPhrase } from './feedback-messages'

describe('retryPhrase', () => {
  it.each([
    [null, 'later'],
    [30, 'in a minute'],
    [1500, 'in about 25 minutes'],
    [7200, 'in about 2 hours'],
  ])('reads %s seconds as "%s"', (seconds, phrase) => {
    expect(retryPhrase(seconds)).toBe(phrase)
  })
})

describe('failureMessage', () => {
  it('says nothing about a rating that went through', () => {
    expect(failureMessage('ratings', { status: 'sent' })).toBeNull()
  })

  it('says when to try again after too many', () => {
    expect(failureMessage('reports', { status: 'busy', retryAfterSeconds: 600 })).toBe(
      'Too many were sent from your network just now. Try again in about 10 minutes.'
    )
  })

  it('says feedback is paused when the service is full', () => {
    expect(failureMessage('ratings', { status: 'full' })).toBe('Feedback is paused for now, so this was not sent. Thank you for trying.')
  })

  it('asks for a correction a visitor can make', () => {
    expect(failureMessage('reports', { status: 'refused', member: 'contact' })).toBe(
      'Check the email address, or untick “I’d like a reply”.'
    )
  })

  it('asks for the whole deletion code when part of one was pasted', () => {
    expect(failureMessage('deletions', { status: 'refused', member: 'code' })).toContain('Paste all of it')
  })

  it('reads a refusal the visitor cannot correct as a failure to send', () => {
    expect(failureMessage('reports', { status: 'refused', member: 'surface' })).toBe(failureMessage('reports', { status: 'failed' }))
  })

  it('never blames the visitor for a refused rating', () => {
    expect(failureMessage('ratings', { status: 'refused', member: 'stars' })).toBe('Your rating could not be sent. Try again in a moment.')
  })

  it('keeps the text and offers the issue form when a report could not be sent', () => {
    expect(failureMessage('reports', { status: 'failed' })).toBe(
      'Your report could not be sent. What you wrote is still here: try again, or open it as a GitHub issue instead.'
    )
  })

  it('says a deletion code matched no report', () => {
    expect(failureMessage('deletions', { status: 'unknown-code' })).toBe(
      'No report has that code. It may already be deleted, or past the time reports are kept.'
    )
  })

  it('points a failed deletion at the support address', () => {
    expect(failureMessage('deletions', { status: 'failed' })).toContain('support@hyperfrontend.dev')
  })
})
