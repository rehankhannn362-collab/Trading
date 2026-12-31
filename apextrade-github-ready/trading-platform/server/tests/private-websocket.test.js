import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { AccountRegistry } from '../src/services/accountRegistry.js';
import { AuthService } from '../src/services/authService.js';
import { WebSocketService } from '../src/services/websocketService.js';
import { simulator } from '../src/engine/marketSimulator.js';

async function startApp() {
  const accountRegistry = new AccountRegistry();
  const authService = new AuthService({ accountRegistry });
  const service = new WebSocketService({ accountRegistry, authService });
  const server = http.createServer();
  service.initialize(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    accountRegistry, authService, service,
    url: `ws://127.0.0.1:${server.address().port}/ws`,
    close: async () => {
      service.close();
      await new Promise(resolve => server.close(resolve));
    }
  };
}

function connect(url, token) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, ['apextrade', token]);
    socket.messageQueue = [];
    socket.messageWaiters = [];
    socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      const index = socket.messageWaiters.findIndex(waiter => waiter.predicate(message));
      if (index >= 0) {
        const [waiter] = socket.messageWaiters.splice(index, 1);
        clearTimeout(waiter.timeout);
        waiter.resolve(message);
      } else {
        socket.messageQueue.push(message);
      }
    });
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
    socket.once('unexpected-response', (_request, response) => {
      reject(new Error(`WebSocket handshake rejected: HTTP ${response.statusCode}`));
    });
  });
}

function waitForMessage(socket, predicate, timeoutMs = 2000) {
  const index = socket.messageQueue.findIndex(predicate);
  if (index >= 0) return Promise.resolve(socket.messageQueue.splice(index, 1)[0]);
  return new Promise((resolve, reject) => {
    const waiter = { predicate, resolve, timeout: null };
    waiter.timeout = setTimeout(() => {
      socket.messageWaiters = socket.messageWaiters.filter(item => item !== waiter);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    socket.messageWaiters.push(waiter);
  });
}

async function register(authService, email) {
  return authService.register({ email, password: 'safe-test-password-123' });
}

test('WebSocket connections require a valid authenticated session', async () => {
  const app = await startApp();
  try {
    await assert.rejects(connect(app.url, ''));
    const user = await register(app.authService, 'ws-auth@example.com');
    const socket = await connect(app.url, user.token);
    await waitForMessage(socket, message => message.type === 'snapshot:portfolio');
    socket.close();
  } finally {
    await app.close();
  }
});

test('browser WebSocket clients can authenticate with a subprotocol token', async () => {
  const app = await startApp();
  let socket;
  try {
    const user = await register(app.authService, 'ws-subprotocol@example.com');
    socket = await connect(app.url, user.token);
    const snapshot = await waitForMessage(socket, message => message.type === 'snapshot:portfolio');
    assert.ok(snapshot.data);
    assert.equal(socket.protocol, 'apextrade');
  } finally {
    socket?.close();
    await app.close();
  }
});

test('private fills and portfolio updates are delivered only to the owning account', async () => {
  const app = await startApp();
  let socketA;
  let socketB;
  try {
    const userA = await register(app.authService, 'ws-a@example.com');
    const userB = await register(app.authService, 'ws-b@example.com');
    socketA = await connect(app.url, userA.token);
    socketB = await connect(app.url, userB.token);
    await Promise.all([
      waitForMessage(socketA, message => message.type === 'snapshot:portfolio'),
      waitForMessage(socketB, message => message.type === 'snapshot:portfolio')
    ]);

    const accountA = app.accountRegistry.requireAccount(userA.user.accountId);
    const ticker = simulator.getTicker('BTC/USDT');
    const fillPromise = waitForMessage(socketA, message => message.type === 'order:filled');
    const portfolioPromise = waitForMessage(socketA, message => message.type === 'portfolio:updated');
    accountA.matchingEngine.placeOrder({
      symbol: 'BTC/USDT', side: 'BUY', type: 'MARKET',
      quantity: 0.01, leverage: 1, currentMarketPrice: ticker.price
    });

    const fill = await fillPromise;
    assert.equal(fill.order.symbol, 'BTC/USDT');
    assert.equal(fill.position.symbol, 'BTC/USDT');
    const update = await portfolioPromise;
    assert.equal(update.data.portfolio.positions.length, 1);

    const accountB = app.accountRegistry.requireAccount(userB.user.accountId);
    assert.equal(accountB.portfolioService.positions.length, 0);
    assert.equal(accountB.matchingEngine.getOrderHistory().length, 0);

    const leaked = await new Promise(resolve => {
      const waiter = { predicate: message =>
        ['order:filled', 'portfolio:updated', 'position:closed'].includes(message.type),
        resolve, timeout: null };
      waiter.timeout = setTimeout(() => {
        socketB.messageWaiters = socketB.messageWaiters.filter(item => item !== waiter);
        resolve(null);
      }, 150);
      socketB.messageWaiters.push(waiter);
    });
    assert.equal(leaked, null);
  } finally {
    socketA?.close();
    socketB?.close();
    await app.close();
  }
});

test('a revoked token is rejected on the next client message', async () => {
  const app = await startApp();
  let socket;
  try {
    const user = await register(app.authService, 'ws-revoke@example.com');
    socket = await connect(app.url, user.token);
    await waitForMessage(socket, message => message.type === 'snapshot:portfolio');
    app.authService.revokeToken(user.token);
    const closed = new Promise(resolve => socket.once('close', (code, reason) => {
      resolve({ code, reason: reason.toString() });
    }));
    socket.send(JSON.stringify({ action: 'ping' }));
    const result = await closed;
    assert.equal(result.code, 1008);
    assert.match(result.reason, /revoked|expired/i);
  } finally {
    socket?.close();
    await app.close();
  }
});

test('a revoked session is closed before receiving a private broadcast', async () => {
  const app = await startApp();
  let socket;
  try {
    const user = await register(app.authService, 'ws-broadcast-revoke@example.com');
    socket = await connect(app.url, user.token);
    await waitForMessage(socket, message => message.type === 'snapshot:portfolio');
    app.authService.revokeToken(user.token);

    const closed = new Promise(resolve => socket.once('close', (code, reason) => {
      resolve({ code, reason: reason.toString() });
    }));
    app.service.broadcastPrivate(user.user.accountId, 'portfolio', {
      type: 'portfolio:updated', data: { portfolio: {}, openOrders: [] }
    });
    const result = await closed;
    assert.equal(result.code, 1008);
    assert.match(result.reason, /revoked|expired/i);
  } finally {
    socket?.close();
    await app.close();
  }
});

test('WebSocket connections reject oversized client messages', async () => {
  const app = await startApp();
  let socket;
  try {
    const user = await register(app.authService, 'ws-oversize@example.com');
    socket = await connect(app.url, user.token);
    await waitForMessage(socket, message => message.type === 'snapshot:portfolio');
    const closed = new Promise(resolve => socket.once('close', (code, reason) => {
      resolve({ code, reason: reason.toString() });
    }));
    socket.send(JSON.stringify({ action: 'subscribe', channel: 'x'.repeat(20_000) }));
    const result = await closed;
    assert.equal(result.code, 1009);
  } finally {
    socket?.close();
    await app.close();
  }
});

test('WebSocket connections are closed after excessive client messages', async () => {
  const app = await startApp();
  let socket;
  try {
    const user = await register(app.authService, 'ws-rate-limit@example.com');
    socket = await connect(app.url, user.token);
    await waitForMessage(socket, message => message.type === 'snapshot:portfolio');
    const closed = new Promise(resolve => socket.once('close', (code, reason) => {
      resolve({ code, reason: reason.toString() });
    }));
    for (let i = 0; i < 61; i += 1) socket.send(JSON.stringify({ action: 'ping' }));
    const result = await closed;
    assert.equal(result.code, 1008);
    assert.match(result.reason, /rate limit/i);
  } finally {
    socket?.close();
    await app.close();
  }
});
