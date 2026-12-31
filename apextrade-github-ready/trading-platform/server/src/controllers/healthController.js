export function createHealthController({ database, uptime = () => process.uptime(), now = () => Date.now() } = {}) {
  if (!database || typeof database.prepare !== 'function') {
    throw new TypeError('An SQLite database connection is required');
  }

  return {
    getLiveness: (req, res) => {
      res.status(200).json({
        status: 'ok',
        uptime: uptime(),
        timestamp: now()
      });
    },

    getReadiness: (req, res) => {
      try {
        database.prepare('SELECT 1').get();
        return res.status(200).json({
          status: 'ok',
          database: 'ok',
          timestamp: now()
        });
      } catch {
        return res.status(503).json({
          status: 'error',
          database: 'unavailable',
          timestamp: now()
        });
      }
    }
  };
}
