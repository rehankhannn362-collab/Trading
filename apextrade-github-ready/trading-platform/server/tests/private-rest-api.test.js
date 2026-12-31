import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { AccountRegistry } from '../src/services/accountRegistry.js';
import { AuthService } from '../src/services/authService.js';
import { createApiRouter } from '../src/routes/api.js';

async function startTestApp() {
  const accountRegistry = new AccountRegistry();
  const authService = new AuthService({ accountRegistry });
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter({ accountRegistry, authService }));
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  return {
    accountRegistry,
    authService,
    baseUrl,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  };
}

async function request(baseUrl, path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { status: response.status, json: await response.json() };
}

async function register(baseUrl, email) {
  const response = await request(baseUrl, '/auth/register', {
    method: 'POST',
    body: { email, password: 'safe-test-password-123' }
  });
  assert.equal(response.status, 201);
  return response.json.data;
}

async function marketOrder(baseUrl, token) {
  return request(baseUrl, '/orders', {
    method: 'POST',
    token,
    body: {
      symbol: 'BTC/USDT', side: 'BUY', type: 'MARKET',
      quantity: 0.01, leverage: 10
    }
  });
}

test('private REST routes require authentication while public market data stays public', async () => {
  const app = await startTestApp();
  try {
    for (const path of ['/orders', '/orders/history', '/portfolio', '/portfolio/trades']) {
      const response = await request(app.baseUrl, path);
      assert.equal(response.status, 401, `${path} should require auth`);
    }
    const faucet = await request(app.baseUrl, '/wallet/faucet', { method: 'POST', body: { amount: 100 } });
    assert.equal(faucet.status, 401);
    const reset = await request(app.baseUrl, '/wallet/reset', { method: 'POST', body: {} });
    assert.equal(reset.status, 401);
    const publicMarkets = await request(app.baseUrl, '/markets');
    assert.equal(publicMarkets.status, 200);
  } finally {
    await app.close();
  }
});

test('authenticated accounts have isolated wallets, positions, order lists, and order ownership', async () => {
  const app = await startTestApp();
  try {
    const userA = await register(app.baseUrl, 'rest-a@example.com');
    const userB = await register(app.baseUrl, 'rest-b@example.com');

    const faucetA = await request(app.baseUrl, '/wallet/faucet', {
      method: 'POST', token: userA.token, body: { amount: 500 }
    });
    assert.equal(faucetA.status, 200);
    assert.equal(faucetA.json.data.USDT, 10500);

    const portfolioBInitial = await request(app.baseUrl, '/portfolio', { token: userB.token });
    assert.equal(portfolioBInitial.status, 200);
    assert.equal(portfolioBInitial.json.data.balances.USDT, 10000);

    const orderA = await marketOrder(app.baseUrl, userA.token);
    assert.equal(orderA.status, 201);
    const orderB = await marketOrder(app.baseUrl, userB.token);
    assert.equal(orderB.status, 201);

    const portfolioA = await request(app.baseUrl, '/portfolio', { token: userA.token });
    const portfolioB = await request(app.baseUrl, '/portfolio', { token: userB.token });
    assert.equal(portfolioA.json.data.positions.length, 1);
    assert.equal(portfolioB.json.data.positions.length, 1);
    assert.notEqual(portfolioA.json.data.positions[0].id, portfolioB.json.data.positions[0].id);

    const historyA = await request(app.baseUrl, '/orders/history', { token: userA.token });
    const historyB = await request(app.baseUrl, '/orders/history', { token: userB.token });
    assert.equal(historyA.json.data.length, 1);
    assert.equal(historyB.json.data.length, 1);

    const restingA = await request(app.baseUrl, '/orders', {
      method: 'POST',
      token: userA.token,
      body: {
        symbol: 'BTC/USDT', side: 'BUY', type: 'LIMIT',
        price: 1, quantity: 0.01, leverage: 1
      }
    });
    assert.equal(restingA.status, 201);
    assert.equal(restingA.json.data.status, 'OPEN');

    const userBOrders = await request(app.baseUrl, '/orders', { token: userB.token });
    assert.equal(userBOrders.json.data.length, 0);
    const crossCancel = await request(app.baseUrl, `/orders/${restingA.json.data.id}`, {
      method: 'DELETE', token: userB.token
    });
    assert.equal(crossCancel.status, 400);
    const crossClose = await request(app.baseUrl, `/positions/${portfolioA.json.data.positions[0].id}/close`, {
      method: 'POST', token: userB.token, body: { symbol: 'BTC/USDT' }
    });
    assert.equal(crossClose.status, 400);

    const stillOpenForA = await request(app.baseUrl, '/orders', { token: userA.token });
    assert.equal(stillOpenForA.json.data.length, 1);

    const resetA = await request(app.baseUrl, '/wallet/reset', { method: 'POST', token: userA.token, body: {} });
    assert.equal(resetA.status, 200);
    const portfolioAAfterReset = await request(app.baseUrl, '/portfolio', { token: userA.token });
    const portfolioBAfterReset = await request(app.baseUrl, '/portfolio', { token: userB.token });
    assert.equal(portfolioAAfterReset.json.data.positions.length, 0);
    assert.equal(portfolioAAfterReset.json.data.balances.USDT, 10000);
    assert.equal(portfolioBAfterReset.json.data.positions.length, 1);
    assert.ok(portfolioBAfterReset.json.data.balances.USDT < 10000);
    const userBHistoryAfterReset = await request(app.baseUrl, '/orders/history', { token: userB.token });
    assert.equal(userBHistoryAfterReset.json.data.length, 1);
  } finally {
    await app.close();
  }
});

test('public market-data endpoints reject unbounded or malformed query parameters', async () => {
  const app = await startTestApp();
  try {
    const invalidPaths = [
      '/markets/BTC-USDT/candles?limit=999999999',
      '/markets/BTC-USDT/candles?limit=-1',
      '/markets/BTC-USDT/candles?limit=1.5',
      '/markets/BTC-USDT/candles?timeframe=1w',
      '/markets/BTC-USDT/orderbook?depth=1000000',
      '/markets/BTC-USDT/orderbook?depth=0',
      '/markets/BTC-USDT/trades?limit=999999999',
      '/markets/BTC-USDT/trades?limit=not-a-number',
      '/markets/UNKNOWN-USDT/orderbook?depth=10'
    ];

    for (const path of invalidPaths) {
      const response = await request(app.baseUrl, path);
      assert.ok([400, 404].includes(response.status), `${path} should be rejected`);
    }

    const candles = await request(app.baseUrl, '/markets/BTC-USDT/candles?timeframe=1m&limit=500');
    const orderBook = await request(app.baseUrl, '/markets/BTC-USDT/orderbook?depth=50');
    const trades = await request(app.baseUrl, '/markets/BTC-USDT/trades?limit=50');
    assert.equal(candles.status, 200);
    assert.equal(orderBook.status, 200);
    assert.equal(orderBook.json.data.bids.length <= 50, true);
    assert.equal(trades.status, 200);
    assert.equal(trades.json.data.length <= 50, true);
  } finally {
    await app.close();
  }
});
