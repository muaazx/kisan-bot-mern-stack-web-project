export const sourceName = 'Kisan Ka Pakistan'
export const categories = ['Crops', 'Pulses & Seeds', 'Spices']
const base = 'https://www.kisankapakistan.com.pk/prices/punjab-mandi/'

// Each page may include related commodities. Keep only the named Punjab products.
function page(category, slug, names, family = slug) {
  return { category, slug, names, family, enabled: true, url: base + slug }
}

export const scraperSources = [
  page('Crops', 'wheat', ['Wheat']),
  page('Crops', 'rice', ['Rice Basmati Super (New)', 'Rice Basmati Super (Old)', 'Rice Basmati Super']),
  page('Crops', 'paddy-basmati', ['Paddy Basmati'], 'rice'),
  page('Crops', 'cotton', ['Cotton', 'Cotton (Phutti)', 'Seed Cotton (Phutti)']),
  page('Crops', 'maize', ['Maize']),
  page('Crops', 'sugarcane', ['Sugarcane']),
  page('Pulses & Seeds', 'pulses', ['Gram White Bareek', 'Gram White Mota', 'Gram Black Bareek', 'Gram Black Mota']),
  page('Pulses & Seeds', 'moong', ['Moong', 'Moong Pulse Kori'], 'pulses'),
  page('Pulses & Seeds', 'masoor-pulse-local', ['Masoor Pulse Local'], 'pulses'),
  page('Spices', 'spices', ['Garlic (Local)', 'Garlic (China)', 'Garlic']),
  page('Spices', 'ginger-china', ['Ginger (China)', 'Ginger'], 'spices'),
  page('Spices', 'green-chilli', ['Green Chilli'], 'spices'),
  page('Spices', 'red-chilli-whole', ['Red Chilli Whole'], 'spices'),
]
