import mongoose from 'mongoose'

const embedded = fields => new mongoose.Schema(fields, { _id: false })
const schema = new mongoose.Schema({
  sessionId: { type: String, required: true },
  sequence: { type: Number, required: true, min: 1 },
  role: { type: String, required: true, enum: ['user', 'assistant'] },
  inputType: { type: String, required: true, enum: ['text', 'voice', 'image'] },
  text: { type: String, required: true, trim: true },
  mediaMeta: {
    type: embedded({
      mimeType: String,
      sizeBytes: Number,
      durationSec: Number,
      caption: String,
    }),
    default: null,
  },
  tokenUsage: {
    type: embedded({ promptTokens: Number, outputTokens: Number, totalTokens: Number }),
    default: null,
  },
  createdAt: { type: Date, default: Date.now },
}, { collection: 'chat_messages', versionKey: false })

schema.index({ sessionId: 1, sequence: 1 }, { unique: true })
export default mongoose.model('ChatMessage', schema)
