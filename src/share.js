import { toPng } from 'html-to-image'
import { groupByStall } from './plan/generatePlan.js'
import { cedisUp, itemPrice } from './format.js'

// The market list as plain text, for WhatsApp.
export function listText(plan) {
  const lines = [`My ChopPlan market list for Madina: GH¢${cedisUp(plan.total)}${plan.usedFallbackPrices ? ' (example prices)' : ''}`]
  for (const g of groupByStall(plan.shoppingList)) {
    lines.push('', `*${g.name}*`)
    for (const it of g.items) lines.push(`- ${it.ingredient}, ${it.label}: ${itemPrice(it.cost)}`)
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
