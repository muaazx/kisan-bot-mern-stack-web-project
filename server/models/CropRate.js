import mongoose from 'mongoose'
import { categories, sourceName } from '../config/scraperSources.js'

const price = { type: Number, min: 0.01, default: null }
const schema = new mongoose.Schema({
  rowKey: { type: String, required: true, unique: true, match: /^[a-f0-9]{64}$/ },
  category: { type: String, required: true, enum: categories },
  cropName: { type: String, required: true, maxlength: 120 },
  variety: { type: String, default: null, maxlength: 160 },
  market: { type: String, required: true, maxlength: 120 },
  province: { type: String, default: 'Punjab' },
  unitPrimary: { type: String, default: '40 KG (1 Maund)' },
  pricePer40Kg: { type: Number, min: 0.01, required: true },
  pricePer100Kg: price,
  minPrice40Kg: price,
  maxPrice40Kg: price,
  changePercent: { type: Number, default: null },
  officialDate: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
  sourceName: { type: String, default: sourceName },
  sourceUrl: { type: String, required: true },
  scrapedAt: { type: Date, required: true },
}, { collection: 'crop_rates', versionKey: false })

schema.index({ category: 1, cropName: 1, market: 1 })
export default mongoose.model('CropRate', schema)
