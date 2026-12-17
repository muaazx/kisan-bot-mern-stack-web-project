import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import { connectOnce } from '../config/db.js'
import { loadEnv } from '../config/env.js'
import { User, normalizeUsername } from '../models/User.js'

export function ownerCredentials(env) {
  const username = normalizeUsername(env.OWNER_USERNAME)
  const password = env.OWNER_PASSWORD
  if (!/^[\p{L}\p{M}\p{N}._@+-]{3,80}$/u.test(username)) {
    throw new Error('Set OWNER_USERNAME to a name of 3–80 characters without spaces.')
  }
  if (!password || password.trim() !== password || [...password].length < 14 ||
      bcrypt.truncates(password) || new Set(password.toLowerCase()).size < 8 ||
      password.toLowerCase().includes(username) || /password|qwerty|123456|abcdef/i.test(password) ||
      !/\p{L}/u.test(password) || !/[^\p{L}\p{M}\s]/u.test(password)) {
    throw new Error('Use a unique OWNER_PASSWORD with 14+ characters, letters and numbers or symbols (72 bytes maximum).')
  }
  return { username, password }
}

async function seed() {
  const config = loadEnv()
  let credentials
  try {
    credentials = ownerCredentials(process.env)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
    return
  }
  await connectOnce(config)
  if (mongoose.connection.name !== 'agrisol') throw new Error('Wrong database')
  await User.init()
  const passwordHash = await bcrypt.hash(credentials.password, 12)
  await User.findOneAndUpdate({ role: 'owner' }, {
    $set: { username: credentials.username, passwordHash },
  }, { runValidators: true, upsert: true })
  // This database has only one account. Re-seeding also revokes its previous sessions.
  await mongoose.connection.collection('sessions').deleteMany({ 'session.role': 'owner' })
  console.info('Owner saved. Previous sessions revoked.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await seed()
  } catch {
    console.error('Owner setup failed. Check configuration, database access and the agrisol database name.')
    process.exitCode = 1
  } finally {
    await mongoose.disconnect()
  }
}
