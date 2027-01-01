// The review page's delivery details: checking them, and remembering hall, room and phone on
// this phone so the next order is quicker. Cleared when the student signs out.
import { HALLS, OTHER } from './halls.ts'
import { orderPhone, localPhone } from './deliveryText.js'

export const DETAILS_KEY = 'chopplan-delivery-details'

export const DETAIL_ERRORS = {
  hall: 'Choose your hall or hostel.',
  hallOther: 'Type the name of your hall or hostel.',
  room: 'Enter your room or block.',
  phone: 'Enter a Ghana number: 10 digits starting with 0, like 024 123 4567.',
  slot: 'Choose a delivery time.',
}

// form: { hall, hallOther, room, phone, slot } as typed.
// Returns { ok: true, value: { hall, room, phone, slot } } ready for place_delivery_order,
// or { ok: false, errors: { field: key of DETAIL_ERRORS } }.
export function checkDetails(form) {
  const errors = {}
  const hall = form.hall === OTHER ? (form.hallOther || '').trim().replace(/\s+/g, ' ') : form.hall
  if (!form.hall) errors.hall = 'hall'
  else if (form.hall === OTHER && !hall) errors.hallOther = 'hallOther'
  else if (hall.length > 60) errors.hallOther = 'hallOther'
  const room = (form.room || '').trim().replace(/\s+/g, ' ')
  if (!room || room.length > 20) errors.room = 'room'
  const phone = orderPhone(form.phone)
  if (!phone) errors.phone = 'phone'
  if (form.slot !== '12-3' && form.slot !== '3-6') errors.slot = 'slot'
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, value: { hall, room, phone, slot: form.slot } }
}

const storage = () => {
  try {
    return globalThis.localStorage || null
  } catch {
    return null // private mode
  }
}

// The form to start from: what was saved last time, else the phone from their profile.
export function startingDetails(profilePhone = '') {
  const blank = { hall: '', hallOther: '', room: '', phone: localPhone(profilePhone), slot: '12-3' }
  try {
    const saved = JSON.parse(storage()?.getItem(DETAILS_KEY) || 'null')
    if (!saved || typeof saved !== 'object') return blank
    const known = HALLS.includes(saved.hall)
    return {
      ...blank,
      hall: saved.hall ? (known ? saved.hall : OTHER) : '',
      hallOther: saved.hall && !known ? String(saved.hall).slice(0, 60) : '',
      room: typeof saved.room === 'string' ? saved.room.slice(0, 20) : '',
      phone: saved.phone ? localPhone(saved.phone) : blank.phone,
    }
  } catch {
    return blank
  }
}

// After an order goes in: remember hall, room and phone (not the time, or anything else).
export function rememberDetails({ hall, room, phone }) {
  try {
    storage()?.setItem(DETAILS_KEY, JSON.stringify({ hall, room, phone }))
  } catch {
    // full or private: they type it again next time
  }
}

export function forgetDetails() {
  try {
    storage()?.removeItem(DETAILS_KEY)
  } catch {
    // nothing saved
  }
}
