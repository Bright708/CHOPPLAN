import { useEffect } from 'react'
import { useScreen, go } from './router.js'
import { useStore } from './store/useStore.js'
import { useData } from './data/useData.js'
import Welcome from './screens/Welcome.jsx'
import Budget from './screens/Budget.jsx'
import Cooking from './screens/Cooking.jsx'
import Avoid from './screens/Avoid.jsx'
import Week from './screens/Week.jsx'
import Market from './screens/Market.jsx'
import Feedback from './screens/Feedback.jsx'

const VIEWS = { welcome: Welcome, budget: Budget, cooking: Cooking, avoid: Avoid, week: Week, market: Market, feedback: Feedback }

export default function App() {
  const screen = useScreen()
  const load = useData((s) => s.load)

  useEffect(() => {
    load()
  }, [load])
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
    </div>
  )
}
