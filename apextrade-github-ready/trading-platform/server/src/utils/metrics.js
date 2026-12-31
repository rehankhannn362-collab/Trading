const DEFAULT_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];

function escapeLabel(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function labels(values) {
  return Object.entries(values)
    .map(([key, value]) => `${key}="${escapeLabel(value)}"`)
    .join(',');
}

export function createMetrics({ buckets = DEFAULT_BUCKETS, uptime = () => process.uptime(), memoryUsage = () => process.memoryUsage() } = {}) {
  const sortedBuckets = [...buckets].sort((a, b) => a - b);
  const requests = new Map();
  const durations = new Map();
  let activeRequests = 0;

  return {
    beginRequest() {
      activeRequests += 1;
    },

    observeRequest({ method, route, statusCode, durationMs }) {
      activeRequests = Math.max(0, activeRequests - 1);
      const key = JSON.stringify([method, route, String(statusCode)]);
      requests.set(key, (requests.get(key) || 0) + 1);

      const durationSeconds = Math.max(0, durationMs / 1000);
      const histogram = durations.get(JSON.stringify([method, route])) || {
        count: 0,
        sum: 0,
        buckets: sortedBuckets.map(() => 0)
      };
      histogram.count += 1;
      histogram.sum += durationSeconds;
      sortedBuckets.forEach((bound, index) => {
        if (durationSeconds <= bound) histogram.buckets[index] += 1;
      });
      durations.set(JSON.stringify([method, route]), histogram);
    },

    render() {
      const lines = [
        '# HELP apextrade_http_requests_total Completed HTTP requests.',
        '# TYPE apextrade_http_requests_total counter'
      ];
      for (const [key, value] of requests) {
        const [method, route, statusCode] = JSON.parse(key);
        lines.push(`apextrade_http_requests_total{${labels({ method, route, status_code: statusCode })}} ${value}`);
      }

      lines.push(
        '# HELP apextrade_http_request_duration_seconds HTTP request duration in seconds.',
        '# TYPE apextrade_http_request_duration_seconds histogram'
      );
      for (const [key, histogram] of durations) {
        const [method, route] = JSON.parse(key);
        for (let index = 0; index < sortedBuckets.length; index += 1) {
          lines.push(`apextrade_http_request_duration_seconds_bucket{${labels({ method, route, le: sortedBuckets[index] })}} ${histogram.buckets[index]}`);
        }
        lines.push(`apextrade_http_request_duration_seconds_bucket{${labels({ method, route, le: '+Inf' })}} ${histogram.count}`);
        lines.push(`apextrade_http_request_duration_seconds_sum{${labels({ method, route })}} ${histogram.sum}`);
        lines.push(`apextrade_http_request_duration_seconds_count{${labels({ method, route })}} ${histogram.count}`);
      }

      const memory = memoryUsage();
      lines.push(
        '# HELP apextrade_http_active_requests Current in-flight HTTP requests.',
        '# TYPE apextrade_http_active_requests gauge',
        `apextrade_http_active_requests ${activeRequests}`,
        '# HELP process_uptime_seconds Node.js process uptime in seconds.',
        '# TYPE process_uptime_seconds gauge',
        `process_uptime_seconds ${uptime()}`,
        '# HELP process_resident_memory_bytes Resident memory size in bytes.',
        '# TYPE process_resident_memory_bytes gauge',
        `process_resident_memory_bytes ${memory.rss}`,
        '# HELP process_heap_used_bytes JavaScript heap used in bytes.',
        '# TYPE process_heap_used_bytes gauge',
        `process_heap_used_bytes ${memory.heapUsed}`
      );
      return `${lines.join('\\n')}\\n`;
    }
  };
}

export function createMetricsHandler({ metrics, token } = {}) {
  if (!metrics || typeof metrics.render !== 'function') {
    throw new TypeError('A metrics collector is required');
  }

  return (req, res) => {
    if (!token) return res.sendStatus(404);
    const authorization = req.get('authorization') || '';
    const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const expectedBuffer = Buffer.from(token);
    const suppliedBuffer = Buffer.from(supplied);
    const valid = expectedBuffer.length === suppliedBuffer.length
      && expectedBuffer.length > 0
      && (awaitSafeEqual(expectedBuffer, suppliedBuffer));
    if (!valid) return res.sendStatus(401);

    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    return res.status(200).send(metrics.render());
  };
}

function awaitSafeEqual(left, right) {
  // Lengths are checked before the constant-time comparison.
  return timingSafeEqual(left, right);
}

import { timingSafeEqual } from 'node:crypto';
