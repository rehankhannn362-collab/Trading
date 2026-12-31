import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createLogger } from '../src/utils/logger.js';
import { createRequestLogger } from '../src/middleware/requestLogger.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';

function captureStream() {
  let output = '';
  return {
    write(chunk) { output += chunk; },
    get output() { return output; }
  };
}

test('logger writes structured JSON without adding unrelated fields', () => {
  const stdout = captureStream();
  const stderr = captureStream();
  const logger = createLogger({ stdout, stderr });

  logger.info('test_event', { requestId: 'request-1', statusCode: 200 });
  const record = JSON.parse(stdout.output.trim());

  assert.equal(record.level, 'info');
  assert.equal(record.event, 'test_event');
  assert.equal(record.requestId, 'request-1');
  assert.equal(record.statusCode, 200);
  assert.equal(typeof record.timestamp, 'string');
  assert.equal(stderr.output, '');
});

test('request middleware assigns an ID and logs method, path, status and duration', async () => {
  const stdout = captureStream();
  const logger = createLogger({ stdout, stderr: captureStream() });
  const app = express();
  app.use(createRequestLogger({
    logger,
    createId: () => 'test-request-id',
    now: (() => { let value = 0n; return () => (value += 1000000n); })()
  }));
  app.get('/sample', (req, res) => res.status(200).json({ requestId: req.requestId }));

  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/sample?token=must-not-be-logged`);
    assert.equal(response.headers.get('x-request-id'), 'test-request-id');
    assert.deepEqual(await response.json(), { requestId: 'test-request-id' });
    await new Promise(resolve => setImmediate(resolve));

    const record = JSON.parse(stdout.output.trim());
    assert.equal(record.event, 'http_request_completed');
    assert.equal(record.method, 'GET');
    assert.equal(record.path, '/sample');
    assert.equal(record.statusCode, 200);
    assert.equal(record.durationMs, 1);
    assert.equal(stdout.output.includes('must-not-be-logged'), false);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('error handler logs safe metadata and does not expose internal error details', async () => {
  const stderr = captureStream();
  const logger = createLogger({ stdout: captureStream(), stderr });
  const app = express();
  app.use(createRequestLogger({ logger, createId: () => 'error-request-id' }));
  app.get('/failure', (req, res, next) => next(new Error('secret database connection string')));
  app.use(createErrorHandler({ logger }));

  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/failure`);
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.deepEqual(body, {
      error: 'Internal server error',
      requestId: 'error-request-id'
    });
    assert.equal(stderr.output.includes('secret database connection string'), false);
    const record = JSON.parse(stderr.output.trim());
    assert.equal(record.event, 'http_request_failed');
    assert.equal(record.requestId, 'error-request-id');
    assert.equal(record.statusCode, 500);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
