import mongoose from 'mongoose'

const limits = mongoose.model('GeminiBudget', new mongoose.Schema({
  _id: String,
  day: String,
  used: Number,
  recent: [{ _id: false, at: Number, tokens: Number }],
}, { collection: 'quota_state', versionKey: false }))

// Reserve before generation. A byte-based upper estimate avoids a second API call.
export async function reserveBudget({ rpm, tpm, rpd }, tokens) {
  const now = Date.now()
  const day = new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
  const recent = { $filter: {
    input: { $ifNull: ['$recent', []] }, as: 'entry', cond: { $gt: ['$$entry.at', now - 60_000] },
  } }
  const used = { $cond: [{ $eq: ['$day', day] }, '$used', 0] }
  const allowed = { $and: [
    { $lt: [used, rpd] },
    { $lt: [{ $size: recent }, rpm] },
    { $lte: [{ $sum: { $map: { input: recent, as: 'entry', in: '$$entry.tokens' } } }, tpm - tokens] },
  ] }
  const id = 'gemini'
  await limits.updateOne({ _id: id }, { $setOnInsert: { recent: [], used: 0 } }, { upsert: true })
  const reservation = await limits.findOneAndUpdate({ _id: id, $expr: allowed }, [
    { $set: { day, used: { $add: [used, 1] }, recent: { $concatArrays: [recent, [{ at: now, tokens }]] } } },
  ], { updatePipeline: true })
  return Boolean(reservation)
}
