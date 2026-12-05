import { toPng } from 'html-to-image'
import { groupByStall, tripItems, DAY_FULL } from './plan/generatePlan.js'
import { cedisUp, itemPrice } from './format.js'

// The market list as plain text, for WhatsApp: every trip, then food bought on the day.
export function listText(plan) {
  const lines = [`My ChopPlan market list for Madina: GH¢${cedisUp(plan.marketTotal)}${plan.usedFallbackPrices ? ' (example prices)' : ''}`]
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

// Downloads a PNG of the list. Embeds the web font when the browser allows it, and falls back
// to the system font rather than failing.
export async function saveListImage(node) {
  const opts = { pixelRatio: 2, backgroundColor: '#FFFFFF', cacheBust: true }
  let url
  try {
    url = await toPng(node, opts)
  } catch {
    url = await toPng(node, { ...opts, skipFonts: true })
  }
  const a = document.createElement('a')
  a.href = url
  a.download = 'chopplan-market-list.png'
  document.body.appendChild(a)
  a.click()
  a.remove()
}
