import mongoose from 'mongoose'
import { authority, schemeCategories } from '../config/schemeSources.js'

const requiredText = { type: String, required: true, trim: true }
const words = text => text.trim().split(/\s+/u).length
const schema = new mongoose.Schema({
  schemeKey: { ...requiredText, unique: true },
  srNo: { type: Number, required: true, min: 1 },
  title: requiredText,
  gestationPeriod: { type: String, default: null },
  category: { ...requiredText, enum: schemeCategories },
  authority: { type: String, default: authority },
  totalCostMillion: { type: Number, required: true, min: 0 },
  allocationMillion: { type: Number, required: true, min: 0 },
  allocationYear: requiredText,
  targets: { type: [String], validate: a => a.length > 0 },
  summary: requiredText,
  simpleTitle: requiredText,
  scope: { ...requiredText, validate: value => words(value) <= 18 },
  farmerBenefits: { type: [String], validate: a => a.length >= 2 && a.length <= 3 && a.every(s => s && words(s) < 12) },
  timeline: { type: String, default: null },
  sourceUrl: requiredText,
  scrapedAt: { type: Date, required: true },
}, { collection: 'gov_schemes', versionKey: false })

schema.index({ category: 1, srNo: 1 })
export default mongoose.model('GovScheme', schema)
