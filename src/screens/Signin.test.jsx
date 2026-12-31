// The sign-in screen's steps, rendered as a signed-out and a newly signed-in student see them.
import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import { useAuthStore } from '../store/useAuthStore.js'
import Signin from './Signin.jsx'
import Welcome from './Welcome.jsx'

const set = (patch) => {
  useAuthStore.setState(patch)
  Object.assign(useAuthStore.getInitialState(), patch)
}
const text = (el) => renderToString(el).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('sign-in screen', () => {
  it('signed out: asks for an email, and the welcome screen shows no sign-out', () => {
    set({ status: 'signedOut', session: null, profile: null, codeSentAt: null, email: '' })
    expect(text(<Signin />)).toContain('Send my code')
    expect(text(<Welcome />)).not.toContain('Sign out')
  })
  it('code sent: a numeric one-time-code input, and a wait before a new code', () => {
    set({ status: 'signedOut', email: 'ama@gmail.com', codeSentAt: Date.now() })
    const html = renderToString(<Signin />)
    expect(html).toMatch(/inputMode="numeric"/)
    expect(html).toMatch(/autoComplete="one-time-code"/)
    expect(text(<Signin />)).toMatch(/Send a new code in \d+ s/)
  })
  it('first sign-in: asks for first name and phone; the welcome screen offers sign-out', () => {
    set({ status: 'signedIn', session: { user: { id: 'u1', email: 'ama@gmail.com' } }, profile: { id: 'u1', full_name: null, phone: null } })
    const t = text(<Signin />)
    expect(t).toContain('First name')
    expect(t).toContain('Phone number')
    expect(text(<Welcome />)).toMatch(/Signed in as\s*ama@gmail\.com\s*\./)
    expect(text(<Welcome />)).toContain('Sign out')
  })
})
