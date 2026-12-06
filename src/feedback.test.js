import { describe, it, expect } from 'vitest'
import { feedbackText, feedbackUrl, FEEDBACK_WHATSAPP } from './feedback.js'

describe('feedback', () => {
  it('goes to the Ghana number in international form', () => {
    expect(FEEDBACK_WHATSAPP).toBe('233558086796')
    expect(feedbackUrl({ topic: 'A question', message: 'Hi', from: 'week' })).toMatch(/^https:\/\/wa\.me\/233558086796\?text=/)
  })
  it('writes topic, message and screen, and encodes them', () => {
    expect(feedbackText({ topic: 'An idea', message: '  More beans & rice?  ', from: 'market' }))
      .toBe('ChopPlan: An idea\n\nMore beans & rice?\n\n(Sent from the market list)')
    const url = feedbackUrl({ topic: 'An idea', message: 'a & b', from: 'nowhere' })
    expect(decodeURIComponent(url.split('?text=')[1])).toBe('ChopPlan: An idea\n\na & b')
  })
})
