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
// delivery pilot (src/features/delivery)
import { watchSignIn } from './features/delivery/useDeliveryStore.js'
import { isDeliveryScreen } from './features/delivery/deliveryText.js'
import { DELIVERY_VIEWS } from './features/delivery/views.js'
import { useDeliveryAccess, CheckingAccess } from './features/delivery/guard.jsx'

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
  // Restore a saved sign-in (delivery only), and load delivery access after any sign-in.
  // Does nothing for people who never signed in.
  useEffect(() => {
    useAuthStore.getState().init()
    watchSignIn()
  }, [])
  const hasPlan = useStore((s) => !!s.plan)
  const needsPlan = (screen === 'week' || screen === 'market') && !hasPlan

  useEffect(() => {
    if (needsPlan) go('budget', { replace: true })
  }, [needsPlan])

  // delivery: only students with pilot access may open a delivery screen; anyone else goes
  // back to the market list.
  const deliveryRoute = isDeliveryScreen(screen)
  const access = useDeliveryAccess()
  const blocked = deliveryRoute && access === 'no'
  useEffect(() => {
    if (blocked) go('market', { replace: true })
  }, [blocked])

  useEffect(() => {
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [screen])

  const View = deliveryRoute
    ? access === 'yes' ? DELIVERY_VIEWS[screen] : CheckingAccess
    : VIEWS[needsPlan ? 'budget' : screen]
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
