import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 80 },
  passwordHash: { type: String, required: true, select: false },
  // The unique, single-valued role also prevents concurrent seeds creating two owners.
  role: { type: String, required: true, enum: ['owner'], default: 'owner', unique: true },
}, { timestamps: true, collection: 'users' })

export const User = mongoose.model('User', schema)

export function normalizeUsername(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}
