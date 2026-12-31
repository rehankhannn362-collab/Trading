export function createErrorHandler({ logger } = {}) {
  if (!logger || typeof logger.error !== 'function') {
    throw new TypeError('A logger with an error method is required');
  }

  return (error, req, res, next) => {
    if (res.headersSent) return next(error);

    const statusCode = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
      ? error.status
      : 500;

    logger.error('http_request_failed', {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      statusCode,
      errorName: typeof error.name === 'string' ? error.name : 'Error'
    });

    res.status(statusCode).json({
      error: statusCode >= 500 ? 'Internal server error' : 'Request failed',
      requestId: req.requestId
    });
  };
}
