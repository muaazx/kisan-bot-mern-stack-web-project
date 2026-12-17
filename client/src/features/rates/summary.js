const groups = [
  ['Wheat', /^wheat\b/i], ['Basmati Rice', /^(?:rice basmati|basmati rice)\b/i],
  ['Cotton', /^(?:seed )?cotton\b/i], ['Garlic', /^garlic\b/i],
]

export function commodityAverages(rows) {
  return groups.map(([name, pattern]) => {
    const prices = rows.filter(row => pattern.test(row.cropName) && Number.isFinite(row.pricePer40Kg))
    const total = prices.reduce((sum, row) => sum + row.pricePer40Kg, 0)
    return { name, count: prices.length, average: prices.length ? Math.round(total / prices.length) : null }
  })
}
