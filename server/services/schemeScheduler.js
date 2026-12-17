import cron from 'node-cron'
import GovScheme from '../models/GovScheme.js'
import { schemeScraper } from './schemeScraperService.js'

export function startSchemeScheduler(settings, service = schemeScraper, model = GovScheme) {
  if (settings.test) return () => {}
  let stopped = false
  async function run() {
    try {
      const result = await service.sync()
      if (result) console.info('Schemes sync', result.lastSyncStatus, result.recordsUpdated)
    } catch {
      console.warn('Schemes sync could not reach storage.')
    }
  }

  const task = cron.schedule(settings.cron, run, { timezone: settings.timezone, noOverlap: true })
  async function initialize() {
    await model.init()
    await service.setSchedule(() => task.getNextRun())
    if (!await model.exists({ simpleTitle: { $exists: true } }) && !stopped) await run()
  }
  void initialize().catch(() => console.warn('Schemes scheduler initialization failed.'))
  return () => {
    stopped = true
    task.destroy()
  }
}
