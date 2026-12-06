// Questions and feedback go to the ChopPlan WhatsApp number. The message opens in WhatsApp,
// already written, and the student sends it from there: nothing is stored or sent by the app.
//
// The number is in the public page code (it has to be, to open WhatsApp). 0558086796 in
// international form, without the leading 0: Ghana is 233.
export const FEEDBACK_WHATSAPP = '233558086796'

export const TOPICS = ['A question', 'Something’s wrong', 'An idea']

const SCREEN_NAMES = {
  welcome: 'the welcome screen',
  budget: 'the budget screen',
  cooking: 'the cooking screen',
  avoid: 'the foods screen',
  week: 'my week',
  market: 'the market list',
}

export function feedbackText({ topic, message, from }) {
  const lines = [`ChopPlan: ${topic || 'Feedback'}`, '', message.trim()]
  if (SCREEN_NAMES[from]) lines.push('', `(Sent from ${SCREEN_NAMES[from]})`)
  return lines.join('\n')
}

export function feedbackUrl(fields) {
  return `https://wa.me/${FEEDBACK_WHATSAPP}?text=${encodeURIComponent(feedbackText(fields))}`
}
