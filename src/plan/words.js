// Market amounts the way a student says them: "6 tomatoes", "4 cups of rice",
// "1 small heap of fresh pepper", "2 sachets of tomato paste". Never grams or kilos.
//
// unitWords(count, smallUnit, ingredient)
//   count      how many small units to buy
//   smallUnit  the sheet's "Students buy it as", e.g. "1 cup (about 250 g)", "1 tomato (about 80 g)",
//              "2 pieces (about 300 g)", "1 heap of 5 (about 250 g)"
//   ingredient the sheet's ingredient name, e.g. "Rice", "Fresh tomatoes"

// Brand names keep their capital letter.
const PROPER = new Set(['milo', 'indomie'])

// Units that name the item itself rather than a container: "1 finger" of plantain is "1 plantain".
const ITEM_UNITS = new Set(['finger'])

const IRREGULAR = { loaf: 'loaves', fish: 'fish', piece: 'pieces', tomato: 'tomatoes', potato: 'potatoes' }

export function plural(word) {
  const w = word.toLowerCase()
  if (IRREGULAR[w]) return IRREGULAR[w]
  if (/(s|x|z|ch|sh)$/.test(w)) return w + 'es'
  if (/[^aeiou]y$/.test(w)) return w.slice(0, -1) + 'ies'
  return w + 's'
}

export function singular(word) {
  const w = word.toLowerCase()
  if (w.endsWith('fish')) return w
  if (w.endsWith('oes')) return w.slice(0, -2)
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (/(ches|shes|xes)$/.test(w)) return w.slice(0, -2)
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

// Plural of the last word only: "small bottle" -> "small bottles", "green pepper" -> "green peppers".
const pluralPhrase = (phrase) => {
  const words = phrase.split(' ')
  words[words.length - 1] = plural(words[words.length - 1])
  return words.join(' ')
}

const lowerName = (name) =>
  name
    .split(' ')
    .map((w) => (PROPER.has(w.toLowerCase()) ? w : w.toLowerCase()))
    .join(' ')

// "1 cup (about 250 g)" -> { per: 1, unit: 'cup' }; "2 pieces (about 300 g)" -> { per: 2, unit: 'piece' };
// "1 heap of 5 (about 250 g)" -> { per: 1, unit: 'heap' }
export function parseSmallUnit(smallUnit) {
  let s = (smallUnit || '').replace(/\(.*?\)/g, '').trim().toLowerCase()
  let per = 1
  const lead = s.match(/^(\d+(?:\.\d+)?)\s+(.*)$/)
  if (lead) {
    per = Number(lead[1])
    s = lead[2]
  }
  s = s.replace(/\s+of\s+\d+.*$/, '').trim()
  if (per !== 1) s = singular(s)
  return { per, unit: s }
}

export function unitWords(count, smallUnit, ingredient) {
  const { per, unit } = parseSmallUnit(smallUnit)
  const n = count * per
  const name = lowerName(ingredient)
  const nameOne = singular(name.split(' ').pop())
  const unitWordsList = unit.split(' ')
  const lastUnitWord = unitWordsList[unitWordsList.length - 1]

  // The unit is the item itself: "1 tomato", "1 egg", "1 cube", "1 small fish", "1 finger".
  const isItem = unit && (lastUnitWord === nameOne || ITEM_UNITS.has(lastUnitWord))
  if (isItem) {
    // Keep describing words from the unit ("small") and from the name ("seasoning", "ripe"),
    // but drop "fresh": people say "6 tomatoes", not "6 fresh tomatoes".
    const sizeWords = ITEM_UNITS.has(lastUnitWord) ? [] : unitWordsList.slice(0, -1)
    const nameWords = name.split(' ')
    nameWords[nameWords.length - 1] = nameOne
    const described = nameWords.filter((w, i) => !(i === 0 && w === 'fresh' && nameWords.length > 1))
    const phrase = [...sizeWords.filter((w) => !described.includes(w)), ...described].join(' ')
    return `${n} ${n === 1 ? phrase : pluralPhrase(phrase)}`
  }

  if (!unit) return `${n} ${name}`
  return `${n} ${n === 1 ? unit : pluralPhrase(unit)} of ${name}`
}
