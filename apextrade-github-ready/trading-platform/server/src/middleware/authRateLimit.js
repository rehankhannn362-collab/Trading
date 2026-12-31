const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_KEYS = 10_000;

export function createAuthRateLimit({
  limit,
  windowMs = DEFAULT_WINDOW_MS,
  now = () => Date.now(),
  maxKeys = DEFAULT_MAX_KEYS,
  keyGenerator = req => req.ip || req.socket?.remoteAddress || 'unknown'
} = {}) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('Rate limit must be a positive integer');
  }
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError('Rate-limit window must be a positive number of milliseconds');
  }
  if (!Number.isInteger(maxKeys) || maxKeys < 1) {
    throw new RangeError('Maximum rate-limit keys must be a positive integer');
  }

  const buckets = new Map();

  return function authRateLimit(req, res, next) {
    const timestamp = now();
    const key = String(keyGenerator(req) || 'unknown');
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= timestamp) {
      // Expired entries are removed so abandoned IPs do not accumulate forever.
      for (const [storedKey, storedBucket] of buckets) {
        if (storedBucket.resetAt <= timestamp) buckets.delete(storedKey);
      }
      if (buckets.size >= maxKeys) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }
      bucket = { count: 0, resetAt: timestamp + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, limit - bucket.count);
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - timestamp) / 1000));

    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > limit) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        success: false,
        error: 'Too many authentication attempts. Please try again later.',
        code: 'RATE_LIMITED'
      });
    }

    return next();
  };
}
