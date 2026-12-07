import { toBlob } from 'html-to-image'
import { groupByStall, tripItems, DAY_FULL } from './plan/generatePlan.js'
import { cedisUp, itemPrice, marketName } from './format.js'

// The market list as plain text, for WhatsApp: every trip, then food bought on the day.
export function listText(plan) {
  const lines = [`My ChopPlan market list (${marketName(plan)}): GH¢${cedisUp(plan.marketTotal)}${plan.usedFallbackPrices ? ' (some prices are estimates)' : ''}`]
  const tabs = plan.trips.length > 1
  for (const t of plan.trips) {
    if (tabs) lines.push('', `*${t.day} trip: GH¢${cedisUp(t.total)}*`)
    for (const g of groupByStall(tripItems(plan, t.key))) {
      lines.push('', tabs ? `_${g.name}_` : `*${g.name}*`)
      for (const it of g.items) lines.push(`- ${it.words}: ${itemPrice(it.cost)}`)
    }
  }
  if (plan.dayBuys?.length) {
    lines.push('', '*Buy on the day you cook*')
    for (const b of plan.dayBuys) lines.push(`- ${DAY_FULL[b.day]}: ${b.words}, ${itemPrice(b.cost)}`)
  }
  return lines.join('\n')
}

export function whatsAppUrl(plan) {
  return 'https://wa.me/?text=' + encodeURIComponent(listText(plan))
}

const FILE_NAME = 'chopplan-market-list.png'

// Draws the list as a PNG file. Embeds the web font when the browser allows it, and falls back
// to the system font rather than failing.
export async function listImageFile(node) {
  const opts = { pixelRatio: 2, backgroundColor: '#FFFFFF', cacheBust: true }
  let blob
  try {
    blob = await toBlob(node, opts)
  } catch {
    blob = await toBlob(node, { ...opts, skipFonts: true })
  }
  if (!blob) throw new Error('No image')
  return new File([blob], FILE_NAME, { type: 'image/png' })
}

// Phones and tablets: a finger, not a mouse.
const isTouch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

// Saves the list picture.
//   Phones: the phone's own share sheet with the PNG attached ("Save image", WhatsApp...). A
//   data: link handed to the download manager fails on many Android phones, and iPhones ignore it.
//   If the phone has no share sheet for files (some in-app browsers), returns 'show' so the
//   screen shows the picture to press and hold.
//   Laptops: a normal download of a real file.
// Returns 'shared', 'cancelled', 'downloaded' or 'show'.
export async function saveListImage(file) {
  if (isTouch()) {
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'ChopPlan market list' })
        return 'shared'
      } catch (e) {
        if (e?.name === 'AbortError') return 'cancelled' // closed the share sheet
      }
    }
    return 'show'
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = FILE_NAME
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
  return 'downloaded'
}
