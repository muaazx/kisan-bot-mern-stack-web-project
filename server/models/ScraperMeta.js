import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  _id: { type: String, default: 'rates' },
  lastSyncedAt: { type: Date, default: null },
  lastAttemptAt: { type: Date, default: null },
  lastSyncStatus: { type: String, enum: ['never', 'success', 'partial', 'failed'], default: 'never' },
  recordsUpdated: { type: Number, min: 0, default: 0 },
  lastError: { type: String, default: null },
  nextScheduledRun: { type: Date, default: null },
}, { collection: 'scraper_meta', versionKey: false })

export default mongoose.model('ScraperMeta', schema)
