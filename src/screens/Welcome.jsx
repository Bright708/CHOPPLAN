import { useState } from 'react'
import Bowl from '../components/Bowl.jsx'
import Logo from '../components/Logo.jsx'
import { PrimaryButton } from '../components/ui.jsx'
import { go, openFeedback, openPrices, openSignin } from '../router.js'
import { optOut, optedOut } from '../lib/track.js'
import { useAuthStore } from '../store/useAuthStore.js'

export default function Welcome() {
  const [notCounted, setNotCounted] = useState(optedOut)
  // Only for people who signed in for delivery. Signing out keeps their plan and market list.
  const signedInAs = useAuthStore((s) => (s.status === 'signedIn' ? s.session?.user?.email || 'your account' : null))
  const signOut = useAuthStore((s) => s.signOut)
  const signedOut = useAuthStore((s) => s.status === 'signedOut')
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="welcome-top flex flex-none flex-col rounded-b-[44px] bg-yellow px-6 pt-[26px]">
        <div className="flex items-center justify-between">
          <Logo className="text-[24px]" />
          <span className="text-[14px] font-semibold">for Legon students</span>
        </div>
        <Bowl
          label="An enamel market bowl full of tomatoes, eggs, plantain, onion and pepper"
          className="welcome-bowl -mb-[18px] mt-auto block flex-none self-center"
        />
      </div>

      <div className="flex flex-1 flex-col px-6 pb-8 pt-[30px]">
        <h1 className="text-[38px] font-extrabold leading-[1.02] tracking-tightest">A week of food that fits your money.</h1>
        <p className="mt-3.5 text-[17px] leading-[1.45] text-green-soft">
          Tell us your budget. We plan meals you can cook on one burner, and the shopping list for your market.
        </p>
        <PrimaryButton className="mt-auto" onClick={() => go('budget')}>Plan my week</PrimaryButton>
        <p className="mt-3 text-center text-[14px] text-green-soft">Free, and no sign-up</p>
        <button type="button" onClick={openFeedback} className="mx-auto mt-1 min-h-11 px-3 text-[14px] font-semibold text-green underline underline-offset-2">Questions or ideas? Message us</button>
        <button type="button" onClick={openPrices} className="mx-auto min-h-11 px-3 text-[14px] font-semibold text-green underline underline-offset-2">Bought food this week? Tell us what you paid</button>
        {signedInAs ? (
          <p className="mt-1 text-center text-[14px] text-green-soft">
            Signed in as {signedInAs}.{' '}
            <button type="button" onClick={signOut} className="min-h-11 px-1 font-semibold text-green underline underline-offset-2">
              Sign out
            </button>
          </p>
        ) : signedOut ? (
          <button type="button" onClick={openSignin} className="mx-auto min-h-11 px-3 text-[14px] font-semibold text-green underline underline-offset-2">
            Sign in
          </button>
        ) : null}
        <p className="mt-2 text-center text-[13px] leading-[1.4] text-green-soft" aria-live="polite">
          We count visits anonymously to improve ChopPlan. No names, no sign-up.{' '}
          {notCounted ? (
            'Your visits are not counted.'
          ) : (
            <button
              type="button"
              onClick={() => {
                optOut()
                setNotCounted(true)
              }}
              className="font-semibold underline underline-offset-2"
            >
              Don&rsquo;t count my visits
            </button>
          )}
        </p>
      </div>
    </div>
  )
}
