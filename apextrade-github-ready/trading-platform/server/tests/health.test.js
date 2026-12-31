import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createHealthController } from '../src/controllers/healthController.js';

async function startHealthApp(database) {
  const app = express();
  app.disable('x-powered-by');
  const health = createHealthController({
    database,
    uptime: () => 12.5,
    now: () => 1700000000000
  });
  app.get('/health/live', health.getLiveness);
  app.get('/health/ready', health.getReadiness);

  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) =>
      server.close(error => error ? reject(error) : resolve()))
  };
}

test('liveness reports that the HTTP process is running without querying SQLite', async () => {
  let databaseQueries = 0;
  const app = await startHealthApp({
    prepare() {
      databaseQueries += 1;
      throw new Error('liveness must not query the database');
    }
  });

  try {
    const response = await fetch(`${app.baseUrl}/health/live`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: 'ok',
      uptime: 12.5,
      timestamp: 1700000000000
    });
    assert.equal(databaseQueries, 0);
  } finally {
    await app.close();
  }
});

test('readiness returns 200 when SQLite answers a lightweight query', async () => {
  let query;
  const app = await startHealthApp({
    prepare(sql) {
      query = sql;
      return { get: () => ({ 1: 1 }) };
    }
  });

  try {
    const response = await fetch(`${app.baseUrl}/health/ready`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: 'ok',
      database: 'ok',
      timestamp: 1700000000000
    });
    assert.equal(query, 'SELECT 1');
  } finally {
    await app.close();
  }
});

test('readiness returns 503 without leaking database errors when SQLite is unavailable', async () => {
  const app = await startHealthApp({
    prepare() {
      throw new Error('private database failure detail');
    }
  });

  try {
    const response = await fetch(`${app.baseUrl}/health/ready`);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      status: 'error',
      database: 'unavailable',
      timestamp: 1700000000000
    });
    assert.equal(JSON.stringify(await response.clone().json()).includes('private database failure detail'), false);
  } finally {
    await app.close();
  }
});
