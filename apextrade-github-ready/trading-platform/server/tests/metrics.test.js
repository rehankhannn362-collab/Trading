import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createMetrics, createMetricsHandler } from '../src/utils/metrics.js';
import { createRequestLogger } from '../src/middleware/requestLogger.js';

function captureLogger() {
  return { info() {} };
}

async function listen(app) {
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) =>
      server.close(error => error ? reject(error) : resolve()))
  };
}

test('metrics count completed requests and expose bounded duration buckets', async () => {
  const metrics = createMetrics({ uptime: () => 42, memoryUsage: () => ({ rss: 1000, heapUsed: 500 }) });
  const app = express();
  app.use(createRequestLogger({ logger: captureLogger(), metrics }));
  app.get('/items/:itemId', (req, res) => res.sendStatus(200));
  const instance = await listen(app);

  try {
    await fetch(`${instance.url}/items/secret-user-id`);
    await fetch(`${instance.url}/items/another-user-id`);
    const output = metrics.render();
    assert.match(output, /apextrade_http_requests_total\{method="GET",route="\/items\/:itemId",status_code="200"\} 2/);
    assert.match(output, /apextrade_http_request_duration_seconds_count\{method="GET",route="\/items\/:itemId"\} 2/);
    assert.match(output, /apextrade_http_active_requests 0/);
    assert.match(output, /process_uptime_seconds 42/);
    assert.equal(output.includes('secret-user-id'), false);
    assert.equal(output.includes('another-user-id'), false);
  } finally {
    await instance.close();
  }
});

test('metrics endpoint requires a configured bearer token', async () => {
  const metrics = createMetrics();
  const app = express();
  app.get('/metrics', createMetricsHandler({ metrics, token: 'operator-secret' }));
  const instance = await listen(app);

  try {
    const denied = await fetch(`${instance.url}/metrics`);
    assert.equal(denied.status, 401);
    const allowed = await fetch(`${instance.url}/metrics`, {
      headers: { Authorization: 'Bearer operator-secret' }
    });
    assert.equal(allowed.status, 200);
    assert.match(allowed.headers.get('content-type'), /text\/plain/);
    assert.match(await allowed.text(), /apextrade_http_active_requests/);
  } finally {
    await instance.close();
  }
});

test('metrics endpoint is hidden when no operator token is configured', async () => {
  const app = express();
  app.get('/metrics', createMetricsHandler({ metrics: createMetrics(), token: '' }));
  const instance = await listen(app);

  try {
    const response = await fetch(`${instance.url}/metrics`);
    assert.equal(response.status, 404);
  } finally {
    await instance.close();
  }
});
