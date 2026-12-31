import { randomUUID } from 'node:crypto';

export function createRequestLogger({ logger, now = () => process.hrtime.bigint(), createId = randomUUID } = {}) {
  if (!logger || typeof logger.info !== 'function') {
    throw new TypeError('A logger with an info method is required');
  }

  return (req, res, next) => {
    const requestId = createId();
    const startedAt = now();
    req.requestId = requestId;
    res.setHeader('X-Request-ID', requestId);

    res.on('finish', () => {
      const durationMs = Number(now() - startedAt) / 1e6;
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
