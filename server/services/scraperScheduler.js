import cron from 'node-cron'
import CropRate from '../models/CropRate.js'
import { scraper } from './scraperService.js'

export function startScheduler(settings, service = scraper, model = CropRate) {
  if (settings.test) return () => {}
  let task
  let stopped = false

  async function run() {
    try {
      const result = await service.sync()
      if (result) console.info('Rates sync', result.lastSyncStatus, result.recordsUpdated)
    } catch {
      console.warn('Rates sync could not reach storage.')
    }
  }

  async function initialize() {
    await model.init()
    if (stopped) return
    if (settings.enabled) {
      task = cron.schedule(settings.cron, run, { timezone: settings.timezone, noOverlap: true })
    }
    await service.setSchedule(() => task?.getNextRun() ?? null)
    if (task && !await model.exists({}) && !stopped) void run()
  }

  void initialize().catch(() => console.warn('Rates scheduler initialization failed.'))
  return () => {
    stopped = true
    task?.destroy()
  }
}
