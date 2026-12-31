import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthRateLimit } from '../src/middleware/authRateLimit.js';

function invoke(middleware, ip = '127.0.0.1') {
  const headers = {};
  let statusCode = 200;
  let body;
  let continued = false;
  const res = {
    setHeader(name, value) { headers[name] = value; return this; },
    status(code) { statusCode = code; return this; },
    json(value) { body = value; return this; }
  };

  middleware({ ip }, res, () => { continued = true; });
  return { headers, statusCode, body, continued };
}

test('authentication rate limit allows the configured number of attempts and then returns 429', () => {
  const middleware = createAuthRateLimit({ limit: 2, windowMs: 60_000, now: () => 10_000 });

  assert.equal(invoke(middleware).continued, true);
  assert.equal(invoke(middleware).continued, true);

  const blocked = invoke(middleware);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.continued, false);
  assert.equal(blocked.body.code, 'RATE_LIMITED');
  assert.equal(blocked.headers['Retry-After'], '60');
  assert.equal(blocked.headers['RateLimit-Remaining'], '0');
});

test('authentication rate limits are isolated by client IP', () => {
  const middleware = createAuthRateLimit({ limit: 1 });

  assert.equal(invoke(middleware, '192.0.2.1').continued, true);
  assert.equal(invoke(middleware, '192.0.2.1').statusCode, 429);
  assert.equal(invoke(middleware, '192.0.2.2').continued, true);
});

test('expired rate-limit windows reset', () => {
  let now = 1_000;
  const middleware = createAuthRateLimit({ limit: 1, windowMs: 500, now: () => now });

  assert.equal(invoke(middleware).continued, true);
  assert.equal(invoke(middleware).statusCode, 429);
  now += 500;
  assert.equal(invoke(middleware).continued, true);
});

test('rate-limit configuration must be valid', () => {
  assert.throws(() => createAuthRateLimit({ limit: 0 }), RangeError);
  assert.throws(() => createAuthRateLimit({ limit: 2, windowMs: 0 }), RangeError);
  assert.throws(() => createAuthRateLimit({ limit: 2, maxKeys: 0 }), RangeError);
});
