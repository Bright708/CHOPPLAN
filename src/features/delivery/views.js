// Delivery screens and their components. Add a screen here and its name to DELIVERY_SCREENS in
// deliveryText.js; App.jsx guards every one of them.
import ReviewOrder from './ReviewOrder.jsx'
import OrderPlaceholder from './OrderPlaceholder.jsx'

export const DELIVERY_VIEWS = {
  'delivery/order': ReviewOrder,
  'delivery/pay': OrderPlaceholder, // until the pay page (artboard 3)
  'delivery/status': OrderPlaceholder, // until the status page (artboard 4)
}
