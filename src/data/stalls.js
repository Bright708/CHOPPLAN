// Which Madina stall sells each ingredient. Order of STALLS is the order on the market list.
// "Meat" only shows when the plan needs it. A new ingredient not listed here lands in the
// Grains stall (dry provisions), so add it here when you add it to the sheet.
export const STALLS = [
  { name: 'Grains stall', color: '#FFD23F' },
  { name: 'Vegetable stall', color: '#3E9B5F' },
  { name: 'Fish and eggs', color: '#EF4130' },
  { name: 'Meat', color: '#9C3B2E' },
  { name: 'Oil and spice', color: '#B5487F' },
]

export const DEFAULT_STALL = 'Grains stall'

export const stallOf = {
  // Grains and dry provisions
  'Rice': 'Grains stall',
  'Spaghetti': 'Grains stall',
  'Gari': 'Grains stall',
  'Yam': 'Grains stall',
  'Black-eyed beans': 'Grains stall',
  'Indomie': 'Grains stall',
  'Corn dough': 'Grains stall',
  'Cassava dough': 'Grains stall',
  'Kenkey': 'Grains stall',
  'Konkonte flour': 'Grains stall',
  'Tom brown': 'Grains stall',
  'Oats': 'Grains stall',
  'Millet flour': 'Grains stall',
  'Cornflakes': 'Grains stall',
  'Bread': 'Grains stall',
  'Groundnuts': 'Grains stall',
  'Groundnut paste': 'Grains stall',
  'Sugar': 'Grains stall',
  'Milk powder': 'Grains stall',
  'Milo': 'Grains stall',
  'Margarine': 'Grains stall',
  // Vegetables
  'Fresh tomatoes': 'Vegetable stall',
  'Onions': 'Vegetable stall',
  'Fresh pepper': 'Vegetable stall',
  'Green pepper': 'Vegetable stall',
  'Spring onions': 'Vegetable stall',
  'Carrots': 'Vegetable stall',
  'Kontomire': 'Vegetable stall',
  'Garden eggs': 'Vegetable stall',
  'Okro': 'Vegetable stall',
  'Ripe plantain': 'Vegetable stall',
  'Unripe plantain': 'Vegetable stall',
  'Mixed vegetables': 'Vegetable stall',
  'Waakye leaves': 'Vegetable stall',
  // Fish and eggs
  'Eggs': 'Fish and eggs',
  'Smoked fish': 'Fish and eggs',
  'Fresh fish': 'Fish and eggs',
  'Sardines': 'Fish and eggs',
  'Agushie (egusi)': 'Fish and eggs',
  // Meat
  'Chicken': 'Meat',
  'Corned beef': 'Meat',
  // Oil and spice
  'Vegetable oil': 'Oil and spice',
  'Palm oil': 'Oil and spice',
  'Tomato paste': 'Oil and spice',
  'Seasoning cube': 'Oil and spice',
  'Shito': 'Oil and spice',
}
