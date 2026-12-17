import { randomBytes, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import session from 'express-session'
import bcrypt from 'bcryptjs'

export const credentials = { username: randomUUID(), password: randomBytes(27).toString('base64') }
const passwordHash = bcrypt.hashSync(credentials.password, 12)

export function testAuth() {
  return {
    store: new session.MemoryStore(),
    findOwner: async username => username === credentials.username ? { username, passwordHash } : null,
  }
}

export function login(url, data = credentials, cookie = '') {
  return fetch(new URL('/api/auth/login', url), {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https', Cookie: cookie },
    body: JSON.stringify(data),
  })
}

export async function ownerCookie(url) {
  const response = await login(url)
  assert.equal(response.status, 200)
  return response.headers.get('Set-Cookie').split(';')[0]
}
