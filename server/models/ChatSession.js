import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true },
  locationContext: { type: String, default: null, maxlength: 240 },
  nextSequence: { type: Number, default: 1, min: 1 },
}, { timestamps: true, versionKey: false, collection: 'chat_sessions' })

export default mongoose.model('ChatSession', schema)
