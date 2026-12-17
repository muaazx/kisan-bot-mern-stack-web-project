export function healthController(checkDatabase) {
  return async (req, res) => {
    const database = await checkDatabase()
    const ready = database === 'connected'
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'degraded',
      uptime: Math.floor(process.uptime()),
      database,
    })
  }
}
