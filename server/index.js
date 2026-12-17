import { createApp } from './app.js'
import { loadEnv } from './config/env.js'
import { connectDatabase } from './config/db.js'
import { startScheduler } from './services/scraperScheduler.js'
import { startSchemeScheduler } from './services/schemeScheduler.js'
import mongoose from 'mongoose'

function start() {
  const config = loadEnv()
  const app = createApp(config)
  const server = app.listen(config.port, () => {
    console.info('AgriSol API listening on port', config.port)
  })
  let stopScheduler
  let stopSchemes
  mongoose.connection.once('connected', () => {
    stopScheduler = startScheduler(config.scraper)
    stopSchemes = startSchemeScheduler(config.schemes)
  })
  const disconnect = connectDatabase(config)

  async function shutdown() {
    stopScheduler?.()
    stopSchemes?.()
    server.close()
    await disconnect()
  }

  server.once('error', error => {
    console.error('HTTP server failed', error.code)
    process.exitCode = 1
    void shutdown()
  })
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

try {
  start()
} catch (error) {
  console.error('Startup failed.', error.message)
  process.exitCode = 1
}
