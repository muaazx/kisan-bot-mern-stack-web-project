import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  _id: { type: String, default: 'ongoing' },
  lastSyncedAt: { type: Date, default: null },
  lastSyncStatus: { type: String, enum: ['never', 'success', 'partial', 'failed'], default: 'never' },
  recordsUpdated: { type: Number, default: 0 },
  lastError: { type: String, default: null },
  nextScheduledRun: { type: Date, default: null },
  published: [{ _id: false, sourceUrl: String, keys: [String] }],
}, { collection: 'scheme_meta', versionKey: false })

export default mongoose.model('SchemeMeta', schema)
