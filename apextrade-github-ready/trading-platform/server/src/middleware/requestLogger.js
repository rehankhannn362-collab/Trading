import { randomUUID } from 'node:crypto';

export function createRequestLogger({ logger, metrics, now = () => process.hrtime.bigint(), createId = randomUUID } = {}) {
  if (!logger || typeof logger.info !== 'function') {
    throw new TypeError('A logger with an info method is required');
  }

  return (req, res, next) => {
    const requestId = createId();
    const startedAt = now();
    req.requestId = requestId;
    res.setHeader('X-Request-ID', requestId);
    const trackMetrics = req.path !== '/metrics';
    if (trackMetrics) metrics?.beginRequest();

    res.on('finish', () => {
      const durationMs = Number(now() - startedAt) / 1e6;
      const routePath = typeof req.route?.path === 'string' ? req.route.path : 'unmatched';
      const route = `${req.baseUrl || ''}${routePath}`;
      const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'].includes(req.method)
        ? req.method
        : 'OTHER';

      if (trackMetrics) metrics?.observeRequest({
        method,
        route,
        statusCode: res.statusCode,
        durationMs
      });

      logger.info('http_request_completed', {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100
      });
    });

    next();
  };
}
