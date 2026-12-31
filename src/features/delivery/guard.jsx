import { Spinner } from '../../components/ui.jsx'
import { useAuthStore } from '../../store/useAuthStore.js'
import { useDeliveryStore } from './useDeliveryStore.js'
import { accessState } from './deliveryText.js'

// 'checking', 'yes' or 'no': may this student open a delivery screen?
export function useDeliveryAccess() {
  const authStatus = useAuthStore((s) => s.status)
  const status = useDeliveryStore((s) => s.status)
  const hasAccess = useDeliveryStore((s) => s.hasAccess)
  return accessState(authStatus, { status, hasAccess })
}

// Shown on a delivery screen while sign-in and access are still being checked.
export function CheckingAccess() {
  return (
    <div className="flex flex-1 items-center justify-center" role="status" aria-label="Loading">
      <Spinner />
    </div>
  )
}
