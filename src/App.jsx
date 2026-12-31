import { useEffect } from 'react'
import { Analytics } from '@vercel/analytics/react'
import { useScreen, go } from './router.js'
import { useStore } from './store/useStore.js'
import { useData } from './data/useData.js'
import { trackOpen, optedOut } from './lib/track.js'
import Welcome from './screens/Welcome.jsx'
import Budget from './screens/Budget.jsx'
import Cooking from './screens/Cooking.jsx'
import Avoid from './screens/Avoid.jsx'
import Week from './screens/Week.jsx'
import Market from './screens/Market.jsx'
import Feedback from './screens/Feedback.jsx'
import PriceSurvey from './screens/PriceSurvey.jsx'
import Signin from './screens/Signin.jsx'
import { useAuthStore } from './store/useAuthStore.js'

// Vercel Web Analytics sends nothing for a student who chose "Don't count my visits".
const dropIfOptedOut = (event) => (optedOut() ? null : event)

const VIEWS = { welcome: Welcome, budget: Budget, cooking: Cooking, avoid: Avoid, week: Week, market: Market, feedback: Feedback, prices: PriceSurvey, signin: Signin }

export default function App() {
  const screen = useScreen()
  const load = useData((s) => s.load)

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    trackOpen()
  }, [])
  // Restore a saved sign-in (delivery only). Does nothing for people who never signed in.
  useEffect(() => {
    useAuthStore.getState().init()
  }, [])
  const hasPlan = useStore((s) => !!s.plan)
  const needsPlan = (screen === 'week' || screen === 'market') && !hasPlan

  useEffect(() => {
    if (needsPlan) go('budget', { replace: true })
  }, [needsPlan])

  useEffect(() => {
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [screen])

  const View = VIEWS[needsPlan ? 'budget' : screen]
  return (
    <div className="app-shell">
      <main id="main" tabIndex={-1} className="frame outline-none">
        <View />
      </main>
      {/* Visitor counts. The app routes with #/screen, which the script would not see on its
          own, so each screen is reported as its own page. */}
      <Analytics route={'/' + screen} path={'/' + screen} beforeSend={dropIfOptedOut} />
    </div>
  )
}
