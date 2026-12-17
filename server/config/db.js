import mongoose from 'mongoose'
import { Resolver } from 'node:dns/promises'

// Let model initialization wait for the first connection, but bound queued queries.
mongoose.set('bufferTimeoutMS', 1500)

export async function databaseStatus(connection = mongoose.connection) {
  const { readyState, db } = connection
  if (readyState === 2) return 'connecting'
  if (readyState === 3) return 'disconnecting'
  if (readyState !== 1 || !db) return 'disconnected'

  try {
    await db.command({ ping: 1 }, { timeoutMS: 2000 })
    return 'connected'
  } catch {
    return 'disconnected'
  }
}

// Opt in only on networks where SRV works but Atlas TXT queries time out.
// Keep seed discovery dynamic, TLS mandatory and credentials inside the driver.
export async function connectOnce({ uri, atlasSrvOnly }) {
  const options = { serverSelectionTimeoutMS: 8000 }
  if (atlasSrvOnly && uri.startsWith('mongodb+srv://')) {
    const host = new mongoose.mongo.MongoClient(uri).options.srvHost
    if (!host?.endsWith('.mongodb.net')) throw new Error('Expected an Atlas hostname')
    const suffix = host.slice(host.indexOf('.'))
    const resolver = new Resolver({ timeout: 3000, tries: 2 })
    const nodes = await resolver.resolveSrv('_mongodb._tcp.' + host)
    if (!nodes.length || nodes.some(({ name }) => !/^[a-z0-9.-]+$/i.test(name) || !name.endsWith(suffix))) {
      throw new Error('Unexpected Atlas seed records')
    }
    const seeds = nodes.map(({ name, port }) => name + ':' + port).join(',')
    uri = uri.replace('mongodb+srv://', 'mongodb://').replace('@' + host + '/', '@' + seeds + '/')
    options.tls = true
    options.authSource = 'admin'
  }
  await mongoose.connect(uri, options)
}

export function connectDatabase(config) {
  let timer
  let closing = false
  let available = false
  const connection = mongoose.connection
  connection.on('connected', () => {
    available = true
    console.info('MongoDB connected')
  })
  connection.on('disconnected', () => {
    if (available && !closing) console.warn('MongoDB disconnected')
    available = false
  })
  connection.on('error', () => {
    if (available && !closing) console.warn('MongoDB connection error')
  })

  // The driver handles reconnects after the first successful connection.
  async function connect() {
    try {
      await connectOnce(config)
      if (closing) await mongoose.disconnect()
    } catch {
      if (closing) return
      if (!timer) console.warn('MongoDB unavailable. Retrying every 10 seconds.')
      timer = setTimeout(connect, 10_000)
    }
  }

  void connect()
  return async function disconnect() {
    closing = true
    clearTimeout(timer)
    await mongoose.disconnect()
  }
}
